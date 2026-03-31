/**
 * StorageService - Centralized AsyncStorage wrapper for MeshChat
 * 
 * ONLY file that imports AsyncStorage directly.
 * All data persistence goes through this service.
 * 
 * Keys:
 *   @meshchat:username        — user's display name (string)
 *   @meshchat:chat:<peerMac>  — message array (JSON)
 *   @meshchat:peer:<peerMac>  — peer metadata { name, lastSeen }
 *   @meshchat:channel:public  — public channel messages (JSON array)
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PUBLIC_CHANNEL_KEY, MAX_PUBLIC_MESSAGES } from '../constants/BLEConstants';

const PREFIX = '@meshchat:';
const CHAT_PREFIX = `${PREFIX}chat:`;
const PEER_PREFIX = `${PREFIX}peer:`;
const USERNAME_KEY = `${PREFIX}username`;

class StorageService {
    // ═══════════════════════════════════════════
    //  USERNAME
    // ═══════════════════════════════════════════

    static async getUsername() {
        try {
            return await AsyncStorage.getItem(USERNAME_KEY);
        } catch (err) {
            console.error('[StorageService] getUsername failed:', err);
            return null;
        }
    }

    static async setUsername(name) {
        try {
            await AsyncStorage.setItem(USERNAME_KEY, name);
            return true;
        } catch (err) {
            console.error('[StorageService] setUsername failed:', err);
            return false;
        }
    }

    // ═══════════════════════════════════════════
    //  MESSAGES
    // ═══════════════════════════════════════════

    /**
     * Save a single message to the chat history for a peer.
     * Messages are appended to a JSON array under chat:<peerMac>.
     * 
     * @param {string} peerMac - Peer's MAC address (AA:BB:CC:DD:EE:FF)
     * @param {object} message - { id, text, sender, isMe, timestamp }
     */
    static async saveMessage(peerMac, message) {
        try {
            const key = `${CHAT_PREFIX}${peerMac}`;
            const existing = await AsyncStorage.getItem(key);
            const messages = existing ? JSON.parse(existing) : [];
            messages.push(message);
            await AsyncStorage.setItem(key, JSON.stringify(messages));
            return true;
        } catch (err) {
            console.error('[StorageService] saveMessage failed:', err);
            return false;
        }
    }

    /**
     * Get all messages for a peer, sorted by timestamp.
     */
    static async getMessages(peerMac) {
        try {
            const key = `${CHAT_PREFIX}${peerMac}`;
            const data = await AsyncStorage.getItem(key);
            if (!data) return [];
            const messages = JSON.parse(data);
            return messages.sort((a, b) => a.timestamp - b.timestamp);
        } catch (err) {
            console.error('[StorageService] getMessages failed:', err);
            return [];
        }
    }

    // ═══════════════════════════════════════════
    //  PEER METADATA
    // ═══════════════════════════════════════════

    /**
     * Save peer display name and metadata.
     */
    static async savePeer(peerMac, peerName) {
        try {
            const key = `${PEER_PREFIX}${peerMac}`;
            const data = { name: peerName, lastSeen: Date.now() };
            await AsyncStorage.setItem(key, JSON.stringify(data));
            return true;
        } catch (err) {
            console.error('[StorageService] savePeer failed:', err);
            return false;
        }
    }

    static async getPeer(peerMac) {
        try {
            const key = `${PEER_PREFIX}${peerMac}`;
            const data = await AsyncStorage.getItem(key);
            return data ? JSON.parse(data) : null;
        } catch (err) {
            console.error('[StorageService] getPeer failed:', err);
            return null;
        }
    }

    // ═══════════════════════════════════════════
    //  PUBLIC CHANNEL
    // ═══════════════════════════════════════════

    /**
     * Append a message to the public channel, trimming to MAX_PUBLIC_MESSAGES.
     */
    static async savePublicMessage(message) {
        try {
            const data = await AsyncStorage.getItem(PUBLIC_CHANNEL_KEY);
            const messages = data ? JSON.parse(data) : [];
            // Dedup by id
            if (messages.some(m => m.id === message.id)) return true;
            messages.push(message);
            // Trim to max
            const trimmed = messages.length > MAX_PUBLIC_MESSAGES
                ? messages.slice(-MAX_PUBLIC_MESSAGES)
                : messages;
            await AsyncStorage.setItem(PUBLIC_CHANNEL_KEY, JSON.stringify(trimmed));
            return true;
        } catch (err) {
            console.error('[StorageService] savePublicMessage failed:', err);
            return false;
        }
    }

    /**
     * Get all public channel messages sorted by timestamp.
     */
    static async getPublicMessages() {
        try {
            const data = await AsyncStorage.getItem(PUBLIC_CHANNEL_KEY);
            if (!data) return [];
            const messages = JSON.parse(data);
            return messages.sort((a, b) => a.timestamp - b.timestamp);
        } catch (err) {
            console.error('[StorageService] getPublicMessages failed:', err);
            return [];
        }
    }

    /**
     * Clear all public channel messages.
     */
    static async clearPublicMessages() {
        try {
            await AsyncStorage.removeItem(PUBLIC_CHANNEL_KEY);
            return true;
        } catch (err) {
            console.error('[StorageService] clearPublicMessages failed:', err);
            return false;
        }
    }

    // ═══════════════════════════════════════════
    //  INBOX (conversation list)
    // ═══════════════════════════════════════════

    /**
     * Get all conversations for the inbox.
     * Returns [{ peerMac, peerName, lastMessage, lastTimestamp, messageCount }]
     */
    static async getConversations() {
        try {
            const allKeys = await AsyncStorage.getAllKeys();
            const chatKeys = allKeys.filter(k => k.startsWith(CHAT_PREFIX));

            const conversations = [];

            for (const key of chatKeys) {
                const peerMac = key.replace(CHAT_PREFIX, '');
                const data = await AsyncStorage.getItem(key);
                if (!data) continue;

                const messages = JSON.parse(data);
                if (messages.length === 0) continue;

                // Sort to find the latest message
                messages.sort((a, b) => a.timestamp - b.timestamp);
                const lastMsg = messages[messages.length - 1];

                // Get peer name from metadata
                const peerData = await this.getPeer(peerMac);
                const peerName = peerData?.name || peerMac;

                conversations.push({
                    peerMac,
                    peerName,
                    lastMessage: lastMsg.text,
                    lastTimestamp: lastMsg.timestamp,
                    messageCount: messages.length,
                });
            }

            // Sort by most recent conversation first
            conversations.sort((a, b) => b.lastTimestamp - a.lastTimestamp);
            return conversations;
        } catch (err) {
            console.error('[StorageService] getConversations failed:', err);
            return [];
        }
    }

    // ═══════════════════════════════════════════
    //  DELETE
    // ═══════════════════════════════════════════

    static async deleteConversation(peerMac) {
        try {
            const chatKey = `${CHAT_PREFIX}${peerMac}`;
            const peerKey = `${PEER_PREFIX}${peerMac}`;
            await AsyncStorage.multiRemove([chatKey, peerKey]);
            return true;
        } catch (err) {
            console.error('[StorageService] deleteConversation failed:', err);
            return false;
        }
    }

    static async clearAll() {
        try {
            const allKeys = await AsyncStorage.getAllKeys();
            const ourKeys = allKeys.filter(k => k.startsWith(PREFIX));
            if (ourKeys.length > 0) {
                await AsyncStorage.multiRemove(ourKeys);
            }
            return true;
        } catch (err) {
            console.error('[StorageService] clearAll failed:', err);
            return false;
        }
    }
}

export default StorageService;
