package com.meshchat;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import androidx.annotation.Nullable;

/**
 * Foreground service — persistent unclosable notification while MeshChat runs.
 * 
 * Shows "MeshChat • Listening for nearby messages" in the notification panel.
 * Keeps BLE scanning/advertising alive when the app is backgrounded.
 * Cannot be dismissed by the user (setOngoing = true).
 * Returns START_STICKY so Android restarts it if killed.
 */
public class MeshForegroundService extends Service {
    private static final String TAG = "MeshForegroundService";
    private static final String CHANNEL_ID = "meshchat_bg_channel";
    private static final int NOTIFICATION_ID = 1001;

    @Override
    public void onCreate() {
        super.onCreate();
        Log.d(TAG, "Service created");
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Log.d(TAG, "onStartCommand — starting foreground");

        Intent notificationIntent = new Intent(this, MainActivity.class);
        notificationIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            this, 0, notificationIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = null;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            notification = new Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("MeshChat")
                .setContentText("Listening for nearby messages")
                .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
                .setContentIntent(pendingIntent)
                .setOngoing(true)        // Cannot be dismissed
                .setShowWhen(false)      // No timestamp
                .setCategory(Notification.CATEGORY_SERVICE)
                .build();
        }

        // CRITICAL: Must be called within 5 seconds of onStartCommand
        startForeground(NOTIFICATION_ID, notification);
        Log.d(TAG, "Foreground notification active");

        return START_STICKY;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        Log.d(TAG, "Service destroyed");
        super.onDestroy();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "MeshChat Background",
                NotificationManager.IMPORTANCE_LOW  // No sound, shows in notification bar
            );
            channel.setDescription("Keeps MeshChat listening for nearby Bluetooth messages");
            channel.setShowBadge(false);

            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
                Log.d(TAG, "Notification channel created");
            }
        }
    }
}
