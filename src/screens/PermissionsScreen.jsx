import React, { useState, useCallback } from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    StatusBar,
    PermissionsAndroid,
    Platform,
    ScrollView,
    Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

// All the permissions MeshChat needs
const REQUIRED_PERMISSIONS = [
    {
        key: PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        label: 'BLUETOOTH_SCAN',
        desc: 'Scan for nearby devices',
    },
    {
        key: PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
        label: 'BLUETOOTH_ADVERTISE',
        desc: 'Make this device visible',
    },
    {
        key: PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        label: 'BLUETOOTH_CONNECT',
        desc: 'Connect to nearby devices',
    },
    {
        key: PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        label: 'ACCESS_FINE_LOCATION',
        desc: 'Required for BLE discovery',
    },
    {
        key: PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
        label: 'ACCESS_COARSE_LOCATION',
        desc: 'Required for Wi-Fi scanning',
    },
];

// Add NEARBY_WIFI_DEVICES only on Android 13+
if (Platform.Version >= 33) {
    REQUIRED_PERMISSIONS.push({
        key: PermissionsAndroid.PERMISSIONS.NEARBY_WIFI_DEVICES,
        label: 'NEARBY_WIFI_DEVICES',
        desc: 'Wi-Fi Direct data transfer',
    });
}

const PermissionsScreen = ({ navigation }) => {
    const [statuses, setStatuses] = useState({});

    // Re-check permissions every time the screen comes into focus
    const checkPermissions = useCallback(async () => {
        const result = {};
        for (const perm of REQUIRED_PERMISSIONS) {
            try {
                const granted = await PermissionsAndroid.check(perm.key);
                result[perm.key] = granted;
            } catch (e) {
                result[perm.key] = false;
            }
        }
        setStatuses(result);
    }, []);

    useFocusEffect(
        useCallback(() => {
            checkPermissions();
        }, [checkPermissions]),
    );

    const allGranted = REQUIRED_PERMISSIONS.every(p => statuses[p.key] === true);

    const requestAll = async () => {
        try {
            const keys = REQUIRED_PERMISSIONS.map(p => p.key);
            const results = await PermissionsAndroid.requestMultiple(keys);
            // Re-check after requesting
            await checkPermissions();

            const denied = REQUIRED_PERMISSIONS.filter(
                p => results[p.key] !== PermissionsAndroid.RESULTS.GRANTED,
            );
            if (denied.length > 0) {
                Alert.alert(
                    'Permissions Required',
                    'Some permissions were denied. MeshChat needs all permissions to function offline. You may need to enable them manually in Settings.',
                );
            }
        } catch (err) {
            console.warn('Permission request error:', err);
        }
    };

    return (
        <View style={styles.container}>
            <StatusBar barStyle="light-content" backgroundColor="#000000" />

            <View style={styles.header}>
                <Text style={styles.title}>PERMISSIONS</Text>
                <Text style={styles.subtitle}>
                    {'> SYSTEM_ACCESS_CHECK'}
                </Text>
            </View>

            <ScrollView style={styles.list}>
                {REQUIRED_PERMISSIONS.map(perm => {
                    const granted = statuses[perm.key];
                    return (
                        <View key={perm.key} style={styles.row}>
                            <Text style={[styles.indicator, granted ? styles.on : styles.off]}>
                                {granted ? '[✓]' : '[✗]'}
                            </Text>
                            <View style={styles.info}>
                                <Text style={styles.permLabel}>{perm.label}</Text>
                                <Text style={styles.permDesc}>{perm.desc}</Text>
                            </View>
                        </View>
                    );
                })}
            </ScrollView>

            <View style={styles.actions}>
                {!allGranted && (
                    <TouchableOpacity
                        style={styles.button}
                        onPress={requestAll}
                        activeOpacity={0.7}>
                        <Text style={styles.buttonText}>[ REQUEST_ALL ]</Text>
                    </TouchableOpacity>
                )}

                <TouchableOpacity
                    style={[styles.button, allGranted ? styles.buttonActive : styles.buttonDim]}
                    onPress={() => {
                        if (allGranted) {
                            navigation.navigate('Radar');
                        } else {
                            Alert.alert(
                                'Missing Permissions',
                                'Grant all permissions before connecting to the mesh.',
                            );
                        }
                    }}
                    activeOpacity={0.7}>
                    <Text
                        style={[
                            styles.buttonText,
                            !allGranted && { color: '#333333' },
                        ]}>
                        {allGranted ? '[ CONNECT_TO_MESH ]' : '[ LOCKED ]'}
                    </Text>
                </TouchableOpacity>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#000000',
        padding: 24,
        paddingTop: 60,
        paddingBottom: 40,
    },
    header: {
        marginBottom: 30,
    },
    title: {
        fontFamily: 'monospace',
        fontSize: 32,
        fontWeight: 'bold',
        color: '#00FF00',
        letterSpacing: 2,
    },
    subtitle: {
        fontFamily: 'monospace',
        fontSize: 13,
        color: '#008F11',
        marginTop: 6,
    },
    list: {
        flex: 1,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: '#111111',
    },
    indicator: {
        fontFamily: 'monospace',
        fontSize: 16,
        marginRight: 12,
        width: 32,
    },
    on: {
        color: '#00FF00',
    },
    off: {
        color: '#FF3333',
    },
    info: {
        flex: 1,
    },
    permLabel: {
        fontFamily: 'monospace',
        fontSize: 13,
        color: '#CCCCCC',
        fontWeight: 'bold',
    },
    permDesc: {
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#555555',
        marginTop: 2,
    },
    actions: {
        gap: 12,
        marginTop: 20,
    },
    button: {
        borderWidth: 1,
        borderColor: '#00FF00',
        paddingVertical: 14,
        alignItems: 'center',
    },
    buttonActive: {
        borderColor: '#00FF00',
    },
    buttonDim: {
        borderColor: '#333333',
    },
    buttonText: {
        fontFamily: 'monospace',
        color: '#00FF00',
        fontSize: 15,
        fontWeight: 'bold',
        letterSpacing: 1,
    },
});

export default PermissionsScreen;
