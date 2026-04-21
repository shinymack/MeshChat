/**
 * BLEService — Clean rewrite with Protocol + Write Queue
 *
 * Dual-role BLE transport for MeshChat.
 * Every device runs BOTH roles simultaneously:
 *
 *   PERIPHERAL (Java — BLEPeripheralModule):
 *     Advertises, hosts GATT server, receives writes (incoming messages).
 *
 *   CENTRAL (react-native-ble-plx):
 *     Scans, connects, reads name, writes messages (outgoing messages).
 *
 * Phase 1 additions:
 *   - MessageProtocol integration (pack/unpack all messages)
 *   - GATT write queue (one write at a time per connection, retry on failure)
 */
import { BleManager } from 'react-native-ble-plx';
import { NativeEventEmitter, NativeModules, Platform, PermissionsAndroid } from 'react-native';
import { Buffer } from 'buffer';
import StorageService from './StorageService';
import MessageProtocol from './MessageProtocol';
import {
    MESHCHAT_SERVICE_UUID,
    MESSAGE_CHAR_UUID,
    NAME_CHAR_UUID,
    MAX_SEEN_IDS,
    REQUESTED_MTU,
} from '../constants/BLEConstants';

const { BLEPeripheral, MeshForegroundService } = NativeModules;

// ─── Write Queue Config ───
const WRITE_TIMEOUT_MS = 5000;
const WRITE_MAX_RETRIES = 2;
const WRITE_RETRY_DELAY_MS = 300;

// ─── Singleton ───
let _instance = null;

class BLEService {
    constructor() {
        this.manager = new BleManager();

        // State
        this.initialized = false;
        this.scanning = false;
        this.advertising = false;
        this.btState = 'Unknown';
        this.permsGranted = false;
        this.myName = 'MeshUser';
        this.myId = `mesh_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        // Peer tracking
        this.discovered = new Map();   // deviceId → { deviceId, name, rssi, device }
        this.connected = new Map();    // deviceId → { device, name, mtu, alive }

        // Dedup
        this._seen = new Set();
        this._seenQueue = [];

        // Chunk reassembly
        this._chunks = new Map();

        // ─── Write Queue (per-connection) ───
        this._writeQueues = new Map();  // deviceId → { queue: [], writing: false }

        // ─── Subscriptions (Set-based, no clobbering) ───
        this._subs = {
            message:    new Set(),
            connect:    new Set(),
            disconnect: new Set(),
            btState:    new Set(),
            discovery:  new Set(),
        };

        // Native listener handles (for cleanup)
        this._nativeListeners = [];
    }

    static get() {
        if (!_instance) _instance = new BLEService();
        return _instance;
    }

    // ═════════════════════════════════════════════════════════════
    //  INIT
    // ═════════════════════════════════════════════════════════════

    async init() {
        if (this.initialized) return true;

        try {
            // 1. Load username
            const name = await StorageService.getUsername();
            if (name) this.myName = name;
            console.log(`[BLE] Init — name="${this.myName}" id=${this.myId}`);

            // 2. Permissions
            this.permsGranted = await this._requestPermissions();
            if (!this.permsGranted) {
                console.warn('[BLE] ❌ Permissions denied');
                return false;
            }

            // 3. BT state listener
            this.manager.onStateChange((state) => {
                console.log(`[BLE] BT state → ${state}`);
                this.btState = state;
                this._emit('btState', state);

                if (state === 'PoweredOn' && this.initialized) {
                    this._bootPeripheral();
                    // Resume auto-mesh after BLE toggle
                    this.startAutoMesh();
                }
                if (state === 'PoweredOff') {
                    this.stopAutoMesh();
                    this._teardown();
                }
            }, true);

            // 4. Wait for BT (max 3s — don't block forever if BT off)
            this.btState = await this.manager.state();
            if (this.btState !== 'PoweredOn') {
                await new Promise((resolve) => {
                    const sub = this.manager.onStateChange((s) => {
                        if (s === 'PoweredOn') { sub.remove(); resolve(); }
                    }, true);
                    setTimeout(() => { sub.remove(); resolve(); }, 3000);
                });
                this.btState = await this.manager.state();
            }

            this.initialized = true;

            // 5. Start peripheral + foreground service
            if (this.btState === 'PoweredOn') {
                await this._bootPeripheral();
                this._startFgService();
                this.startAutoMesh();
            }

            return true;
        } catch (e) {
            console.error('[BLE] Init failed:', e);
            return false;
        }
    }

    // ═════════════════════════════════════════════════════════════
    //  PERMISSIONS
    // ═════════════════════════════════════════════════════════════

    async _requestPermissions() {
        if (Platform.OS !== 'android') return true;
        try {
            const perms = [
                PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
                PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
            ];
            if (Platform.Version >= 31) {
                perms.push(
                    PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
                    PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
                    PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
                );
            }
            if (Platform.Version >= 33) {
                perms.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
            }
            const r = await PermissionsAndroid.requestMultiple(perms);
            const ok = Object.values(r).every(v => v === PermissionsAndroid.RESULTS.GRANTED);
            console.log(`[BLE] Permissions: ${ok ? '✅' : '❌'}`);
            return ok;
        } catch (e) {
            console.error('[BLE] Permission error:', e);
            return false;
        }
    }

    async checkPermissions() {
        if (Platform.OS !== 'android') return { ok: true };
        const check = async (p) => {
            try { return await PermissionsAndroid.check(p); }
            catch { return false; }
        };
        const perms = [
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
            PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
        ];
        if (Platform.Version >= 31) {
            perms.push(
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
            );
        }
        const results = await Promise.all(perms.map(check));
        const ok = results.every(Boolean);
        this.permsGranted = ok;
        return { ok };
    }

    // ═════════════════════════════════════════════════════════════
    //  PERIPHERAL (Java native module)
    // ═════════════════════════════════════════════════════════════

    async _bootPeripheral() {
        if (!BLEPeripheral) {
            console.warn('[BLE] No BLEPeripheral module');
            return;
        }
        try {
            await BLEPeripheral.setup(
                MESHCHAT_SERVICE_UUID,
                MESSAGE_CHAR_UUID,
                NAME_CHAR_UUID,
                this.myName,
            );
            await BLEPeripheral.startAdvertising();
            this.advertising = true;
            console.log('[BLE] ✅ Peripheral up — advertising');

            // Wire up native event listeners (clean — remove old first)
            this._clearNativeListeners();
            const emitter = new NativeEventEmitter(BLEPeripheral);

            this._nativeListeners.push(
                emitter.addListener('BLEPeripheralWrite', (event) => {
                    this._onIncoming(event.data, event.deviceId || 'peripheral');
                })
            );
            this._nativeListeners.push(
                emitter.addListener('BLEPeripheralRead', () => {})
            );
            this._nativeListeners.push(
                emitter.addListener('BLEBluetoothStateChanged', (event) => {
                    const s = event.state;
                    this.btState = s;
                    this._emit('btState', s);
                })
            );
        } catch (e) {
            console.error('[BLE] ❌ Peripheral boot failed:', e.message);
        }
    }

    _clearNativeListeners() {
        for (const l of this._nativeListeners) {
            try { l.remove(); } catch {}
        }
        this._nativeListeners = [];
    }

    // ═════════════════════════════════════════════════════════════
    //  SCANNING (Central role)
    // ═════════════════════════════════════════════════════════════

    async startScan() {
        if (!this.initialized) {
            console.warn('[BLE] Not initialized');
            return false;
        }
        if (this.scanning) return true;
        if (this.btState !== 'PoweredOn') {
            console.warn('[BLE] BT not on');
            return false;
        }

        // Clear discovered list for a fresh scan session
        this.discovered.clear();

        // Track seen deviceIds THIS scan session to avoid re-emitting
        const seenThisScan = new Set();

        try {
            this.scanning = true;
            console.log('[BLE] 🔍 Scan started');

            this.manager.startDeviceScan(
                [MESHCHAT_SERVICE_UUID],
                { allowDuplicates: false },
                (err, device) => {
                    if (err) {
                        console.error('[BLE] Scan error:', err.message);
                        this.scanning = false;
                        return;
                    }
                    if (!device?.id) return;

                    const devName = device.name || device.localName || null;

                    // ── DEDUP LAYER 1: Exact same MAC → silent skip ──
                    if (seenThisScan.has(device.id)) return;

                    // ── DEDUP LAYER 2: Same BT name, different MAC (MAC rotation) ──
                    if (devName) {
                        const existing = [...this.discovered.values()].find(
                            p => p.name === devName
                        );
                        if (existing) {
                            seenThisScan.delete(existing.deviceId);
                            this.discovered.delete(existing.deviceId);
                        }
                    }

                    seenThisScan.add(device.id);

                    const peer = {
                        deviceId: device.id,
                        name: devName || 'MeshChat Peer',
                        rssi: device.rssi,
                        device,
                    };

                    this.discovered.set(device.id, peer);
                    this._emit('discovery', peer);
                },
            );

            return true;
        } catch (e) {
            console.error('[BLE] Scan failed:', e);
            this.scanning = false;
            return false;
        }
    }

    stopScan() {
        try {
            this.manager.stopDeviceScan();
        } catch {}
        this.scanning = false;
        console.log('[BLE] Scan stopped');
    }

    // ═════════════════════════════════════════════════════════════
    //  AUTO-MESH — Continuous scan + auto-connect all peers
    // ═════════════════════════════════════════════════════════════

    /**
     * Start continuous auto-mesh: scans for peers and auto-connects.
     * Call once at app init. Safe to call multiple times.
     */
    startAutoMesh() {
        if (this._autoMeshRunning) return;
        this._autoMeshRunning = true;
        this._autoConnecting = new Set(); // track in-progress connections
        console.log('[BLE] 🌐 Auto-mesh started');
        this._autoScanLoop();
    }

    stopAutoMesh() {
        this._autoMeshRunning = false;
        if (this._autoScanTimer) {
            clearTimeout(this._autoScanTimer);
            this._autoScanTimer = null;
        }
        this.stopScan();
        console.log('[BLE] Auto-mesh stopped');
    }

    async _autoScanLoop() {
        if (!this._autoMeshRunning) return;
        if (this.btState !== 'PoweredOn') {
            // BT off — retry in 3s
            this._autoScanTimer = setTimeout(() => this._autoScanLoop(), 3000);
            return;
        }

        // Run a scan burst
        await this.startScan();

        // After 10s of scanning, pause and auto-connect new discoveries
        this._autoScanTimer = setTimeout(async () => {
            this.stopScan();

            // Auto-connect to all discovered but not-yet-connected peers
            await this._autoConnectAll();

            // Pause 5s then scan again
            this._autoScanTimer = setTimeout(() => this._autoScanLoop(), 5000);
        }, 10000);
    }

    async _autoConnectAll() {
        const discovered = this.getDiscovered();

        for (const peer of discovered) {
            const devId = peer.deviceId;

            // Skip if already connected and alive
            if (this.connected.has(devId) && this.connected.get(devId).alive) continue;

            // Skip if connection already in progress
            if (this._autoConnecting.has(devId)) continue;

            this._autoConnecting.add(devId);
            console.log(`[BLE] 🔗 Auto-connecting to ${peer.name} (${devId})`);

            try {
                const result = await this.connectTo(devId);
                if (result) {
                    console.log(`[BLE] ✅ Auto-connected: ${result.name}`);
                } else {
                    console.log(`[BLE] ⚠ Auto-connect failed for ${peer.name}`);
                }
            } catch (e) {
                console.warn(`[BLE] ⚠ Auto-connect error for ${peer.name}:`, e.message);
            } finally {
                this._autoConnecting.delete(devId);
            }
        }
    }

    // ═════════════════════════════════════════════════════════════
    //  CONNECT (Central → Peripheral)
    // ═════════════════════════════════════════════════════════════

    async connectTo(deviceId) {
        console.log(`[BLE] Connecting to ${deviceId}...`);

        try {
            // Cancel any stale ghost connection first
            try { await this.manager.cancelDeviceConnection(deviceId); } catch {}

            // Connect with timeout
            const device = await this.manager.connectToDevice(deviceId, {
                requestMTU: REQUESTED_MTU,
                timeout: 10000,
            });
            console.log(`[BLE] Connected to ${device.id}`);

            // Discover services
            await device.discoverAllServicesAndCharacteristics();

            // MTU
            let mtu = 20;
            try {
                const d = await device.requestMTU(REQUESTED_MTU);
                mtu = d.mtu || 20;
            } catch (e) {
                console.warn('[BLE] MTU negotiation failed:', e.message);
            }
            console.log(`[BLE] MTU: ${mtu}`);

            // Read peer's MeshChat name
            let peerName = 'MeshChat Peer';
            try {
                const c = await device.readCharacteristicForService(
                    MESHCHAT_SERVICE_UUID, NAME_CHAR_UUID,
                );
                if (c.value) {
                    peerName = Buffer.from(c.value, 'base64').toString('utf8');
                }
            } catch (e) {
                console.warn('[BLE] Name read failed:', e.message);
                const p = this.discovered.get(deviceId);
                if (p?.name && p.name !== 'MeshChat Peer') peerName = p.name;
            }
            console.log(`[BLE] 👋 Peer name: "${peerName}"`);

            // Save connection
            const peerData = { device, name: peerName, deviceId: device.id, mtu, alive: true };
            this.connected.set(device.id, peerData);
            await StorageService.savePeer(device.id, peerName);

            // Init write queue for this connection
            this._writeQueues.set(device.id, { queue: [], writing: false });

            // Watch for disconnect
            this.manager.onDeviceDisconnected(device.id, () => {
                console.log(`[BLE] 🔴 Disconnected: ${peerName} (${device.id})`);
                const pd = this.connected.get(device.id);
                if (pd) pd.alive = false;
                this._writeQueues.delete(device.id);
                this._emit('disconnect', device.id);
            });

            this._emit('connect', { deviceId: device.id, name: peerName });
            return { deviceId: device.id, name: peerName };

        } catch (e) {
            console.error(`[BLE] ❌ Connect failed:`, e.message);

            // ── Auto-retry ONCE for GATT 133 (Android generic failure) ──
            if (e.message?.includes('133') || e.message?.includes('error')) {
                console.log('[BLE] 🔄 Retrying in 1s...');
                await new Promise(r => setTimeout(r, 1000));
                try {
                    try { await this.manager.cancelDeviceConnection(deviceId); } catch {}
                    const device = await this.manager.connectToDevice(deviceId, {
                        requestMTU: REQUESTED_MTU,
                        timeout: 10000,
                    });
                    await device.discoverAllServicesAndCharacteristics();

                    let mtu = 20;
                    try { mtu = (await device.requestMTU(REQUESTED_MTU)).mtu || 20; } catch {}

                    let peerName = 'MeshChat Peer';
                    try {
                        const c = await device.readCharacteristicForService(
                            MESHCHAT_SERVICE_UUID, NAME_CHAR_UUID,
                        );
                        if (c.value) peerName = Buffer.from(c.value, 'base64').toString('utf8');
                    } catch {}

                    const peerData = { device, name: peerName, deviceId: device.id, mtu, alive: true };
                    this.connected.set(device.id, peerData);
                    await StorageService.savePeer(device.id, peerName);

                    this._writeQueues.set(device.id, { queue: [], writing: false });

                    this.manager.onDeviceDisconnected(device.id, () => {
                        const pd = this.connected.get(device.id);
                        if (pd) pd.alive = false;
                        this._writeQueues.delete(device.id);
                        this._emit('disconnect', device.id);
                        console.log(`[BLE] ⚡ ${peerName} disconnected`);

                        // Auto-reconnect if auto-mesh is running
                        if (this._autoMeshRunning) {
                            const retries = (this._reconnectAttempts?.get(device.id) || 0);
                            if (retries < 3) {
                                if (!this._reconnectAttempts) this._reconnectAttempts = new Map();
                                this._reconnectAttempts.set(device.id, retries + 1);
                                const delay = 2000 * (retries + 1);
                                console.log(`[BLE] 🔄 Auto-reconnect ${peerName} in ${delay}ms (attempt ${retries + 1}/3)`);
                                setTimeout(async () => {
                                    if (!this._autoMeshRunning) return;
                                    try {
                                        const result = await this.connectTo(device.id);
                                        if (result) {
                                            this._reconnectAttempts?.delete(device.id);
                                            console.log(`[BLE] ✅ Reconnected: ${result.name}`);
                                        }
                                    } catch (e) {
                                        console.warn(`[BLE] ⚠ Reconnect failed: ${e.message}`);
                                    }
                                }, delay);
                            } else {
                                console.log(`[BLE] 🛑 Max reconnect attempts for ${peerName}, will retry on next scan`);
                                this._reconnectAttempts?.delete(device.id);
                            }
                        }
                    });

                    this._emit('connect', { deviceId: device.id, name: peerName });
                    console.log(`[BLE] ✅ Retry succeeded: "${peerName}"`);
                    return { deviceId: device.id, name: peerName };
                } catch (e2) {
                    console.error('[BLE] ❌ Retry also failed:', e2.message);
                }
            }

            return null;
        }
    }

    async reconnect(deviceId) {
        try { await this.manager.cancelDeviceConnection(deviceId); } catch {}
        await new Promise(r => setTimeout(r, 500));
        return this.connectTo(deviceId);
    }

    // ═════════════════════════════════════════════════════════════
    //  WRITE QUEUE — One GATT write at a time per connection
    // ═════════════════════════════════════════════════════════════

    /**
     * Enqueue a write operation for a specific device.
     * Writes execute sequentially — only one at a time per connection.
     */
    _enqueueWrite(deviceId, base64Data) {
        return new Promise((resolve, reject) => {
            let q = this._writeQueues.get(deviceId);
            if (!q) {
                q = { queue: [], writing: false };
                this._writeQueues.set(deviceId, q);
            }
            q.queue.push({ data: base64Data, resolve, reject });
            this._drainQueue(deviceId);
        });
    }

    async _drainQueue(deviceId) {
        const q = this._writeQueues.get(deviceId);
        if (!q || q.writing || q.queue.length === 0) return;

        q.writing = true;
        const { data, resolve, reject } = q.queue.shift();
        const peer = this.connected.get(deviceId);

        if (!peer?.alive) {
            q.writing = false;
            reject(new Error('Peer not connected'));
            this._drainQueue(deviceId);
            return;
        }

        let lastErr;
        for (let attempt = 0; attempt <= WRITE_MAX_RETRIES; attempt++) {
            try {
                if (attempt > 0) {
                    await new Promise(r => setTimeout(r, WRITE_RETRY_DELAY_MS * attempt));
                    console.log(`[BLE] ✏️ Write retry ${attempt}/${WRITE_MAX_RETRIES}`);
                }

                // Race: write vs timeout
                await Promise.race([
                    peer.device.writeCharacteristicWithResponseForService(
                        MESHCHAT_SERVICE_UUID, MESSAGE_CHAR_UUID,
                        data,
                    ),
                    new Promise((_, rej) =>
                        setTimeout(() => rej(new Error('Write timeout')), WRITE_TIMEOUT_MS)
                    ),
                ]);

                q.writing = false;
                resolve(true);
                this._drainQueue(deviceId);
                return;
            } catch (e) {
                lastErr = e;
            }
        }

        // All retries exhausted
        console.error(`[BLE] ❌ Write failed after ${WRITE_MAX_RETRIES + 1} attempts:`, lastErr?.message);
        q.writing = false;
        reject(lastErr);
        this._drainQueue(deviceId);
    }

    // ═════════════════════════════════════════════════════════════
    //  SEND MESSAGE (uses Protocol + Write Queue)
    // ═════════════════════════════════════════════════════════════

    async send(deviceId, text) {
        const peer = this.connected.get(deviceId);
        if (!peer?.alive) {
            console.warn('[BLE] Cannot send — not connected');
            return false;
        }

        // Pack using protocol
        const json = MessageProtocol.pack('dm', this.myName, peer.name, text);
        const msg = JSON.parse(json);
        this._markSeen(msg.id);

        try {
            const bytes = Buffer.from(json, 'utf8');
            const chunkSize = Math.max((peer.mtu || 20) - 3, 17);

            if (bytes.length <= chunkSize) {
                // Single write through queue
                await this._enqueueWrite(deviceId, bytes.toString('base64'));
            } else {
                // Chunked writes through queue
                await this._sendChunked(deviceId, json, chunkSize);
            }

            console.log(`[BLE] ✅ Sent to ${peer.name}: "${text.slice(0, 40)}"`);
            return true;
        } catch (e) {
            console.error('[BLE] ❌ Send failed:', e.message);
            peer.alive = false;
            this._emit('disconnect', deviceId);
            return false;
        }
    }

    /**
     * Broadcast a public message to ALL connected peers.
     */
    async sendPublic(text) {
        const json = MessageProtocol.pack('public', this.myName, null, text);
        const msg = JSON.parse(json);
        this._markSeen(msg.id);

        let sent = 0;
        const peers = [...this.connected.entries()].filter(([, p]) => p.alive);

        for (const [deviceId, peer] of peers) {
            try {
                const bytes = Buffer.from(json, 'utf8');
                const chunkSize = Math.max((peer.mtu || 20) - 3, 17);

                if (bytes.length <= chunkSize) {
                    await this._enqueueWrite(deviceId, bytes.toString('base64'));
                } else {
                    await this._sendChunked(deviceId, json, chunkSize);
                }
                sent++;
                console.log(`[BLE] 📢 Broadcast to ${peer.name}`);
            } catch (e) {
                console.warn(`[BLE] ⚠ Broadcast to ${peer.name} failed:`, e.message);
            }
        }

        console.log(`[BLE] 📢 Public message sent to ${sent}/${peers.length} peers`);
        return sent;
    }

    async _sendChunked(deviceId, json, maxSize) {
        const buf = Buffer.from(json, 'utf8');
        const headerBase = `CHUNK:999:999:${Date.now()}:`;
        const headerLen = Buffer.from(headerBase, 'utf8').length;
        const dataPerChunk = maxSize - headerLen;
        const total = Math.ceil(buf.length / dataPerChunk);
        const msgId = `c_${Date.now()}`;

        for (let i = 0; i < total; i++) {
            const slice = buf.slice(i * dataPerChunk, (i + 1) * dataPerChunk);
            const header = `CHUNK:${i}:${total}:${msgId}:`;
            const full = Buffer.concat([Buffer.from(header, 'utf8'), slice]);

            // Each chunk goes through the write queue
            await this._enqueueWrite(deviceId, full.toString('base64'));
        }
        console.log(`[BLE] Chunked: ${buf.length}B → ${total} chunks`);
    }

    // ═════════════════════════════════════════════════════════════
    //  INCOMING DATA (from peripheral write events)
    // ═════════════════════════════════════════════════════════════

    _onIncoming(text, sourceId) {
        if (!text?.trim()) return;

        if (text.startsWith('CHUNK:')) {
            this._handleChunk(text, sourceId);
            return;
        }

        // Try protocol unpack first
        const msg = MessageProtocol.unpack(text);
        if (msg) {
            this._processProtocolMsg(msg, sourceId);
            return;
        }

        // Fallback: try legacy format for backward compat during transition
        try {
            const legacy = JSON.parse(text);
            if (legacy.type === 'MSG' && legacy.text) {
                this._processLegacyMsg(legacy, sourceId);
                return;
            }
        } catch {}

        console.warn('[BLE] Unrecognized message:', text.slice(0, 60));
    }

    _handleChunk(text, sourceId) {
        const p = text.split(':');
        if (p.length < 5) return;
        const [, seqStr, totalStr, chunkId] = p;
        const seq = parseInt(seqStr, 10);
        const total = parseInt(totalStr, 10);
        const data = p.slice(4).join(':');

        if (!this._chunks.has(chunkId)) {
            this._chunks.set(chunkId, { parts: new Map(), total, got: 0 });
        }
        const buf = this._chunks.get(chunkId);
        if (!buf.parts.has(seq)) {
            buf.parts.set(seq, data);
            buf.got++;
        }
        if (buf.got === buf.total) {
            let full = '';
            for (let i = 0; i < buf.total; i++) full += buf.parts.get(i) || '';
            this._chunks.delete(chunkId);
            this._onIncoming(full, sourceId);
        }
    }

    /**
     * Process a message in the new protocol format.
     */
    async _processProtocolMsg(msg, sourceId) {
        if (this._seen.has(msg.id)) return;
        this._markSeen(msg.id);

        if (msg.type === 'dm') {
            // ── Resolve sourceId to our known peerMac ──
            let peerMac = sourceId;
            if (!this.connected.has(peerMac)) {
                for (const [id, pd] of this.connected) {
                    if (pd.name === msg.from) {
                        peerMac = id;
                        console.log(`[BLE] 🔗 Resolved ${sourceId} → ${id} (name="${msg.from}")`);
                        break;
                    }
                }
            }

            const stored = {
                id: msg.id,
                text: msg.payload,
                sender: msg.from,
                isMe: false,
                timestamp: msg.ts || Date.now(),
            };

            await StorageService.saveMessage(peerMac, stored);
            console.log(`[BLE] 💬 ${msg.from}: "${msg.payload.slice(0, 40)}"`);
            this._emit('message', { msg, peerMac });

        } else if (msg.type === 'public') {
            // Public messages — store, emit, then RELAY
            const stored = {
                id: msg.id,
                text: msg.payload,
                sender: msg.from,
                isMe: false,
                timestamp: msg.ts || Date.now(),
            };
            await StorageService.savePublicMessage(stored);
            console.log(`[BLE] 📢 ${msg.from} (hops=${msg.hops}): "${msg.payload.slice(0, 40)}"`);
            this._emit('message', { msg, peerMac: 'public' });

            // ── RELAY: Forward to all other connected peers ──
            this._relayPublic(msg, sourceId);
        }
    }

    /**
     * Relay a public message to all connected peers EXCEPT the source.
     * Decrements TTL, increments hops. Dedup cache prevents loops.
     */
    async _relayPublic(msg, excludeSourceId) {
        const relayed = MessageProtocol.relay(msg);
        if (!relayed) {
            console.log(`[BLE] 🛑 TTL exhausted — not relaying (id=${msg.id.slice(-8)})`);
            return;
        }

        const json = JSON.stringify(relayed);
        const peers = [...this.connected.entries()].filter(([id, p]) =>
            p.alive && id !== excludeSourceId
        );

        if (peers.length === 0) return;

        let relayCount = 0;
        for (const [deviceId, peer] of peers) {
            try {
                const bytes = Buffer.from(json, 'utf8');
                const chunkSize = Math.max((peer.mtu || 20) - 3, 17);

                if (bytes.length <= chunkSize) {
                    await this._enqueueWrite(deviceId, bytes.toString('base64'));
                } else {
                    await this._sendChunked(deviceId, json, chunkSize);
                }
                relayCount++;
            } catch (e) {
                console.warn(`[BLE] ⚠ Relay to ${peer.name} failed:`, e.message);
            }
        }

        if (relayCount > 0) {
            console.log(`[BLE] 🔄 Relayed to ${relayCount} peer${relayCount > 1 ? 's' : ''} (ttl=${relayed.ttl}, hops=${relayed.hops})`);
        }
    }

    /**
     * Handle legacy format messages (from devices not yet updated).
     * Can be removed after all devices update.
     */
    async _processLegacyMsg(legacy, sourceId) {
        if (!legacy?.id) return;
        if (this._seen.has(legacy.id)) return;
        this._markSeen(legacy.id);

        if (legacy.type !== 'MSG') return;

        let peerMac = sourceId;
        if (!this.connected.has(peerMac)) {
            for (const [id, pd] of this.connected) {
                if (pd.name === legacy.sender) {
                    peerMac = id;
                    break;
                }
            }
        }

        const stored = {
            id: legacy.id,
            text: legacy.text,
            sender: legacy.sender || 'Peer',
            isMe: false,
            timestamp: legacy.ts || Date.now(),
        };

        await StorageService.saveMessage(peerMac, stored);
        console.log(`[BLE] 💬 [legacy] ${legacy.sender}: "${legacy.text.slice(0, 40)}"`);
        this._emit('message', { msg: { ...legacy, payload: legacy.text, from: legacy.sender }, peerMac });
    }

    _markSeen(id) {
        this._seen.add(id);
        this._seenQueue.push(id);
        if (this._seenQueue.length > MAX_SEEN_IDS) {
            this._seen.delete(this._seenQueue.shift());
        }
    }

    // ═════════════════════════════════════════════════════════════
    //  SUBSCRIPTIONS (Set-based, safe)
    // ═════════════════════════════════════════════════════════════

    on(event, cb) {
        if (!this._subs[event]) {
            console.warn(`[BLE] Unknown event: ${event}`);
            return () => {};
        }
        this._subs[event].add(cb);

        // Immediately emit current BT state so subscriber is in sync
        if (event === 'btState') cb(this.btState);

        return () => this._subs[event].delete(cb);
    }

    _emit(event, data) {
        const subs = this._subs[event];
        if (subs) subs.forEach(cb => cb(data));
    }

    // ═════════════════════════════════════════════════════════════
    //  HELPERS
    // ═════════════════════════════════════════════════════════════

    getDiscovered()         { return [...this.discovered.values()]; }
    getConnected(id)        { return this.connected.get(id); }
    isAlive(id)             { return this.connected.get(id)?.alive || false; }
    connectedCount()        {
        let n = 0;
        for (const p of this.connected.values()) if (p.alive) n++;
        return n;
    }

    async updateName(name) {
        this.myName = name;
        if (BLEPeripheral) {
            try { await BLEPeripheral.updateName(name); } catch {}
        }
    }

    // ═════════════════════════════════════════════════════════════
    //  LIFECYCLE
    // ═════════════════════════════════════════════════════════════

    _teardown() {
        for (const p of this.connected.values()) p.alive = false;
        this.connected.clear();
        this.discovered.clear();
        this._chunks.clear();
        this._writeQueues.clear();
        this.scanning = false;
        this.advertising = false;
    }

    _startFgService() {
        try { MeshForegroundService?.start(); } catch {}
    }

    async destroy() {
        this.stopScan();
        this._clearNativeListeners();
        try { MeshForegroundService?.stop(); } catch {}
        try { if (BLEPeripheral) await BLEPeripheral.stop(); } catch {}
        for (const [id] of this.connected) {
            try { await this.manager.cancelDeviceConnection(id); } catch {}
        }
        this._writeQueues.clear();
        this.manager.destroy();
        _instance = null;
    }
}

export default BLEService;
