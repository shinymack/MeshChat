# MeshChat 📡

MeshChat is a completely offline, peer-to-peer (P2P) messaging application that leverages Wi-Fi Direct to create local mesh networks. It allows users to discover nearby devices, establish decentralized connections, and chat without requiring an internet or cellular connection.

## Current Checkpoint Status
- **✅ Checkpoint 1:** Project Skeleton & Android Permissions (BLE, WiFi, Location)
- **✅ Checkpoint 2:** Neighbor Discovery (The Radar & `NearbyService`)
- **🚧 Checkpoint 3 (Up Next):** P2P Connection Establishment (Handshakes & State Machine)
- **🔜 Checkpoint 4:** Direct Messaging (1-to-1)
- **🔜 Checkpoint 5:** The Mesh Relay (Multi-Hop Routing)
- **🔜 Checkpoint 6:** Persistence, Polish & Distribution

## Environment Setup
Follow the `INSTRUCTIONS.md` file in this directory to learn how to deploy MeshChat to your physical Android device via USB and utilize Hot Reloading. 

*Note: The Android Emulator does not support Wi-Fi Direct. You MUST use a physical Android device to test peer discovery and connections.*

## Architecture
This project is built using:
- **React Native CLI** (JavaScript)
- **React Navigation** (Native Stack)
- **react-native-wifi-p2p**

The core domain logic lives inside `src/`.
- `navigation/`: Routing configs
- `screens/`: UI Presentation (Welcome, Permissions, Radar)
- `services/`: Native hardware wrappers (`NearbyService`)

## Running the App

1. Ensure Java is set up:
```bash
export JAVA_HOME=$HOME/java/jdk-17.0.2
export PATH=$JAVA_HOME/bin:$PATH
```

2. Start the Metro Bundler:
```bash
npm start
```

3. Open a new terminal and install the Android app to your phone via USB:
```bash
npx react-native run-android
```
