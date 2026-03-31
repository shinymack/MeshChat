package com.meshchat;

import android.content.Intent;
import android.os.Build;
import android.util.Log;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

import javax.annotation.Nonnull;

/**
 * Simple native module to start/stop MeshForegroundService from JavaScript.
 */
public class ForegroundServiceModule extends ReactContextBaseJavaModule {
    private static final String TAG = "ForegroundServiceModule";
    private final ReactApplicationContext reactContext;

    public ForegroundServiceModule(ReactApplicationContext context) {
        super(context);
        this.reactContext = context;
    }

    @Override
    @Nonnull
    public String getName() {
        return "MeshForegroundService";
    }

    @ReactMethod
    public void start(Promise promise) {
        try {
            Intent intent = new Intent(reactContext, MeshForegroundService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                reactContext.startForegroundService(intent);
            } else {
                reactContext.startService(intent);
            }
            Log.d(TAG, "Foreground service started from JS");
            promise.resolve(true);
        } catch (Exception e) {
            Log.e(TAG, "Failed to start service: " + e.getMessage(), e);
            promise.reject("FG_ERROR", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void stop(Promise promise) {
        try {
            Intent intent = new Intent(reactContext, MeshForegroundService.class);
            reactContext.stopService(intent);
            Log.d(TAG, "Foreground service stopped from JS");
            promise.resolve(true);
        } catch (Exception e) {
            Log.e(TAG, "Failed to stop service: " + e.getMessage(), e);
            promise.reject("FG_ERROR", e.getMessage(), e);
        }
    }
}
