/**
 * RadarScreen — Manual scan, discover peers, connect
 *
 * BLE already initialized by InboxScreen.
 * User taps SCAN → discovers peers → taps peer → connects → navigates to Chat.
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
    View, Text, TouchableOpacity, StyleSheet, StatusBar,
    FlatList, Animated, ActivityIndicator,
} from 'react-native';
import BLEService from '../services/BLEService';
import StatusBanner from '../components/StatusBanner';

const RadarScreen = ({ navigation }) => {
    const [peers, setPeers] = useState([]);
    const [scanning, setScanning] = useState(false);
    const [connecting, setConnecting] = useState(null);
    const [bt, setBt] = useState('Unknown');
    const [logs, setLogs] = useState([]);

    const ble = useRef(null);
    const pulse = useRef(new Animated.Value(1)).current;

    const log = useCallback((msg) => {
        const t = new Date().toLocaleTimeString('en-US', { hour12: false });
        setLogs(prev => [`[${t}] ${msg}`, ...prev].slice(0, 25));
    }, []);

    // Pulse animation
    useEffect(() => {
        const anim = Animated.loop(Animated.sequence([
            Animated.timing(pulse, { toValue: 1.3, duration: 1000, useNativeDriver: true }),
            Animated.timing(pulse, { toValue: 1, duration: 1000, useNativeDriver: true }),
        ]));
        if (scanning) anim.start();
        return () => anim.stop();
    }, [scanning, pulse]);

    // Setup subscriptions
    useEffect(() => {
        const b = BLEService.get();
        ble.current = b;
        log('RADAR_READY');

        const u1 = b.on('discovery', (peer) => {
            setPeers(prev => {
                // ── Dedup by name: remove old entry with same name (MAC rotation) ──
                const filtered = prev.filter(
                    p => p.name !== peer.name || peer.name === 'MeshChat Peer'
                );
                // Skip if exact deviceId already present
                if (filtered.some(p => p.deviceId === peer.deviceId)) return filtered;
                log(`FOUND: ${peer.name} (${peer.rssi}dBm)`);
                return [...filtered, peer];
            });
        });

        const u2 = b.on('btState', (s) => {
            setBt(s);
            if (s === 'PoweredOff') {
                setScanning(false);
                setPeers([]);
                log('BT_OFF');
            }
        });

        const u3 = b.on('connect', ({ deviceId, name }) => {
            log(`CONNECTED: ${name}`);
            setConnecting(null);
            navigation.navigate('Chat', { peerMac: deviceId, peerName: name });
        });

        const u4 = b.on('disconnect', (id) => log(`DISCONNECTED: ${id?.slice(-5)}`));

        return () => {
            if (ble.current?.scanning) ble.current.stopScan();
            u1(); u2(); u3(); u4();
        };
    }, [log, navigation]);

    const doScan = async () => {
        if (!ble.current) return;
        if (!ble.current.initialized) {
            log('INIT_BLE...');
            await ble.current.init();
        }
        setPeers([]);
        const ok = await ble.current.startScan();
        setScanning(ok);
        log(ok ? 'SCANNING' : 'SCAN_FAILED');
    };

    const doStop = () => {
        ble.current?.stopScan();
        setScanning(false);
        log('STOPPED');
    };

    const doConnect = async (peer) => {
        if (connecting) return;
        setConnecting(peer.deviceId);
        log(`CONNECTING: ${peer.name}`);
        const result = await ble.current.connectTo(peer.deviceId);
        if (!result) {
            log('CONNECT_FAILED');
            setConnecting(null);
        }
        // If success, the 'connect' subscription handles navigation
    };

    const renderPeer = ({ item }) => {
        const active = connecting === item.deviceId;
        const bars = item.rssi > -60 ? '▓▓▓' : item.rssi > -80 ? '▓▓░' : '▓░░';
        return (
            <TouchableOpacity
                style={[st.card, active && st.cardActive]}
                onPress={() => doConnect(item)}
                disabled={!!connecting}
                activeOpacity={0.7}
            >
                <View style={st.peerAvatar}>
                    <Text style={st.peerAvatarTxt}>{(item.name || '?')[0].toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={st.peerName} numberOfLines={1}>{item.name}</Text>
                    <Text style={st.peerMeta}>{bars} {item.rssi}dBm · BLE</Text>
                </View>
                {active
                    ? <ActivityIndicator color="#4ade80" size="small" />
                    : <View style={st.chevron}><Text style={{ color: '#4ade80', fontSize: 16 }}>→</Text></View>
                }
            </TouchableOpacity>
        );
    };

    return (
        <View style={st.container}>
            <StatusBar barStyle="light-content" backgroundColor="#0a0f0a" />
            <StatusBanner />

            {/* Header */}
            <View style={st.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={st.back}>
                    <Text style={{ color: '#4ade80', fontSize: 18 }}>←</Text>
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                    <Text style={st.title}>RADAR</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                        <Animated.View style={[st.scanDot, {
                            transform: [{ scale: scanning ? pulse : 1 }],
                            backgroundColor: scanning ? '#4ade80' : '#6b7280',
                        }]} />
                        <Text style={[st.statusTxt, { color: scanning ? '#4ade80' : '#6b7280' }]}>
                            {scanning ? 'SCANNING' : 'IDLE'}
                        </Text>
                    </View>
                </View>
            </View>

            {/* Peers */}
            <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 16 }}>
                <Text style={st.secLabel}>NEARBY DEVICES ({peers.length})</Text>
                <FlatList
                    data={peers}
                    keyExtractor={i => i.deviceId}
                    renderItem={renderPeer}
                    ListEmptyComponent={
                        <View style={st.empty}>
                            <Text style={{ fontSize: 36, marginBottom: 10 }}>📡</Text>
                            <Text style={st.emptyTxt}>
                                {scanning ? 'Searching for MeshChat devices...' : 'Tap SCAN to find nearby devices'}
                            </Text>
                        </View>
                    }
                />
            </View>

            {/* Console */}
            <View style={st.console}>
                <Text style={st.consoleLbl}>// CONSOLE</Text>
                <FlatList
                    data={logs}
                    keyExtractor={(_, i) => String(i)}
                    renderItem={({ item, index }) => (
                        <Text style={[st.logLine, index === 0 && { color: '#22c55e' }]} numberOfLines={1}>{item}</Text>
                    )}
                    style={{ flex: 1 }}
                />
            </View>

            {/* Controls */}
            <View style={st.controls}>
                <TouchableOpacity
                    style={[st.btn, scanning && st.btnActive]}
                    onPress={scanning ? doStop : doScan}
                    activeOpacity={0.7}
                >
                    <Text style={st.btnTxt}>{scanning ? '⏸ STOP' : '▶ SCAN'}</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
};

const st = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#0a0f0a' },
    header: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 48, borderBottomWidth: 1, borderBottomColor: '#1f2937', backgroundColor: '#0d1117' },
    back: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#111827', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
    title: { fontFamily: 'monospace', color: '#4ade80', fontSize: 18, fontWeight: 'bold', letterSpacing: 4 },
    scanDot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
    statusTxt: { fontFamily: 'monospace', fontSize: 11 },
    secLabel: { fontFamily: 'monospace', fontSize: 11, color: '#6b7280', letterSpacing: 2, marginBottom: 12 },
    card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#111827', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#1f2937' },
    cardActive: { borderColor: '#4ade80' },
    peerAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#166534', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
    peerAvatarTxt: { fontFamily: 'monospace', color: '#4ade80', fontSize: 16, fontWeight: 'bold' },
    peerName: { fontFamily: 'monospace', color: '#e5e7eb', fontSize: 14, fontWeight: '600' },
    peerMeta: { fontFamily: 'monospace', color: '#4b5563', fontSize: 11, marginTop: 3 },
    chevron: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#166534', justifyContent: 'center', alignItems: 'center' },
    empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40 },
    emptyTxt: { fontFamily: 'monospace', color: '#4b5563', fontSize: 12, textAlign: 'center' },
    console: { height: 140, borderTopWidth: 1, borderTopColor: '#1f2937', backgroundColor: '#0d1117', paddingHorizontal: 16, paddingTop: 8 },
    consoleLbl: { fontFamily: 'monospace', fontSize: 10, color: '#374151', marginBottom: 4 },
    logLine: { fontFamily: 'monospace', fontSize: 10, color: '#4b5563', lineHeight: 16 },
    controls: { padding: 16, paddingBottom: 32, backgroundColor: '#0d1117', borderTopWidth: 1, borderTopColor: '#1f2937', justifyContent: 'center' },
    btn: { paddingVertical: 14, backgroundColor: '#111827', borderRadius: 12, borderWidth: 1, borderColor: '#1f2937', alignItems: 'center' },
    btnActive: { borderColor: '#4ade80', backgroundColor: '#0d2818' },
    btnTxt: { fontFamily: 'monospace', color: '#4ade80', fontSize: 13, fontWeight: 'bold', letterSpacing: 1 },
});

export default RadarScreen;
