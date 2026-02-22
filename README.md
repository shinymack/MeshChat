# MeshChat 

MeshChat is a completely offline, peer-to-peer (P2P) messaging application that leverages Wi-Fi Direct to create local mesh networks. It allows users to discover nearby devices, establish decentralized connections, and chat without requiring an internet or cellular connection.

## Features
- **Offline Messaging:** Chat without internet, cellular data, or servers.
- **P2P Discovery:** Find and connect to nearby devices using Wi-Fi Direct.
- **Mesh Routing (Multi-Hop):** Messages route through intermediary devices to reach destinations further away.
- **Decentralized:** No central server means privacy and autonomy.

## Environment Setup
Follow the `INSTRUCTIONS.md` file in this directory to learn how to deploy MeshChat to your physical Android device via USB and utilize Hot Reloading. 

*Note: The Android Emulator does not support Wi-Fi Direct. You MUST use a physical Android device to test peer discovery and connections.*

## Architecture
This project is built using:
- **React Native** (CLI, JavaScript)
- **React Navigation** (Native Stack)
- **react-native-wifi-p2p**

The core domain logic lives inside `src/`.
- `navigation/`: Routing configs
- `screens/`: UI Presentation (Welcome, Permissions, Radar, Home)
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
