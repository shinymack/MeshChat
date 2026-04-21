w/**
 * ChatScreen — 1v1 BLE messaging
 *
 * Loads history on mount. Subscribes to incoming messages.
 * Sends via BLEService.send(). Reconnect button on disconnect.
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
    View, Text, TextInput, TouchableOpacity, StyleSheet,
    FlatList, KeyboardAvoidingView, Platform, SafeAreaView,
    ActivityIndicator,
} from 'react-native';
import BLEService from '../services/BLEService';
import MessageProtocol from '../services/MessageProtocol';
import StorageService from '../services/StorageService';
import StatusBanner from '../components/StatusBanner';

const ChatScreen = ({ route, navigation }) => {
    const peerMac = route.params?.peerMac || 'unknown';
    const initName = route.params?.peerName || 'Peer';

    const [text, setText] = useState('');
    const [msgs, setMsgs] = useState([]);
    const [peerName, setPeerName] = useState(initName);
    const [alive, setAlive] = useState(true);
    const [reconnecting, setReconnecting] = useState(false);
    const [myName, setMyName] = useState('Me');
    const listRef = useRef(null);

    useEffect(() => {
        const ble = BLEService.get();

        (async () => {
            setMyName(await StorageService.getUsername() || 'Me');
            const saved = await StorageService.getMessages(peerMac);
            if (saved.length) setMsgs(saved);
            const pd = await StorageService.getPeer(peerMac);
            if (pd?.name) setPeerName(pd.name);
            setAlive(ble.isAlive(peerMac));
        })();

        // Incoming messages
        const u1 = ble.on('message', ({ msg, peerMac: from }) => {
            if (from === peerMac || msg.from === peerName) {
                const m = { id: msg.id, text: msg.payload || msg.text, sender: msg.from || msg.sender, isMe: false, timestamp: msg.ts || Date.now() };
                setMsgs(prev => prev.some(x => x.id === m.id) ? prev : [...prev, m]);
            }
        });

        const u2 = ble.on('disconnect', (id) => { if (id === peerMac) setAlive(false); });
        const u3 = ble.on('connect', ({ deviceId }) => {
            if (deviceId === peerMac) { setAlive(true); setReconnecting(false); }
        });
        const u4 = ble.on('btState', (s) => { if (s === 'PoweredOff') setAlive(false); });

        // Reload on focus
        const unsub = navigation.addListener('focus', async () => {
            const saved = await StorageService.getMessages(peerMac);
            if (saved.length) setMsgs(saved);
            setAlive(ble.isAlive(peerMac));
        });

        return () => { u1(); u2(); u3(); u4(); unsub(); };
    }, [peerMac, peerName, navigation]);

    const handleSend = useCallback(async () => {
        if (!text.trim() || !alive) return;
        const ble = BLEService.get();
        const t = text.trim();
        const m = {
            id: MessageProtocol.createId(),
            text: t, sender: myName, isMe: true, timestamp: Date.now(),
        };
        setMsgs(prev => [...prev, m]);
        setText('');
        await StorageService.saveMessage(peerMac, m);
        const ok = await ble.send(peerMac, t);
        if (!ok) setAlive(false);
    }, [text, alive, myName, peerMac]);

    const handleReconnect = useCallback(async () => {
        if (reconnecting) return;
        setReconnecting(true);
        const r = await BLEService.get().reconnect(peerMac);
        if (r) setAlive(true);
        setReconnecting(false);
    }, [peerMac, reconnecting]);

    const fmtTime = (ts) => new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    const renderMsg = ({ item }) => (
        <View style={[st.msgRow, item.isMe ? st.msgMe : st.msgThem]}>
            <View style={[st.bubble, item.isMe ? st.bubbleMe : st.bubbleThem]}>
                {!item.isMe && <Text style={st.sender}>{item.sender}</Text>}
                <Text style={[st.msgTxt, { color: item.isMe ? '#d1fae5' : '#e5e7eb' }]}>{item.text}</Text>
                <Text style={st.ts}>{fmtTime(item.timestamp)}</Text>
            </View>
        </View>
    );

    return (
        <SafeAreaView style={st.container}>
            <StatusBanner />

            <View style={st.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={st.back}>
                    <Text style={{ color: '#4ade80', fontSize: 18 }}>←</Text>
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                    <Text style={st.headerName} numberOfLines={1}>{peerName}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2, gap: 6 }}>
                        <View style={[st.dot, { backgroundColor: alive ? '#4ade80' : '#ef4444' }]} />
                        <Text style={[st.statusTxt, { color: alive ? '#4ade80' : '#ef4444' }]}>
                            {alive ? 'Connected via BLE' : 'Disconnected'}
                        </Text>
                    </View>
                </View>
            </View>

            {!alive && (
                <View style={st.dcBanner}>
                    <Text style={st.dcTxt}>⚠ Connection lost</Text>
                    <TouchableOpacity style={st.reconBtn} onPress={handleReconnect} disabled={reconnecting}>
                        {reconnecting
                            ? <ActivityIndicator color="#fbbf24" size="small" />
                            : <Text style={st.reconTxt}>↻ Reconnect</Text>
                        }
                    </TouchableOpacity>
                </View>
            )}

            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <FlatList
                    ref={listRef}
                    data={msgs}
                    keyExtractor={i => i.id}
                    renderItem={renderMsg}
                    contentContainerStyle={st.list}
                    onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
                    ListEmptyComponent={
                        <View style={st.empty}>
                            <Text style={{ fontSize: 40, marginBottom: 12 }}>🔗</Text>
                            <Text style={st.emptyTitle}>Connection Established</Text>
                            <Text style={st.emptySub}>Send a P2P message via Bluetooth</Text>
                        </View>
                    }
                />

                <View style={st.inputRow}>
                    <TextInput
                        style={[st.input, !alive && { opacity: 0.5 }]}
                        value={text}
                        onChangeText={setText}
                        placeholder={alive ? 'Type a message...' : 'Reconnect to send'}
                        placeholderTextColor="#374151"
                        multiline
                        editable={alive}
                    />
                    <TouchableOpacity
                        style={[st.sendBtn, (!text.trim() || !alive) && { backgroundColor: '#1f2937' }]}
                        onPress={handleSend}
                        disabled={!text.trim() || !alive}
                    >
                        <Text style={st.sendTxt}>↑</Text>
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
};

const st = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#0a0f0a' },
    header: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 48, borderBottomWidth: 1, borderBottomColor: '#1f2937', backgroundColor: '#0d1117' },
    back: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#111827', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
    headerName: { fontFamily: 'monospace', color: '#e5e7eb', fontSize: 16, fontWeight: 'bold' },
    dot: { width: 6, height: 6, borderRadius: 3 },
    statusTxt: { fontFamily: 'monospace', fontSize: 11 },
    dcBanner: { backgroundColor: '#78350f', paddingVertical: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    dcTxt: { fontFamily: 'monospace', color: '#fbbf24', fontSize: 11, flex: 1 },
    reconBtn: { backgroundColor: '#92400e', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6, marginLeft: 8, borderWidth: 1, borderColor: '#fbbf24', minWidth: 90, alignItems: 'center' },
    reconTxt: { fontFamily: 'monospace', color: '#fbbf24', fontSize: 11, fontWeight: 'bold' },
    list: { flexGrow: 1, padding: 16, justifyContent: 'flex-end' },
    msgRow: { flexDirection: 'row', marginBottom: 10 },
    msgMe: { justifyContent: 'flex-end' },
    msgThem: { justifyContent: 'flex-start' },
    bubble: { maxWidth: '80%', padding: 12, borderRadius: 16 },
    bubbleMe: { backgroundColor: '#166534', borderBottomRightRadius: 4 },
    bubbleThem: { backgroundColor: '#1f2937', borderBottomLeftRadius: 4 },
    sender: { fontFamily: 'monospace', fontSize: 10, color: '#4ade80', marginBottom: 4, fontWeight: 'bold' },
    msgTxt: { fontFamily: 'monospace', fontSize: 14, lineHeight: 20 },
    ts: { fontFamily: 'monospace', fontSize: 9, color: '#6b7280', marginTop: 4, textAlign: 'right' },
    inputRow: { flexDirection: 'row', padding: 12, paddingHorizontal: 16, backgroundColor: '#0d1117', borderTopWidth: 1, borderTopColor: '#1f2937', alignItems: 'flex-end', gap: 10 },
    input: { flex: 1, backgroundColor: '#111827', borderWidth: 1, borderColor: '#1f2937', borderRadius: 20, color: '#e5e7eb', fontFamily: 'monospace', paddingHorizontal: 16, paddingVertical: 10, maxHeight: 100, fontSize: 14 },
    sendBtn: { backgroundColor: '#22c55e', width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
    sendTxt: { color: '#0a0f0a', fontSize: 18, fontWeight: 'bold' },
    empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60 },
    emptyTitle: { fontFamily: 'monospace', color: '#4ade80', fontSize: 15, fontWeight: 'bold', marginBottom: 6 },
    emptySub: { fontFamily: 'monospace', color: '#4b5563', fontSize: 12 },
});

export default ChatScreen;
