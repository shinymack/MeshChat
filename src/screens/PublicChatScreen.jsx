/**
 * PublicChatScreen — Broadcast channel for all nearby mesh peers
 *
 * Messages are sent to ALL connected peers using protocol type 'public'.
 * Shows nearby discovered peer count in the header.
 * Messages persisted via StorageService.savePublicMessage().
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
    View, Text, TextInput, TouchableOpacity, StyleSheet,
    FlatList, KeyboardAvoidingView, Platform, SafeAreaView,
} from 'react-native';
import BLEService from '../services/BLEService';
import MessageProtocol from '../services/MessageProtocol';
import StorageService from '../services/StorageService';
import StatusBanner from '../components/StatusBanner';

const PublicChatScreen = ({ navigation }) => {
    const [text, setText] = useState('');
    const [msgs, setMsgs] = useState([]);
    const [myName, setMyName] = useState('Me');
    const [peerCount, setPeerCount] = useState(0);
    const listRef = useRef(null);

    useEffect(() => {
        const ble = BLEService.get();

        (async () => {
            setMyName(await StorageService.getUsername() || 'Me');
            const saved = await StorageService.getPublicMessages();
            if (saved.length) setMsgs(saved);
            setPeerCount(ble.getDiscovered().length);
        })();

        // Incoming public messages
        const u1 = ble.on('message', ({ msg, peerMac }) => {
            if (peerMac === 'public' || msg.type === 'public') {
                const m = {
                    id: msg.id,
                    text: msg.payload || msg.text,
                    sender: msg.from || msg.sender,
                    isMe: false,
                    timestamp: msg.ts || Date.now(),
                };
                setMsgs(prev => prev.some(x => x.id === m.id) ? prev : [...prev, m]);
            }
        });

        // Track nearby peer count (discovered, not just connected)
        const u2 = ble.on('discovery', () => {
            setPeerCount(ble.getDiscovered().length);
        });

        const u3 = ble.on('connect', () => {
            setPeerCount(ble.getDiscovered().length);
        });

        const u4 = ble.on('disconnect', () => {
            setPeerCount(ble.getDiscovered().length);
        });

        const u5 = ble.on('btState', (s) => {
            if (s === 'PoweredOff') setPeerCount(0);
        });

        // Reload on focus
        const unsub = navigation.addListener('focus', async () => {
            const saved = await StorageService.getPublicMessages();
            if (saved.length) setMsgs(saved);
            setPeerCount(ble.getDiscovered().length);
        });

        return () => { u1(); u2(); u3(); u4(); u5(); unsub(); };
    }, [navigation]);

    const handleSend = useCallback(async () => {
        if (!text.trim()) return;
        const ble = BLEService.get();
        const t = text.trim();

        const m = {
            id: MessageProtocol.createId(),
            text: t,
            sender: myName,
            isMe: true,
            timestamp: Date.now(),
        };

        // Add to UI immediately
        setMsgs(prev => [...prev, m]);
        setText('');

        // Persist locally
        await StorageService.savePublicMessage(m);

        // Broadcast to all connected peers
        await ble.sendPublic(t);
    }, [text, myName]);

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
                    <Text style={{ color: '#60a5fa', fontSize: 18 }}>←</Text>
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                    <Text style={st.headerName} numberOfLines={1}>Public Channel</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2, gap: 6 }}>
                        <View style={[st.dot, { backgroundColor: peerCount > 0 ? '#60a5fa' : '#4b5563' }]} />
                        <Text style={[st.statusTxt, { color: peerCount > 0 ? '#60a5fa' : '#6b7280' }]}>
                            {peerCount > 0 ? `${peerCount} nearby peer${peerCount > 1 ? 's' : ''}` : 'No peers nearby'}
                        </Text>
                    </View>
                </View>
            </View>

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
                            <Text style={{ fontSize: 40, marginBottom: 12 }}>📡</Text>
                            <Text style={st.emptyTitle}>Public Channel</Text>
                            <Text style={st.emptySub}>Broadcast messages to all nearby mesh peers</Text>
                        </View>
                    }
                />

                <View style={st.inputRow}>
                    <TextInput
                        style={st.input}
                        value={text}
                        onChangeText={setText}
                        placeholder="Broadcast to all peers..."
                        placeholderTextColor="#374151"
                        multiline
                    />
                    <TouchableOpacity
                        style={[st.sendBtn, !text.trim() && { backgroundColor: '#1f2937' }]}
                        onPress={handleSend}
                        disabled={!text.trim()}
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
    list: { flexGrow: 1, padding: 16, justifyContent: 'flex-end' },
    msgRow: { flexDirection: 'row', marginBottom: 10 },
    msgMe: { justifyContent: 'flex-end' },
    msgThem: { justifyContent: 'flex-start' },
    bubble: { maxWidth: '80%', padding: 12, borderRadius: 16 },
    bubbleMe: { backgroundColor: '#1e40af', borderBottomRightRadius: 4 },
    bubbleThem: { backgroundColor: '#1f2937', borderBottomLeftRadius: 4 },
    sender: { fontFamily: 'monospace', fontSize: 10, color: '#60a5fa', marginBottom: 4, fontWeight: 'bold' },
    msgTxt: { fontFamily: 'monospace', fontSize: 14, lineHeight: 20 },
    ts: { fontFamily: 'monospace', fontSize: 9, color: '#6b7280', marginTop: 4, textAlign: 'right' },
    inputRow: { flexDirection: 'row', padding: 12, paddingHorizontal: 16, backgroundColor: '#0d1117', borderTopWidth: 1, borderTopColor: '#1f2937', alignItems: 'flex-end', gap: 10 },
    input: { flex: 1, backgroundColor: '#111827', borderWidth: 1, borderColor: '#1f2937', borderRadius: 20, color: '#e5e7eb', fontFamily: 'monospace', paddingHorizontal: 16, paddingVertical: 10, maxHeight: 100, fontSize: 14 },
    sendBtn: { backgroundColor: '#3b82f6', width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
    sendTxt: { color: '#ffffff', fontSize: 18, fontWeight: 'bold' },
    empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60 },
    emptyTitle: { fontFamily: 'monospace', color: '#60a5fa', fontSize: 15, fontWeight: 'bold', marginBottom: 6 },
    emptySub: { fontFamily: 'monospace', color: '#4b5563', fontSize: 12 },
});

export default PublicChatScreen;
