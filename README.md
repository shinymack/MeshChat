# MeshChat

Offline peer-to-peer messaging over Bluetooth Low Energy (BLE) for Android.

No internet. No servers. No SIM card.

---

## What it does

- Devices auto-discover each other via BLE scanning and connect automatically
- Send private 1-on-1 messages or broadcast to a public channel
- Messages relay through intermediate devices (multi-hop, TTL-limited)
- Works entirely offline — no infrastructure required

## Stack

| Layer | Technology |
|---|---|
| Framework | React Native 0.73 |
| BLE Central (scanner) | react-native-ble-plx |
| BLE Peripheral (GATT server) | Custom Java — `BLEPeripheralModule.java` |
| Background persistence | Android Foreground Service |
| Storage | AsyncStorage |

The peripheral GATT server is written from scratch in Java — no React Native library exposes the server-side BLE API needed for this use case.

## Project structure

```
src/
  services/
    BLEService.js        — all BLE logic (scan, connect, send, relay, queue)
    MessageProtocol.js   — JSON message pack/unpack
    StorageService.js    — AsyncStorage persistence
  screens/
    InboxScreen.jsx
    ChatScreen.jsx
    PublicScreen.jsx
android/app/src/main/java/com/meshchat/
  BLEPeripheralModule.java   — GATT server + BLE advertising
  MeshForegroundService.java — keeps BLE alive in background
paper.tex                    — IEEE research paper (LaTeX)
```

## Running locally

```bash
bun install
bun run android
```

Requires Android SDK, a physical Android device (BLE doesn't work in emulator).

## Authors

Akash Kawle · Sumedh Charjan · Vinay Gupta  
Veermata Jijabai Technological Institute, Mumbai
