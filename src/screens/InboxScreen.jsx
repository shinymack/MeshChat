/**
 * InboxScreen — Conversation list + BLE init on mount
 */
import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
    View, Text, TouchableOpacity, StyleSheet, StatusBar,
    FlatList, Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import StorageService from '../services/StorageService';
import BLEService from '../services/BLEService';
import StatusBanner from '../components/StatusBanner';

const InboxScreen = ({ navigation }) => {
    const [convos, setConvos] = useState([]);
    const [username, setUsername] = useState('');
    const [peerCount, setPeerCount] = useState(0);
    const didInit = useRef(false);

    // Init BLE once (silent, BitChat-style)
    useEffect(() => {
        if (didInit.current) return;
        didInit.current = true;
        BLEService.get().init();
    }, []);

    // Track connected peer count
    useEffect(() => {
        const ble = BLEService.get();
        const update = () => setPeerCount(ble.connectedCount());
        const u1 = ble.on('connect', update);
        const u2 = ble.on('disconnect', update);
        const u3 = ble.on('btState', (s) => { if (s === 'PoweredOff') setPeerCount(0); });
        return () => { u1(); u2(); u3(); };
    }, []);

    // Reload on focus
    useFocusEffect(useCallback(() => {
        (async () => {
            setConvos(await StorageService.getConversations());
            setUsername(await StorageService.getUsername() || 'MeshUser');
            setPeerCount(BLEService.get().connectedCount());
        })();
    }, []));

    const del = (mac, name) => Alert.alert(
        'Delete Conversation', `Remove all messages with ${name}?`,
        [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: async () => {
                await StorageService.deleteConversation(mac);
                setConvos(await StorageService.getConversations());
            }},
        ],
    );

    const fmtTime = (ts) => {
        const d = new Date(ts), now = new Date();
        const m = Math.floor((now - d) / 60000);
        if (m < 1) return 'now';
        if (m < 60) return `${m}m`;
        const h = Math.floor(m / 60);
        if (h < 24) return `${h}h`;
        const dy = Math.floor(h / 24);
        if (dy < 7) return `${dy}d`;
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    };

    const renderItem = ({ item }) => (
        <TouchableOpacity
            style={st.item}
            onPress={() => navigation.navigate('Chat', { peerMac: item.peerMac, peerName: item.peerName })}
            onLongPress={() => del(item.peerMac, item.peerName)}
            activeOpacity={0.7}
        >
            <View style={st.avatar}>
                <Text style={st.avatarTxt}>{item.peerName[0].toUpperCase()}</Text>
            </View>
            <View style={st.info}>
                <View style={st.row}>
                    <Text style={st.name} numberOfLines={1}>{item.peerName}</Text>
                    <Text style={st.time}>{fmtTime(item.lastTimestamp)}</Text>
                </View>
                <Text style={st.preview} numberOfLines={1}>{item.lastMessage}</Text>
            </View>
            <View style={st.badge}><Text style={st.badgeTxt}>{item.messageCount}</Text></View>
        </TouchableOpacity>
    );

    return (
        <View style={st.container}>
            <StatusBar barStyle="light-content" backgroundColor="#0a0f0a" />
            <StatusBanner />

            <View style={st.header}>
                <View>
                    <Text style={st.greet}>Welcome back,</Text>
                    <Text style={st.user}>{username}</Text>
                </View>
                <TouchableOpacity style={st.settingsBtn} onPress={() => navigation.navigate('Settings')}>
                    <Text style={{ fontSize: 18 }}>⚙</Text>
                </TouchableOpacity>
            </View>

            <View style={st.peerRow}>
                <View style={[st.dot, { backgroundColor: peerCount > 0 ? '#4ade80' : '#4b5563' }]} />
                <Text style={[st.peerTxt, { color: peerCount > 0 ? '#4ade80' : '#4b5563' }]}>
                    {peerCount > 0 ? `${peerCount} peer${peerCount > 1 ? 's' : ''} connected` : 'No peers connected'}
                </Text>
            </View>

            <View style={st.secRow}>
                <View style={st.secDot} />
                <Text style={st.secLabel}>CONVERSATIONS ({convos.length})</Text>
            </View>

            {/* Public Channel — Coming Soon */}
            <TouchableOpacity
                style={[st.item, st.pubItem]}
                onPress={() => Alert.alert('Coming Soon', 'Public Channel is under construction. Stay tuned! 📡')}
                activeOpacity={0.7}
            >
                <View style={[st.avatar, { backgroundColor: '#1f2937' }]}>
                    <Text style={{ fontSize: 20 }}>📢</Text>
                </View>
                <View style={st.info}>
                    <View style={st.row}>
                        <Text style={[st.name, { color: '#6b7280' }]}>Public Channel</Text>
                        <View style={st.soonBadge}><Text style={st.soonTxt}>SOON</Text></View>
                    </View>
                    <Text style={[st.preview, { fontStyle: 'italic' }]}>Broadcast to all nearby mesh peers</Text>
                </View>
            </TouchableOpacity>

            {convos.length === 0 ? (
                <View style={st.empty}>
                    <Text style={{ fontSize: 48, marginBottom: 16 }}>📡</Text>
                    <Text style={st.emptyTitle}>No conversations yet</Text>
                    <Text style={st.emptySub}>Tap + to find nearby devices</Text>
                </View>
            ) : (
                <FlatList data={convos} keyExtractor={i => i.peerMac} renderItem={renderItem}
                    contentContainerStyle={{ paddingHorizontal: 16 }} />
            )}

            <TouchableOpacity style={st.fab} onPress={() => navigation.navigate('Radar')} activeOpacity={0.7}>
                <Text style={st.fabTxt}>+</Text>
            </TouchableOpacity>
        </View>
    );
};

const st = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#0a0f0a' },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingTop: 56, paddingBottom: 12 },
    greet: { fontFamily: 'monospace', fontSize: 13, color: '#6b7280' },
    user: { fontFamily: 'monospace', fontSize: 24, fontWeight: 'bold', color: '#4ade80', marginTop: 2 },
    settingsBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#111827', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#1f2937' },
    peerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, paddingBottom: 16, gap: 6 },
    dot: { width: 6, height: 6, borderRadius: 3 },
    peerTxt: { fontFamily: 'monospace', fontSize: 11 },
    secRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, marginBottom: 8, gap: 8 },
    secDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#4ade80' },
    secLabel: { fontFamily: 'monospace', fontSize: 11, color: '#4b5563', letterSpacing: 2 },
    item: { flexDirection: 'row', alignItems: 'center', padding: 14, marginBottom: 4, marginHorizontal: 16, borderRadius: 10, backgroundColor: '#111827', borderWidth: 1, borderColor: '#1f2937' },
    pubItem: { borderStyle: 'dashed', opacity: 0.6, marginBottom: 12 },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#166534', justifyContent: 'center', alignItems: 'center', marginRight: 14 },
    avatarTxt: { fontFamily: 'monospace', fontSize: 18, fontWeight: 'bold', color: '#4ade80' },
    info: { flex: 1 },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
    name: { fontFamily: 'monospace', fontSize: 15, fontWeight: 'bold', color: '#e5e7eb', flex: 1 },
    time: { fontFamily: 'monospace', fontSize: 11, color: '#4b5563', marginLeft: 8 },
    preview: { fontFamily: 'monospace', fontSize: 12, color: '#6b7280' },
    badge: { backgroundColor: '#166534', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, minWidth: 28, alignItems: 'center', marginLeft: 10 },
    badgeTxt: { fontFamily: 'monospace', fontSize: 10, fontWeight: 'bold', color: '#4ade80' },
    soonBadge: { backgroundColor: '#1f2937', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
    soonTxt: { fontFamily: 'monospace', fontSize: 8, fontWeight: 'bold', color: '#6b7280', letterSpacing: 1 },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40 },
    emptyTitle: { fontFamily: 'monospace', fontSize: 16, fontWeight: 'bold', color: '#9ca3af', marginBottom: 8 },
    emptySub: { fontFamily: 'monospace', fontSize: 12, color: '#4b5563', textAlign: 'center' },
    fab: { position: 'absolute', bottom: 28, right: 28, width: 60, height: 60, borderRadius: 30, backgroundColor: '#22c55e', justifyContent: 'center', alignItems: 'center', elevation: 8 },
    fabTxt: { fontSize: 28, fontWeight: 'bold', color: '#0a0f0a', marginTop: -2 },
});

export default InboxScreen;
