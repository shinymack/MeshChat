/**
 * BLEConstants - UUIDs and configuration for MeshChat BLE transport
 * 
 * NEVER change these UUIDs after deployment — they identify MeshChat devices.
 */

// MeshChat Service UUID — scanner filters on this
export const MESHCHAT_SERVICE_UUID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

// Message Characteristic — centrals write messages here, peripherals notify
export const MESSAGE_CHAR_UUID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567891';

// Name Characteristic — holds the device owner's display name (READ)
export const NAME_CHAR_UUID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567892';

// Default TTL for message hopping
export const DEFAULT_TTL = 7;

// Max seen-ID cache size for deduplication
export const MAX_SEEN_IDS = 500;

// BLE scan duration before pausing (ms) — scan duty cycle to save battery
export const SCAN_INTERVAL_MS = 5000;

// MTU we request during negotiation (Android max is typically 512)
export const REQUESTED_MTU = 512;

// Public channel storage key
export const PUBLIC_CHANNEL_KEY = '@meshchat:channel:public';

// Max public channel messages stored locally (ephemeral — trim old ones)
export const MAX_PUBLIC_MESSAGES = 200;

// Characteristic properties/permissions for react-native-ble-peripheral
// Properties: READ=2, WRITE=8, NOTIFY=16
// Permissions: READ=1, WRITE=16
export const CHAR_PROPERTIES = {
    READ: 2,
    WRITE: 8,
    WRITE_NO_RESPONSE: 4,
    NOTIFY: 16,
};

export const CHAR_PERMISSIONS = {
    READ: 1,
    WRITE: 16,
};
