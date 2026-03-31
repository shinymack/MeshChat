/**
 * BLEService — Clean rewrite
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
 * For bidirectional chat, BOTH devices must connect to each other as Centrals.
 * Device A → connects to B's GATT → can write messages to B.
 * Device B → connects to A's GATT → can write messages to A.
 */
import { BleManager } from 'react-native-ble-plx';
import { NativeEventEmitter, NativeModules, Platform, PermissionsAndroid } from 'react-native';
import { Buffer } from 'buffer';
import StorageService from './StorageService';
import {
    MESHCHAT_SERVICE_UUID,
    MESSAGE_CHAR_UUID,
    NAME_CHAR_UUID,
    MAX_SEEN_IDS,
    REQUESTED_MTU,
} from '../constants/BLEConstants';

const { BLEPeripheral, MeshForegroundService } = NativeModules;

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
                }
                if (state === 'PoweredOff') {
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
            // Java setup() now cleans up old GATT server first (no leaks)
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
                            // MAC rotated — silently update internal map
                            seenThisScan.delete(existing.deviceId);
                            this.discovered.delete(existing.deviceId);
                            // Fall through to add new entry + emit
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
                // Fallback to scan name
                const p = this.discovered.get(deviceId);
                if (p?.name && p.name !== 'MeshChat Peer') peerName = p.name;
            }
            console.log(`[BLE] 👋 Peer name: "${peerName}"`);

            // Save connection
            const peerData = { device, name: peerName, deviceId: device.id, mtu, alive: true };
            this.connected.set(device.id, peerData);
            await StorageService.savePeer(device.id, peerName);

            // Watch for disconnect
            this.manager.onDeviceDisconnected(device.id, () => {
                console.log(`[BLE] 🔴 Disconnected: ${peerName} (${device.id})`);
                const pd = this.connected.get(device.id);
                if (pd) pd.alive = false;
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

                    this.manager.onDeviceDisconnected(device.id, () => {
                        const pd = this.connected.get(device.id);
                        if (pd) pd.alive = false;
                        this._emit('disconnect', device.id);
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
    //  SEND MESSAGE
    // ═════════════════════════════════════════════════════════════

    async send(deviceId, text) {
        const peer = this.connected.get(deviceId);
        if (!peer?.alive) {
            console.warn('[BLE] Cannot send — not connected');
            return false;
        }

        const msg = {
            type: 'MSG',
            id: `${this.myId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            sender: this.myName,
            senderId: this.myId,
            text,
            ts: Date.now(),
        };

        this._markSeen(msg.id);

        try {
            const json = JSON.stringify(msg);
            const bytes = Buffer.from(json, 'utf8');
            const chunkSize = Math.max((peer.mtu || 20) - 3, 17);

            if (bytes.length <= chunkSize) {
                await peer.device.writeCharacteristicWithResponseForService(
                    MESHCHAT_SERVICE_UUID, MESSAGE_CHAR_UUID,
                    bytes.toString('base64'),
                );
            } else {
                await this._sendChunked(peer, json, chunkSize);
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

    async _sendChunked(peer, json, maxSize) {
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

            await peer.device.writeCharacteristicWithResponseForService(
                MESHCHAT_SERVICE_UUID, MESSAGE_CHAR_UUID,
                full.toString('base64'),
            );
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

        try {
            const msg = JSON.parse(text);
            this._processMsg(msg, sourceId);
        } catch {
            console.warn('[BLE] Bad JSON:', text.slice(0, 60));
        }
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
     * Route an incoming message to the right peer conversation.
     *
     * The hard part: when someone writes to OUR GATT server (peripheral side),
     * sourceId is THEIR MAC as seen by our Bluetooth stack — which may NOT match
     * the MAC we used to connect to them as Central (Android MAC rotation).
     *
     * Resolution: match by sender name against our connected peers.
     */
    async _processMsg(msg, sourceId) {
        if (!msg?.id || !msg.type) return;
        if (this._seen.has(msg.id)) return;
        this._markSeen(msg.id);

        if (msg.type !== 'MSG') return;

        // ── Resolve sourceId to our known peerMac ──
        let peerMac = sourceId;

        // Strategy 1: Direct match
        if (!this.connected.has(peerMac)) {
            // Strategy 2: Match by sender name
            for (const [id, pd] of this.connected) {
                if (pd.name === msg.sender) {
                    peerMac = id;
                    console.log(`[BLE] 🔗 Resolved ${sourceId} → ${id} (name="${msg.sender}")`);
                    break;
                }
            }
        }

        const stored = {
            id: msg.id,
            text: msg.text,
            sender: msg.sender || 'Peer',
            isMe: false,
            timestamp: msg.ts || Date.now(),
        };

        await StorageService.saveMessage(peerMac, stored);
        console.log(`[BLE] 💬 ${msg.sender}: "${msg.text.slice(0, 40)}"`);
        this._emit('message', { msg, peerMac });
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
        this.manager.destroy();
        _instance = null;
    }
}

export default BLEService;
