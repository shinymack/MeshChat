/**
 * InboxScreen — Conversation list + nearby peers + BLE auto-mesh
 */
import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
    View, Text, TouchableOpacity, StyleSheet, StatusBar,
    FlatList, Alert, SectionList,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import StorageService from '../services/StorageService';
import BLEService from '../services/BLEService';
import StatusBanner from '../components/StatusBanner';

const InboxScreen = ({ navigation }) => {
    const [convos, setConvos] = useState([]);
    const [nearbyPeers, setNearbyPeers] = useState([]);
    const [username, setUsername] = useState('');
    const [peerCount, setPeerCount] = useState(0);
    const didInit = useRef(false);

    // Init BLE + auto-mesh once
    useEffect(() => {
        if (didInit.current) return;
        didInit.current = true;
        const ble = BLEService.get();
        ble.init().then(() => {
            ble.startAutoMesh();
        });
    }, []);

    // Track peer changes in real time
    useEffect(() => {
        const ble = BLEService.get();
        const update = () => {
            setPeerCount(ble.connectedCount());
            updateNearby();
        };
        const u1 = ble.on('connect', update);
        const u2 = ble.on('disconnect', update);
        const u3 = ble.on('discovery', () => {
            setPeerCount(ble.connectedCount());
        });
        const u4 = ble.on('btState', (s) => {
            if (s === 'PoweredOff') {
                setPeerCount(0);
                setNearbyPeers([]);
            }
        });
        return () => { u1(); u2(); u3(); u4(); };
    }, []);

    // Get connected peers that don't have a conversation yet
    const updateNearby = useCallback(async () => {
        const ble = BLEService.get();
        const conversations = await StorageService.getConversations();
        const convoMacs = new Set(conversations.map(c => c.peerMac));
        const convoNames = new Set(conversations.map(c => c.peerName?.toLowerCase()));

        const nearby = [];
        const seenNames = new Set();
        for (const [deviceId, peer] of ble.connected) {
            const peerName = peer.name || 'MeshChat Peer';
            const nameLower = peerName.toLowerCase();
            // Skip if already in conversations (by mac OR name) or already listed
            if (peer.alive && !convoMacs.has(deviceId) && !convoNames.has(nameLower) && !seenNames.has(nameLower)) {
                seenNames.add(nameLower);
                nearby.push({
                    deviceId,
                    name: peerName,
                });
            }
        }
        setNearbyPeers(nearby);
        setConvos(conversations);
    }, []);

    // Reload on focus
    useFocusEffect(useCallback(() => {
        (async () => {
            setUsername(await StorageService.getUsername() || 'MeshUser');
            setPeerCount(BLEService.get().connectedCount());
            await updateNearby();
        })();
    }, [updateNearby]));

    const del = (mac, name) => Alert.alert(
        'Delete Conversation', `Remove all messages with ${name}?`,
        [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: async () => {
                await StorageService.deleteConversation(mac);
                await updateNearby();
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

    const renderConvo = ({ item }) => (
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

    const renderNearby = ({ item }) => (
        <TouchableOpacity
            style={st.item}
            onPress={() => navigation.navigate('Chat', { peerMac: item.deviceId, peerName: item.name })}
            activeOpacity={0.7}
        >
            <View style={[st.avatar, { backgroundColor: '#1e3a5f' }]}>
                <Text style={st.avatarTxt}>{item.name[0].toUpperCase()}</Text>
            </View>
            <View style={st.info}>
                <View style={st.row}>
                    <Text style={st.name} numberOfLines={1}>{item.name}</Text>
                </View>
                <Text style={[st.preview, { color: '#4ade80' }]}>Online — tap to chat</Text>
            </View>
            <View style={[st.dot, { backgroundColor: '#4ade80' }]} />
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
                <View style={[st.statusDot, { backgroundColor: peerCount > 0 ? '#4ade80' : '#4b5563' }]} />
                <Text style={[st.peerTxt, { color: peerCount > 0 ? '#4ade80' : '#4b5563' }]}>
                    {peerCount > 0 ? `${peerCount} peer${peerCount > 1 ? 's' : ''} connected` : 'Scanning for nearby peers...'}
                </Text>
            </View>

            {/* Public Channel */}
            <TouchableOpacity
                style={[st.item, st.pubItem]}
                onPress={() => navigation.navigate('PublicChat')}
                activeOpacity={0.7}
            >
                <View style={[st.avatar, { backgroundColor: '#1e3a5f' }]}>
                    <Text style={{ fontSize: 20 }}>📡</Text>
                </View>
                <View style={st.info}>
                    <View style={st.row}>
                        <Text style={[st.name, { color: '#60a5fa' }]}>Public Channel</Text>
                    </View>
                    <Text style={st.preview}>Broadcast to all nearby mesh peers</Text>
                </View>
            </TouchableOpacity>

            {/* Nearby (auto-connected, no chat history yet) */}
            {nearbyPeers.length > 0 && (
                <>
                    <View style={st.secRow}>
                        <View style={[st.secDot, { backgroundColor: '#60a5fa' }]} />
                        <Text style={st.secLabel}>NEARBY ({nearbyPeers.length})</Text>
                    </View>
                    <FlatList
                        data={nearbyPeers}
                        keyExtractor={i => i.deviceId}
                        renderItem={renderNearby}
                        scrollEnabled={false}
                    />
                </>
            )}

            {/* Conversations */}
            <View style={[st.secRow, nearbyPeers.length > 0 && { marginTop: 8 }]}>
                <View style={st.secDot} />
                <Text style={st.secLabel}>CONVERSATIONS ({convos.length})</Text>
            </View>

            {convos.length === 0 ? (
                <View style={st.empty}>
                    <Text style={{ fontSize: 48, marginBottom: 16 }}>📡</Text>
                    <Text style={st.emptyTitle}>No conversations yet</Text>
                    <Text style={st.emptySub}>Nearby peers will appear above automatically</Text>
                </View>
            ) : (
                <FlatList data={convos} keyExtractor={i => i.peerMac} renderItem={renderConvo}
                    contentContainerStyle={{ paddingBottom: 8 }} />
            )}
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
    statusDot: { width: 6, height: 6, borderRadius: 3 },
    peerTxt: { fontFamily: 'monospace', fontSize: 11 },
    secRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, marginBottom: 6, marginTop: 2, gap: 8 },
    secDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#4ade80' },
    secLabel: { fontFamily: 'monospace', fontSize: 11, color: '#4b5563', letterSpacing: 2 },
    item: { flexDirection: 'row', alignItems: 'center', padding: 14, marginBottom: 4, marginHorizontal: 16, borderRadius: 10, backgroundColor: '#111827', borderWidth: 1, borderColor: '#1f2937' },
    pubItem: { marginBottom: 8 },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#166534', justifyContent: 'center', alignItems: 'center', marginRight: 14 },
    avatarTxt: { fontFamily: 'monospace', fontSize: 18, fontWeight: 'bold', color: '#4ade80' },
    info: { flex: 1 },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
    name: { fontFamily: 'monospace', fontSize: 15, fontWeight: 'bold', color: '#e5e7eb', flex: 1 },
    time: { fontFamily: 'monospace', fontSize: 11, color: '#4b5563', marginLeft: 8 },
    preview: { fontFamily: 'monospace', fontSize: 12, color: '#6b7280' },
    badge: { backgroundColor: '#166534', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, minWidth: 28, alignItems: 'center', marginLeft: 10 },
    badgeTxt: { fontFamily: 'monospace', fontSize: 10, fontWeight: 'bold', color: '#4ade80' },
    dot: { width: 10, height: 10, borderRadius: 5, marginLeft: 10 },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40 },
    emptyTitle: { fontFamily: 'monospace', fontSize: 16, fontWeight: 'bold', color: '#9ca3af', marginBottom: 8 },
    emptySub: { fontFamily: 'monospace', fontSize: 12, color: '#4b5563', textAlign: 'center' },
});

export default InboxScreen;
