/**
 * MessageProtocol — Unified packet format for MeshChat
 *
 * Every message (DM and public) goes through pack/unpack.
 * Fields: id, from, type, to, payload, ts, ttl, hops
 */
import { DEFAULT_TTL } from '../constants/BLEConstants';

const _deviceId = `mesh_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const MessageProtocol = {
    /**
     * Generate a unique message ID
     */
    createId() {
        return `${_deviceId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    },

    /**
     * Pack a message into protocol format.
     *
     * @param {'dm'|'public'} type - Message type
     * @param {string} from - Sender nickname
     * @param {string|null} to - Recipient identifier (nickname::deviceName for DM, null for public)
     * @param {string} payload - Message text
     * @param {object} [opts] - Optional overrides
     * @param {number} [opts.ttl] - TTL (default: DEFAULT_TTL)
     * @param {number} [opts.hops] - Hop count (default: 0)
     * @param {string} [opts.id] - Custom ID (auto-generated if omitted)
     * @returns {string} JSON string ready for BLE transmission
     */
    pack(type, from, to, payload, opts = {}) {
        const msg = {
            id: opts.id || this.createId(),
            from,
            type,
            to: to || null,
            payload,
            ts: Date.now(),
            ttl: opts.ttl ?? DEFAULT_TTL,
            hops: opts.hops ?? 0,
        };
        return JSON.stringify(msg);
    },

    /**
     * Unpack a received JSON string into a protocol message.
     *
     * @param {string} raw - JSON string from BLE
     * @returns {object|null} Parsed message or null if invalid
     */
    unpack(raw) {
        try {
            const msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
            // Validate required fields
            if (!msg.id || !msg.from || !msg.type || !msg.payload) {
                console.warn('[Protocol] Invalid packet — missing required fields');
                return null;
            }
            return {
                id: msg.id,
                from: msg.from,
                type: msg.type,       // 'dm' or 'public'
                to: msg.to || null,
                payload: msg.payload,
                ts: msg.ts || Date.now(),
                ttl: msg.ttl ?? DEFAULT_TTL,
                hops: msg.hops ?? 0,
            };
        } catch (e) {
            console.warn('[Protocol] Unpack failed:', e.message);
            return null;
        }
    },

    /**
     * Decrement TTL and increment hops (for relay in Phase 4).
     * Returns new message object or null if TTL exhausted.
     */
    relay(msg) {
        if (msg.ttl <= 0) return null;
        return {
            ...msg,
            ttl: msg.ttl - 1,
            hops: msg.hops + 1,
        };
    },
};

export default MessageProtocol;
