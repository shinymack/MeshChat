/**
 * SettingsScreen - Edit display name, permissions, clear history, app info
 */
import React, { useState, useEffect, useCallback } from 'react';
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StyleSheet,
    StatusBar,
    Alert,
    ScrollView,
    Platform,
    PermissionsAndroid,
    Linking,
} from 'react-native';
import StorageService from '../services/StorageService';
import StatusBanner from '../components/StatusBanner';

const PERM_LABELS = {
    'android.permission.ACCESS_FINE_LOCATION': 'Location (Fine)',
    'android.permission.ACCESS_COARSE_LOCATION': 'Location (Coarse)',
    'android.permission.BLUETOOTH_SCAN': 'Bluetooth Scan',
    'android.permission.BLUETOOTH_CONNECT': 'Bluetooth Connect',
    'android.permission.BLUETOOTH_ADVERTISE': 'Bluetooth Advertise',
    'android.permission.POST_NOTIFICATIONS': 'Notifications',
};

const SettingsScreen = ({ navigation }) => {
    const [name, setName] = useState('');
    const [originalName, setOriginalName] = useState('');
    const [saving, setSaving] = useState(false);
    const [permissions, setPermissions] = useState([]);
    const [checkingPerms, setCheckingPerms] = useState(false);

    useEffect(() => {
        const loadName = async () => {
            const username = await StorageService.getUsername();
            if (username) {
                setName(username);
                setOriginalName(username);
            }
        };
        loadName();
        checkPermissions();
    }, []);

    const checkPermissions = useCallback(async () => {
        if (Platform.OS !== 'android') return;
        setCheckingPerms(true);

        const permsToCheck = [
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
            PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
        ];

        if (Platform.Version >= 31) {
            permsToCheck.push(
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
            );
        }

        if (Platform.Version >= 33) {
            permsToCheck.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        }

        const results = [];
        for (const perm of permsToCheck) {
            try {
                const granted = await PermissionsAndroid.check(perm);
                results.push({
                    key: perm,
                    label: PERM_LABELS[perm] || perm.split('.').pop(),
                    granted,
                });
            } catch {
                results.push({
                    key: perm,
                    label: PERM_LABELS[perm] || perm.split('.').pop(),
                    granted: false,
                });
            }
        }

        setPermissions(results);
        setCheckingPerms(false);
    }, []);

    const handleRequestPermissions = async () => {
        if (Platform.OS !== 'android') return;

        const denied = permissions.filter(p => !p.granted).map(p => p.key);

        if (denied.length === 0) {
            Alert.alert('All Good', 'All permissions are already granted ✅');
            return;
        }

        try {
            const results = await PermissionsAndroid.requestMultiple(denied);
            const stillDenied = Object.entries(results).filter(
                ([, v]) => v !== PermissionsAndroid.RESULTS.GRANTED
            );

            if (stillDenied.length > 0) {
                Alert.alert(
                    'Some Permissions Denied',
                    'Some permissions were denied. You may need to grant them from Settings → Apps → MeshChat → Permissions.',
                    [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Open Settings', onPress: () => Linking.openSettings() },
                    ]
                );
            } else {
                Alert.alert('Done', 'All permissions granted ✅');
            }
        } catch (e) {
            Alert.alert('Error', 'Failed to request permissions. Please try from system settings.');
        }

        // Re-check after request
        await checkPermissions();
    };

    const hasChanged = name.trim() !== originalName && name.trim().length >= 2;

    const handleSaveName = async () => {
        if (!hasChanged || saving) return;
        setSaving(true);
        const trimmed = name.trim();
        await StorageService.setUsername(trimmed);
        setOriginalName(trimmed);
        setSaving(false);
        Alert.alert('Saved', `Display name updated to "${trimmed}"`);
    };

    const handleClearHistory = () => {
        Alert.alert(
            'Clear All Data',
            'This will delete all conversations and stored data. This cannot be undone.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Clear Everything',
                    style: 'destructive',
                    onPress: async () => {
                        await StorageService.clearAll();
                        if (originalName) {
                            await StorageService.setUsername(originalName);
                        }
                        Alert.alert('Done', 'All conversation history has been cleared.');
                    },
                },
            ]
        );
    };

    const allGranted = permissions.length > 0 && permissions.every(p => p.granted);
    const deniedCount = permissions.filter(p => !p.granted).length;

    return (
        <View style={styles.container}>
            <StatusBar barStyle="light-content" backgroundColor="#0a0f0a" />

            {/* Global Status Banner */}
            <StatusBanner />

            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity
                    onPress={() => navigation.goBack()}
                    style={styles.backBtn}
                >
                    <Text style={styles.backText}>← Back</Text>
                </TouchableOpacity>
                <Text style={styles.title}>SETTINGS</Text>
                <View style={{ width: 60 }} />
            </View>

            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
                {/* Display Name Section */}
                <View style={styles.section}>
                    <Text style={styles.sectionLabel}>DISPLAY NAME</Text>
                    <View style={styles.inputRow}>
                        <View style={styles.inputWrapper}>
                            <Text style={styles.inputPrefix}>{'>'}</Text>
                            <TextInput
                                style={styles.input}
                                value={name}
                                onChangeText={(text) => setName(text.substring(0, 20))}
                                placeholder="Your name..."
                                placeholderTextColor="#374151"
                                maxLength={20}
                            />
                        </View>
                    </View>
                    <Text style={styles.hint}>
                        This is how you appear to other devices ({name.length}/20)
                    </Text>
                    {hasChanged && (
                        <TouchableOpacity
                            style={styles.saveBtn}
                            onPress={handleSaveName}
                            disabled={saving}
                            activeOpacity={0.7}
                        >
                            <Text style={styles.saveBtnText}>
                                {saving ? '[ SAVING... ]' : '[ SAVE CHANGES ]'}
                            </Text>
                        </TouchableOpacity>
                    )}
                </View>

                {/* Permissions Section */}
                <View style={styles.section}>
                    <Text style={styles.sectionLabel}>PERMISSIONS</Text>
                    <View style={styles.permCard}>
                        {/* Status header */}
                        <View style={styles.permHeader}>
                            <View style={[
                                styles.permStatusDot,
                                { backgroundColor: allGranted ? '#4ade80' : '#ef4444' }
                            ]} />
                            <Text style={[
                                styles.permHeaderText,
                                { color: allGranted ? '#4ade80' : '#fbbf24' }
                            ]}>
                                {checkingPerms
                                    ? 'Checking...'
                                    : allGranted
                                        ? 'All permissions granted'
                                        : `${deniedCount} permission${deniedCount > 1 ? 's' : ''} missing`}
                            </Text>
                        </View>

                        {/* Permission list */}
                        {permissions.map((perm) => (
                            <View key={perm.key} style={styles.permRow}>
                                <Text style={styles.permIcon}>
                                    {perm.granted ? '✓' : '✗'}
                                </Text>
                                <Text style={[
                                    styles.permLabel,
                                    { color: perm.granted ? '#9ca3af' : '#fbbf24' }
                                ]}>
                                    {perm.label}
                                </Text>
                                <Text style={[
                                    styles.permStatus,
                                    { color: perm.granted ? '#166534' : '#7f1d1d' }
                                ]}>
                                    {perm.granted ? 'GRANTED' : 'DENIED'}
                                </Text>
                            </View>
                        ))}

                        {/* Action buttons */}
                        <View style={styles.permActions}>
                            {!allGranted && (
                                <TouchableOpacity
                                    style={styles.permBtn}
                                    onPress={handleRequestPermissions}
                                    activeOpacity={0.7}
                                >
                                    <Text style={styles.permBtnText}>Request Permissions</Text>
                                </TouchableOpacity>
                            )}
                            <TouchableOpacity
                                style={[styles.permBtn, styles.permBtnSecondary]}
                                onPress={() => Linking.openSettings()}
                                activeOpacity={0.7}
                            >
                                <Text style={styles.permBtnSecondaryText}>Open App Settings</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.permBtn, styles.permBtnSecondary]}
                                onPress={checkPermissions}
                                activeOpacity={0.7}
                            >
                                <Text style={styles.permBtnSecondaryText}>↻ Refresh Status</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>

                {/* Data Section */}
                <View style={styles.section}>
                    <Text style={styles.sectionLabel}>DATA</Text>
                    <TouchableOpacity
                        style={styles.dangerBtn}
                        onPress={handleClearHistory}
                        activeOpacity={0.7}
                    >
                        <Text style={styles.dangerBtnText}>Clear All Conversations</Text>
                        <Text style={styles.dangerHint}>
                            Removes all messages and peer data
                        </Text>
                    </TouchableOpacity>
                </View>

                {/* Advanced */}
                <View style={styles.section}>
                    <Text style={styles.sectionLabel}>ADVANCED</Text>
                    <TouchableOpacity
                        style={[styles.permBtn, styles.permBtnSecondary]}
                        onPress={() => navigation.navigate('Radar')}
                        activeOpacity={0.7}
                    >
                        <Text style={styles.permBtnSecondaryText}>Manual Radar (Debug)</Text>
                    </TouchableOpacity>
                    <Text style={[styles.hint, { marginTop: 6 }]}>
                        Manually scan and connect to nearby devices
                    </Text>
                </View>

                {/* About Section */}
                <View style={styles.section}>
                    <Text style={styles.sectionLabel}>ABOUT</Text>
                    <View style={styles.aboutCard}>
                        <Text style={styles.aboutName}>MeshChat</Text>
                        <Text style={styles.aboutVersion}>v1.0.0-alpha · BLE Transport</Text>
                        <Text style={styles.aboutDesc}>
                            Offline P2P messaging via Bluetooth Low Energy.{'\n'}
                            No servers. No internet. Just mesh.
                        </Text>
                    </View>
                </View>
            </ScrollView>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#0a0f0a',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20,
        paddingTop: 52,
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: '#1f2937',
    },
    backBtn: {
        padding: 8,
    },
    backText: {
        fontFamily: 'monospace',
        color: '#4ade80',
        fontSize: 13,
    },
    title: {
        fontFamily: 'monospace',
        fontSize: 16,
        fontWeight: 'bold',
        color: '#e5e7eb',
        letterSpacing: 2,
    },
    body: {
        flex: 1,
    },
    bodyContent: {
        padding: 24,
    },
    section: {
        marginBottom: 32,
    },
    sectionLabel: {
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#4b5563',
        letterSpacing: 2,
        marginBottom: 12,
    },
    inputRow: {},
    inputWrapper: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#1f2937',
        backgroundColor: '#111827',
        borderRadius: 8,
        paddingHorizontal: 16,
    },
    inputPrefix: {
        fontFamily: 'monospace',
        fontSize: 18,
        color: '#4ade80',
        marginRight: 12,
    },
    input: {
        flex: 1,
        fontFamily: 'monospace',
        fontSize: 16,
        color: '#e5e7eb',
        paddingVertical: 14,
    },
    hint: {
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#374151',
        marginTop: 8,
    },
    saveBtn: {
        backgroundColor: '#166534',
        borderRadius: 8,
        paddingVertical: 12,
        alignItems: 'center',
        marginTop: 12,
        borderWidth: 1,
        borderColor: '#22c55e',
    },
    saveBtnText: {
        fontFamily: 'monospace',
        color: '#4ade80',
        fontSize: 13,
        fontWeight: 'bold',
    },
    // Permissions
    permCard: {
        backgroundColor: '#111827',
        borderRadius: 12,
        padding: 16,
        borderWidth: 1,
        borderColor: '#1f2937',
    },
    permHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 14,
        paddingBottom: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#1f2937',
    },
    permStatusDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        marginRight: 10,
    },
    permHeaderText: {
        fontFamily: 'monospace',
        fontSize: 12,
        fontWeight: 'bold',
    },
    permRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 7,
    },
    permIcon: {
        fontFamily: 'monospace',
        fontSize: 13,
        width: 22,
        color: '#6b7280',
    },
    permLabel: {
        fontFamily: 'monospace',
        fontSize: 12,
        flex: 1,
    },
    permStatus: {
        fontFamily: 'monospace',
        fontSize: 9,
        fontWeight: 'bold',
        letterSpacing: 1,
    },
    permActions: {
        marginTop: 14,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: '#1f2937',
        gap: 8,
    },
    permBtn: {
        backgroundColor: '#166534',
        borderRadius: 8,
        paddingVertical: 11,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#22c55e',
    },
    permBtnText: {
        fontFamily: 'monospace',
        color: '#4ade80',
        fontSize: 12,
        fontWeight: 'bold',
    },
    permBtnSecondary: {
        backgroundColor: '#0d1117',
        borderColor: '#1f2937',
    },
    permBtnSecondaryText: {
        fontFamily: 'monospace',
        color: '#9ca3af',
        fontSize: 12,
    },
    // Data
    dangerBtn: {
        backgroundColor: '#111827',
        borderRadius: 8,
        padding: 16,
        borderWidth: 1,
        borderColor: '#7f1d1d',
    },
    dangerBtnText: {
        fontFamily: 'monospace',
        fontSize: 14,
        fontWeight: 'bold',
        color: '#ef4444',
        marginBottom: 4,
    },
    dangerHint: {
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#6b7280',
    },
    // About
    aboutCard: {
        backgroundColor: '#111827',
        borderRadius: 8,
        padding: 16,
        borderWidth: 1,
        borderColor: '#1f2937',
    },
    aboutName: {
        fontFamily: 'monospace',
        fontSize: 16,
        fontWeight: 'bold',
        color: '#4ade80',
    },
    aboutVersion: {
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#4b5563',
        marginTop: 2,
        marginBottom: 8,
    },
    aboutDesc: {
        fontFamily: 'monospace',
        fontSize: 12,
        color: '#6b7280',
        lineHeight: 20,
    },
});

export default SettingsScreen;
