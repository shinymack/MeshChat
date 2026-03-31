/**
 * StatusBanner — Warning bar for BT off / Permissions missing.
 * Auto-disappears when condition resolves.
 */
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import BLEService from '../services/BLEService';

const StatusBanner = () => {
    const [bt, setBt] = useState('Unknown');
    const [permsOk, setPermsOk] = useState(true);

    useEffect(() => {
        const ble = BLEService.get();
        const unsub = ble.on('btState', setBt);

        const check = async () => {
            const { ok } = await ble.checkPermissions();
            setPermsOk(ok);
        };
        check();
        const iv = setInterval(check, 5000);

        return () => { unsub(); clearInterval(iv); };
    }, []);

    const off = bt === 'PoweredOff';
    const turning = bt === 'TurningOn' || bt === 'TurningOff';
    if (!off && !turning && permsOk) return null;

    return (
        <View style={s.wrap}>
            {off && (
                <View style={s.bar}>
                    <Text style={s.txt}>📡  Bluetooth is disabled — turn it on to connect</Text>
                </View>
            )}
            {turning && (
                <View style={[s.bar, { backgroundColor: '#1e3a5f' }]}>
                    <Text style={[s.txt, { color: '#93c5fd' }]}>⏳  Bluetooth is changing state...</Text>
                </View>
            )}
            {!permsOk && !off && (
                <View style={[s.bar, { backgroundColor: '#7f1d1d' }]}>
                    <Text style={[s.txt, { color: '#fca5a5' }]}>🔒  Permissions required — go to Settings</Text>
                </View>
            )}
        </View>
    );
};

const s = StyleSheet.create({
    wrap: { width: '100%' },
    bar: {
        backgroundColor: '#78350f',
        paddingVertical: 10,
        paddingHorizontal: 16,
    },
    txt: {
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#fbbf24',
        fontWeight: 'bold',
    },
});

export default StatusBanner;
