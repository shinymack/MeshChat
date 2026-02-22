/**
 * NearbyService - Singleton wrapper for react-native-wifi-p2p
 * 
 * Handles Wi-Fi Direct discovery, connection, and data transfer.
 * This is the "infrastructure layer" for MeshChat.
 */
import {
    initialize,
    startDiscoveringPeers,
    stopDiscoveringPeers,
    subscribeOnPeersUpdates,
    subscribeOnConnectionInfoUpdates,
    subscribeOnThisDeviceChanged,
    getAvailablePeers,
    connect,
    cancelConnect,
    createGroup,
    removeGroup,
    getGroupInfo,
    getConnectionInfo,
    sendMessage,
    receiveMessage,
} from 'react-native-wifi-p2p';

class NearbyService {
    constructor() {
        if (NearbyService._instance) {
            return NearbyService._instance;
        }

        this.isInitialized = false;
        this.isDiscovering = false;
        this.peers = [];
        this.connectedDevice = null;
        this.subscriptions = [];

        // Callbacks that screens can register
        this._onPeersUpdated = null;
        this._onConnectionChanged = null;
        this._onDeviceChanged = null;
        this._onMessageReceived = null;

        NearbyService._instance = this;
    }

    static getInstance() {
        if (!NearbyService._instance) {
            new NearbyService();
        }
        return NearbyService._instance;
    }

    /**
     * Initialize the Wi-Fi P2P module. Must be called once before anything else.
     */
    async init() {
        if (this.isInitialized) {
            console.log('[NearbyService] Already initialized');
            return true;
        }

        try {
            const result = await initialize();
            this.isInitialized = true;
            console.log('[NearbyService] Initialized:', result);

            // Setup event subscriptions
            this._setupSubscriptions();
            return true;
        } catch (err) {
            console.error('[NearbyService] Init failed:', err);
            return false;
        }
    }

    /**
     * Subscribe to native events from Wi-Fi P2P
     */
    _setupSubscriptions() {
        // Peer list updates
        const peersSub = subscribeOnPeersUpdates(({ devices }) => {
            console.log('[NearbyService] Peers updated:', devices?.length);
            this.peers = devices || [];
            if (this._onPeersUpdated) {
                this._onPeersUpdated(this.peers);
            }
        });
        this.subscriptions.push(peersSub);

        // Connection info updates
        const connSub = subscribeOnConnectionInfoUpdates((info) => {
            console.log('[NearbyService] Connection info:', info);
            if (this._onConnectionChanged) {
                this._onConnectionChanged(info);
            }
        });
        this.subscriptions.push(connSub);

        // This device changed
        const deviceSub = subscribeOnThisDeviceChanged((info) => {
            console.log('[NearbyService] Device changed:', info);
            if (this._onDeviceChanged) {
                this._onDeviceChanged(info);
            }
        });
        this.subscriptions.push(deviceSub);
    }

    // ═══════════════════════════════════════════════
    //  DISCOVERY
    // ═══════════════════════════════════════════════

    /**
     * Start scanning for nearby devices via Wi-Fi Direct
     */
    async startDiscovery() {
        if (!this.isInitialized) {
            console.warn('[NearbyService] Not initialized. Call init() first.');
            return false;
        }

        try {
            await startDiscoveringPeers();
            this.isDiscovering = true;
            console.log('[NearbyService] Discovery started');
            return true;
        } catch (err) {
            console.error('[NearbyService] Discovery failed:', err);
            return false;
        }
    }

    /**
     * Stop scanning for nearby devices
     */
    async stopDiscovery() {
        try {
            await stopDiscoveringPeers();
            this.isDiscovering = false;
            console.log('[NearbyService] Discovery stopped');
            return true;
        } catch (err) {
            console.error('[NearbyService] Stop discovery failed:', err);
            return false;
        }
    }

    /**
     * Get the current list of available peers (one-shot query)
     */
    async getPeers() {
        try {
            const { devices } = await getAvailablePeers();
            this.peers = devices || [];
            return this.peers;
        } catch (err) {
            console.error('[NearbyService] getPeers failed:', err);
            return [];
        }
    }

    // ═══════════════════════════════════════════════
    //  CONNECTION
    // ═══════════════════════════════════════════════

    /**
     * Connect to a specific peer by MAC address
     */
    async connectToPeer(deviceAddress) {
        try {
            await connect(deviceAddress);
            console.log('[NearbyService] Connected to:', deviceAddress);
            this.connectedDevice = deviceAddress;
            return true;
        } catch (err) {
            console.error('[NearbyService] Connect failed:', err);
            return false;
        }
    }

    /**
     * Disconnect from the current peer
     */
    async disconnect() {
        try {
            await cancelConnect();
            this.connectedDevice = null;
            console.log('[NearbyService] Disconnected');
            return true;
        } catch (err) {
            console.error('[NearbyService] Disconnect failed:', err);
            return false;
        }
    }

    /**
     * Get connection details (IP addresses, group owner info)
     */
    async getConnectionDetails() {
        try {
            return await getConnectionInfo();
        } catch (err) {
            console.error('[NearbyService] getConnectionDetails failed:', err);
            return null;
        }
    }

    // ═══════════════════════════════════════════════
    //  MESSAGING (for Checkpoint 4)
    // ═══════════════════════════════════════════════

    /**
     * Send a text message to the connected peer
     */
    async send(message) {
        try {
            await sendMessage(message);
            console.log('[NearbyService] Sent message');
            return true;
        } catch (err) {
            console.error('[NearbyService] Send failed:', err);
            return false;
        }
    }

    /**
     * Start listening for incoming messages
     */
    async startReceiving() {
        try {
            const msg = await receiveMessage();
            console.log('[NearbyService] Received:', msg);
            if (this._onMessageReceived) {
                this._onMessageReceived(msg);
            }
            return msg;
        } catch (err) {
            console.error('[NearbyService] Receive failed:', err);
            return null;
        }
    }

    // ═══════════════════════════════════════════════
    //  CALLBACK SETTERS (for screens to hook into)
    // ═══════════════════════════════════════════════

    onPeersUpdated(callback) {
        this._onPeersUpdated = callback;
    }

    onConnectionChanged(callback) {
        this._onConnectionChanged = callback;
    }

    onDeviceChanged(callback) {
        this._onDeviceChanged = callback;
    }

    onMessageReceived(callback) {
        this._onMessageReceived = callback;
    }

    // ═══════════════════════════════════════════════
    //  CLEANUP
    // ═══════════════════════════════════════════════

    destroy() {
        this.subscriptions.forEach(sub => {
            if (sub && sub.remove) {
                sub.remove();
            }
        });
        this.subscriptions = [];
        this.isInitialized = false;
        this.isDiscovering = false;
        this.peers = [];
        this.connectedDevice = null;
        NearbyService._instance = null;
        console.log('[NearbyService] Destroyed');
    }
}

export default NearbyService;
