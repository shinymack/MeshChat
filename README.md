# MeshChat

Offline peer-to-peer messaging for Android using Bluetooth Low Energy.

## Features

- No internet required
- Bluetooth Low Energy (BLE) transport
- Dual-role discovery (Central + Peripheral)
- Automatic MAC rotation handling
- Message deduplication
- Foreground service for background reliability

## Architecture

- React Native frontend
- Custom Java native modules for BLE GATT and Advertising
- AsyncStorage for local message/peer persistence

## Setup

1. bun install
2. cd android && ./gradlew assembleDebug
3. npx react-native run-android
