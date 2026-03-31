package com.meshchat;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.util.Log;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import javax.annotation.Nonnull;

/**
 * BLEPeripheralModule — Clean rewrite.
 *
 * GATT server for MeshChat with proper lifecycle handling.
 *
 * Fixed vs. old version:
 *   1. setup() promise now resolves in onServiceAdded() callback (not prematurely)
 *   2. Stored AdvertiseCallback for proper stop (some OEMs need same instance)
 *   3. Guard against concurrent setup() calls
 *   4. Timeout if onServiceAdded never fires (5 second safety net)
 *   5. Full cleanup (stop advertising + close server) before re-setup
 */
@SuppressLint("MissingPermission")
public class BLEPeripheralModule extends ReactContextBaseJavaModule {
    private static final String TAG = "BLEPeripheral";
    private static final int SERVICE_ADD_TIMEOUT_MS = 5000;

    private final ReactApplicationContext reactContext;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    // BLE handles
    private BluetoothManager bluetoothManager;
    private BluetoothAdapter bluetoothAdapter;
    private BluetoothLeAdvertiser advertiser;
    private BluetoothGattServer gattServer;

    // State flags
    private boolean isAdvertising = false;
    private boolean isGattReady = false;
    private boolean isSettingUp = false;
    private boolean isReceiverRegistered = false;

    // Config
    private String serviceUUID;
    private String messageCharUUID;
    private String nameCharUUID;
    private byte[] nameValue = "MeshUser".getBytes(StandardCharsets.UTF_8);

    // Store the AdvertiseCallback so we can pass the SAME instance to stop
    // (Some OEMs like Samsung require this)
    private AdvertiseCallback activeAdvertiseCallback;

    // Pending promise for setup — resolved in onServiceAdded
    private Promise pendingSetupPromise;
    private Runnable setupTimeoutRunnable;

    // ═══════════════════════════════════════════
    //  BT STATE RECEIVER (reliable across all OEMs)
    // ═══════════════════════════════════════════

    private final BroadcastReceiver btStateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!BluetoothAdapter.ACTION_STATE_CHANGED.equals(intent.getAction())) return;

            int state = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, -1);
            String stateStr;
            switch (state) {
                case BluetoothAdapter.STATE_ON:         stateStr = "PoweredOn"; break;
                case BluetoothAdapter.STATE_OFF:        stateStr = "PoweredOff"; break;
                case BluetoothAdapter.STATE_TURNING_ON:  stateStr = "TurningOn"; break;
                case BluetoothAdapter.STATE_TURNING_OFF: stateStr = "TurningOff"; break;
                default: stateStr = "Unknown"; break;
            }

            Log.d(TAG, "📡 BT state: " + stateStr);
            WritableMap params = Arguments.createMap();
            params.putString("state", stateStr);
            emit("BLEBluetoothStateChanged", params);

            if (state == BluetoothAdapter.STATE_OFF) {
                Log.d(TAG, "🔴 BT OFF → cleaning up");
                fullCleanup();
            }
        }
    };

    // ═══════════════════════════════════════════
    //  CONSTRUCTOR
    // ═══════════════════════════════════════════

    public BLEPeripheralModule(ReactApplicationContext context) {
        super(context);
        this.reactContext = context;
    }

    @Override
    @Nonnull
    public String getName() {
        return "BLEPeripheral";
    }

    // ═══════════════════════════════════════════
    //  SETUP (idempotent — safe to call multiple times)
    // ═══════════════════════════════════════════

    @ReactMethod
    public void setup(String svcUUID, String msgUUID, String nmUUID, String displayName, Promise promise) {
        // Guard: reject if already setting up (prevents race conditions)
        if (isSettingUp) {
            Log.w(TAG, "⚠ setup() called while already setting up — rejecting");
            promise.reject("BLE_BUSY", "Setup already in progress");
            return;
        }

        try {
            isSettingUp = true;

            // ── Step 1: Full cleanup of any previous GATT server + advertising ──
            Log.d(TAG, "────────────────────────────────────");
            Log.d(TAG, "  SETUP — cleaning previous state");
            stopAdvertisingInternal();
            closeGattServer();

            // ── Step 2: Store config ──
            this.serviceUUID = svcUUID.toLowerCase();
            this.messageCharUUID = msgUUID.toLowerCase();
            this.nameCharUUID = nmUUID.toLowerCase();
            this.nameValue = displayName.getBytes(StandardCharsets.UTF_8);

            Log.d(TAG, "  Service:  " + this.serviceUUID);
            Log.d(TAG, "  MsgChar:  " + this.messageCharUUID);
            Log.d(TAG, "  NameChar: " + this.nameCharUUID);
            Log.d(TAG, "  Name:     " + displayName);

            // ── Step 3: Get BT handles ──
            bluetoothManager = (BluetoothManager) reactContext.getSystemService(Context.BLUETOOTH_SERVICE);
            if (bluetoothManager == null) {
                failSetup(promise, "BluetoothManager not available");
                return;
            }

            bluetoothAdapter = bluetoothManager.getAdapter();
            if (bluetoothAdapter == null) {
                failSetup(promise, "Bluetooth not available");
                return;
            }

            if (!bluetoothAdapter.isEnabled()) {
                failSetup(promise, "Bluetooth is OFF");
                return;
            }

            if (!bluetoothAdapter.isMultipleAdvertisementSupported()) {
                failSetup(promise, "Device does not support BLE advertising");
                return;
            }

            advertiser = bluetoothAdapter.getBluetoothLeAdvertiser();
            if (advertiser == null) {
                failSetup(promise, "BLE Advertiser unavailable");
                return;
            }

            // Register BT state receiver (idempotent)
            registerBtReceiver();

            // ── Step 4: Open GATT server + add service ──
            // Promise is resolved in onServiceAdded callback (not here!)
            createGattServer(promise);

        } catch (SecurityException se) {
            failSetup(promise, "Permission denied: " + se.getMessage());
        } catch (Exception e) {
            failSetup(promise, "Setup error: " + e.getMessage());
        }
    }

    private void failSetup(Promise promise, String msg) {
        Log.e(TAG, "❌ " + msg);
        isSettingUp = false;
        promise.reject("BLE_ERROR", msg);
    }

    // ═══════════════════════════════════════════
    //  GATT SERVER
    // ═══════════════════════════════════════════

    private void createGattServer(Promise promise) {
        try {
            // Store promise — will be resolved in onServiceAdded
            pendingSetupPromise = promise;

            gattServer = bluetoothManager.openGattServer(reactContext, new BluetoothGattServerCallback() {

                @Override
                public void onServiceAdded(int status, BluetoothGattService service) {
                    // Cancel timeout
                    if (setupTimeoutRunnable != null) {
                        mainHandler.removeCallbacks(setupTimeoutRunnable);
                        setupTimeoutRunnable = null;
                    }

                    if (status == 0) {
                        isGattReady = true;
                        isSettingUp = false;
                        Log.d(TAG, "✅ GATT service registered: " + service.getUuid());
                        if (pendingSetupPromise != null) {
                            pendingSetupPromise.resolve(true);
                            pendingSetupPromise = null;
                        }
                    } else {
                        isSettingUp = false;
                        Log.e(TAG, "❌ GATT service add failed (status " + status + ")");
                        if (pendingSetupPromise != null) {
                            pendingSetupPromise.reject("BLE_ERROR", "Service add failed: status " + status);
                            pendingSetupPromise = null;
                        }
                    }
                }

                @Override
                public void onCharacteristicReadRequest(BluetoothDevice device, int requestId,
                        int offset, BluetoothGattCharacteristic characteristic) {

                    String uuid = characteristic.getUuid().toString().toLowerCase();
                    Log.d(TAG, "📖 READ " + device.getAddress() + " → " + uuid);

                    if (uuid.equals(nameCharUUID)) {
                        // Handle offset for long names (some Centrals read in chunks)
                        byte[] response = offset < nameValue.length
                            ? java.util.Arrays.copyOfRange(nameValue, offset, nameValue.length)
                            : new byte[0];
                        gattServer.sendResponse(device, requestId, 0, offset, response);
                        Log.d(TAG, "  → name: " + new String(nameValue, StandardCharsets.UTF_8));

                        WritableMap params = Arguments.createMap();
                        params.putString("deviceId", device.getAddress());
                        emit("BLEPeripheralRead", params);
                    } else {
                        gattServer.sendResponse(device, requestId, 0, offset, new byte[0]);
                    }
                }

                @Override
                public void onCharacteristicWriteRequest(BluetoothDevice device, int requestId,
                        BluetoothGattCharacteristic characteristic, boolean preparedWrite,
                        boolean responseNeeded, int offset, byte[] value) {

                    String uuid = characteristic.getUuid().toString().toLowerCase();

                    if (uuid.equals(messageCharUUID)) {
                        String text = new String(value, StandardCharsets.UTF_8);
                        Log.d(TAG, "📨 WRITE " + device.getAddress() + " (" + value.length + "B): "
                            + text.substring(0, Math.min(text.length(), 80)));

                        WritableMap params = Arguments.createMap();
                        params.putString("data", text);
                        params.putString("deviceId", device.getAddress());
                        emit("BLEPeripheralWrite", params);
                    }

                    // Always send response if needed (prevents Central timeout)
                    if (responseNeeded && gattServer != null) {
                        gattServer.sendResponse(device, requestId, 0, 0, new byte[0]);
                    }
                }

                @Override
                public void onConnectionStateChange(BluetoothDevice device, int status, int newState) {
                    String s = newState == 2 ? "CONNECTED" : newState == 0 ? "DISCONNECTED" : "STATE_" + newState;
                    Log.d(TAG, "🔗 " + device.getAddress() + " → " + s + " (status " + status + ")");
                }
            });

            if (gattServer == null) {
                failSetup(promise, "openGattServer returned null");
                pendingSetupPromise = null;
                return;
            }
            Log.d(TAG, "✅ GATT server opened");

            // ── Create service + characteristics ──
            BluetoothGattService service = new BluetoothGattService(
                UUID.fromString(serviceUUID),
                BluetoothGattService.SERVICE_TYPE_PRIMARY
            );

            // Name (READ)
            BluetoothGattCharacteristic nameChar = new BluetoothGattCharacteristic(
                UUID.fromString(nameCharUUID),
                BluetoothGattCharacteristic.PROPERTY_READ,
                BluetoothGattCharacteristic.PERMISSION_READ
            );
            nameChar.setValue(nameValue);
            service.addCharacteristic(nameChar);

            // Message (WRITE + WRITE_NO_RESPONSE)
            BluetoothGattCharacteristic msgChar = new BluetoothGattCharacteristic(
                UUID.fromString(messageCharUUID),
                BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE,
                BluetoothGattCharacteristic.PERMISSION_WRITE
            );
            service.addCharacteristic(msgChar);

            boolean ok = gattServer.addService(service);
            if (!ok) {
                failSetup(promise, "addService returned false");
                pendingSetupPromise = null;
                return;
            }

            // ── Safety timeout: if onServiceAdded never fires within 5s ──
            setupTimeoutRunnable = () -> {
                if (pendingSetupPromise != null) {
                    Log.e(TAG, "❌ onServiceAdded timeout (5s) — GATT may be in bad state");
                    isSettingUp = false;
                    pendingSetupPromise.reject("BLE_TIMEOUT", "GATT service registration timed out");
                    pendingSetupPromise = null;
                }
            };
            mainHandler.postDelayed(setupTimeoutRunnable, SERVICE_ADD_TIMEOUT_MS);

            Log.d(TAG, "  Waiting for onServiceAdded callback...");

        } catch (SecurityException se) {
            failSetup(promise, "GATT permission error: " + se.getMessage());
            pendingSetupPromise = null;
        } catch (Exception e) {
            failSetup(promise, "GATT error: " + e.getMessage());
            pendingSetupPromise = null;
        }
    }

    // ═══════════════════════════════════════════
    //  ADVERTISING
    // ═══════════════════════════════════════════

    @ReactMethod
    public void startAdvertising(Promise promise) {
        if (isAdvertising) {
            Log.w(TAG, "Already advertising");
            promise.resolve(true);
            return;
        }

        if (advertiser == null) {
            Log.e(TAG, "❌ No advertiser — call setup() first");
            promise.reject("BLE_ERROR", "Advertiser not initialized");
            return;
        }

        try {
            AdvertiseSettings settings = new AdvertiseSettings.Builder()
                .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
                .setConnectable(true)
                .setTimeout(0)
                .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
                .build();

            AdvertiseData data = new AdvertiseData.Builder()
                .setIncludeDeviceName(false)
                .addServiceUuid(new ParcelUuid(UUID.fromString(serviceUUID)))
                .build();

            AdvertiseData scanResponse = new AdvertiseData.Builder()
                .setIncludeDeviceName(true)
                .build();

            // Store callback — MUST use same instance for stopAdvertising on some OEMs
            activeAdvertiseCallback = new AdvertiseCallback() {
                @Override
                public void onStartSuccess(AdvertiseSettings settingsInEffect) {
                    isAdvertising = true;
                    Log.d(TAG, "✅ ADVERTISING — mode:" + settingsInEffect.getMode()
                        + " power:" + settingsInEffect.getTxPowerLevel());
                    promise.resolve(true);
                }

                @Override
                public void onStartFailure(int errorCode) {
                    isAdvertising = false;
                    activeAdvertiseCallback = null;
                    String msg;
                    switch (errorCode) {
                        case ADVERTISE_FAILED_DATA_TOO_LARGE:        msg = "DATA_TOO_LARGE"; break;
                        case ADVERTISE_FAILED_TOO_MANY_ADVERTISERS:  msg = "TOO_MANY_ADVERTISERS"; break;
                        case ADVERTISE_FAILED_ALREADY_STARTED:       msg = "ALREADY_STARTED"; break;
                        case ADVERTISE_FAILED_INTERNAL_ERROR:        msg = "INTERNAL_ERROR"; break;
                        case ADVERTISE_FAILED_FEATURE_UNSUPPORTED:   msg = "UNSUPPORTED"; break;
                        default:                                     msg = "UNKNOWN_" + errorCode; break;
                    }
                    Log.e(TAG, "❌ Advertise failed: " + msg);
                    promise.reject("BLE_ADV_ERROR", msg);
                }
            };

            advertiser.startAdvertising(settings, data, scanResponse, activeAdvertiseCallback);
            Log.d(TAG, "  startAdvertising called...");

        } catch (SecurityException se) {
            Log.e(TAG, "❌ ADVERTISE permission denied", se);
            promise.reject("BLE_PERM", se.getMessage());
        } catch (Exception e) {
            Log.e(TAG, "❌ startAdvertising error", e);
            promise.reject("BLE_ERROR", e.getMessage());
        }
    }

    @ReactMethod
    public void stopAdvertising(Promise promise) {
        try {
            stopAdvertisingInternal();
            promise.resolve(true);
        } catch (Exception e) {
            Log.e(TAG, "stopAdvertising error: " + e.getMessage());
            promise.reject("BLE_ERROR", e.getMessage());
        }
    }

    // ═══════════════════════════════════════════
    //  UPDATE NAME
    // ═══════════════════════════════════════════

    @ReactMethod
    public void updateName(String newName, Promise promise) {
        this.nameValue = newName.getBytes(StandardCharsets.UTF_8);
        Log.d(TAG, "Name → " + newName);
        promise.resolve(true);
    }

    // ═══════════════════════════════════════════
    //  STOP
    // ═══════════════════════════════════════════

    @ReactMethod
    public void stop(Promise promise) {
        try {
            fullCleanup();
            unregisterBtReceiver();
            Log.d(TAG, "Stopped");
            promise.resolve(true);
        } catch (Exception e) {
            Log.e(TAG, "Stop error: " + e.getMessage());
            promise.reject("BLE_ERROR", e.getMessage());
        }
    }

    // ═══════════════════════════════════════════
    //  INTERNAL CLEANUP METHODS
    // ═══════════════════════════════════════════

    /**
     * Stop advertising using the SAME callback instance that was used to start.
     * Required on Samsung and other OEMs that validate callback identity.
     */
    private void stopAdvertisingInternal() {
        if (advertiser != null && isAdvertising && activeAdvertiseCallback != null) {
            try {
                advertiser.stopAdvertising(activeAdvertiseCallback);
                Log.d(TAG, "  Advertising stopped");
            } catch (Exception e) {
                Log.w(TAG, "  Stop advertising error: " + e.getMessage());
            }
        }
        isAdvertising = false;
        activeAdvertiseCallback = null;
    }

    /**
     * Close the GATT server. Must be called before opening a new one.
     */
    private void closeGattServer() {
        if (gattServer != null) {
            try {
                gattServer.clearServices();
                gattServer.close();
                Log.d(TAG, "  GATT server closed");
            } catch (Exception e) {
                Log.w(TAG, "  GATT close error: " + e.getMessage());
            }
        }
        gattServer = null;
        isGattReady = false;
    }

    /**
     * Full cleanup — stop everything. Called on BT OFF and explicit stop.
     */
    private void fullCleanup() {
        stopAdvertisingInternal();
        closeGattServer();
        advertiser = null;
        isSettingUp = false;
        Log.d(TAG, "  ✅ Full cleanup done");
    }

    // ═══════════════════════════════════════════
    //  BT RECEIVER
    // ═══════════════════════════════════════════

    private void registerBtReceiver() {
        if (!isReceiverRegistered) {
            IntentFilter filter = new IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED);
            reactContext.registerReceiver(btStateReceiver, filter);
            isReceiverRegistered = true;
            Log.d(TAG, "📡 BT receiver registered");
        }
    }

    private void unregisterBtReceiver() {
        if (isReceiverRegistered) {
            try {
                reactContext.unregisterReceiver(btStateReceiver);
            } catch (Exception e) {
                Log.w(TAG, "Unregister error: " + e.getMessage());
            }
            isReceiverRegistered = false;
        }
    }

    // ═══════════════════════════════════════════
    //  HELPERS
    // ═══════════════════════════════════════════

    private void emit(String event, WritableMap params) {
        if (reactContext.hasActiveReactInstance()) {
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                .emit(event, params);
        }
    }

    @ReactMethod
    public void addListener(String eventName) {}

    @ReactMethod
    public void removeListeners(Integer count) {}
}
