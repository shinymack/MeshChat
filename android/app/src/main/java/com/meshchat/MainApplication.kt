package com.meshchat

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeHost
import com.facebook.react.ReactPackage
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.load
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.defaults.DefaultReactNativeHost
import com.facebook.react.flipper.ReactNativeFlipper
import com.facebook.soloader.SoLoader

class MainApplication : Application(), ReactApplication {

  override val reactNativeHost: ReactNativeHost =
      object : DefaultReactNativeHost(this) {
        override fun getPackages(): List<ReactPackage> =
            PackageList(this).packages.apply {
              add(ForegroundServicePackage())
              add(BLEPeripheralPackage())
            }

        override fun getJSMainModuleName(): String = "index"

        override fun getUseDeveloperSupport(): Boolean {
            if (!BuildConfig.DEBUG) return false
            
            val prefs = android.preference.PreferenceManager.getDefaultSharedPreferences(applicationContext)
            val customHost = prefs.getString("debug_http_host", null)
            
            var hostToCheck = "10.0.2.2"
            var portToCheck = 8081
            if (!customHost.isNullOrEmpty()) {
                val parts = customHost.split(":")
                hostToCheck = parts[0]
                if (parts.size > 1) {
                    portToCheck = parts[1].toIntOrNull() ?: 8081
                }
            }
            
            var isMetroAvailable = false
            val t = Thread {
                try {
                    val socket = java.net.Socket()
                    if (!customHost.isNullOrEmpty()) {
                        socket.connect(java.net.InetSocketAddress(hostToCheck, portToCheck), 200)
                        socket.close()
                        isMetroAvailable = true
                        return@Thread
                    }
                    socket.connect(java.net.InetSocketAddress("127.0.0.1", 8081), 200)
                    socket.close()
                    isMetroAvailable = true
                } catch (e: Exception) {
                    try {
                        val socket2 = java.net.Socket()
                        socket2.connect(java.net.InetSocketAddress("10.0.2.2", 8081), 200)
                        socket2.close()
                        isMetroAvailable = true
                    } catch (e2: Exception) { }
                }
            }
            t.start()
            t.join(300)
            
            return isMetroAvailable
        }

        override val isNewArchEnabled: Boolean = BuildConfig.IS_NEW_ARCHITECTURE_ENABLED
        override val isHermesEnabled: Boolean = BuildConfig.IS_HERMES_ENABLED
      }

  override val reactHost: ReactHost
    get() = getDefaultReactHost(this.applicationContext, reactNativeHost)

  override fun onCreate() {
    super.onCreate()
    SoLoader.init(this, false)
    if (BuildConfig.IS_NEW_ARCHITECTURE_ENABLED) {
      // If you opted-in for the New Architecture, we load the native entry point for this app.
      load()
    }
    ReactNativeFlipper.initializeFlipper(this, reactNativeHost.reactInstanceManager)
  }
}
