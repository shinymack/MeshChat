/**
 * RadarScreen - Displays discovered Wi-Fi Direct peers
 * 
 * Shows a terminal-style radar that lists nearby devices.
 * Users can tap a device to initiate a connection.
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    StatusBar,
    FlatList,
    Animated,
    Alert,
    ActivityIndicator,
} from 'react-native';
import NearbyService from '../services/NearbyService';

// Wi-Fi P2P device statuses from the library
const DEVICE_STATUS = {
    0: 'CONNECTED',
    1: 'INVITED',
    2: 'FAILED',
    3: 'AVAILABLE',
    4: 'UNAVAILABLE',
};

const MAX_LOG_LINES = 5;

const RadarScreen = ({ navigation }) => {
    const [peers, setPeers] = useState([]);
    const [isScanning, setIsScanning] = useState(false);
    const [isConnecting, setIsConnecting] = useState(null); // MAC of device being connected
    const [statusLog, setStatusLog] = useState(['> INITIALIZING_MODULE...']);
    const [isBusy, setIsBusy] = useState(false); // debounce for buttons
    const pulseAnim = useRef(new Animated.Value(0.3)).current;
    const nearbyRef = useRef(null);

    const addLog = useCallback((msg) => {
        setStatusLog(prev => [`> ${msg}`, ...prev].slice(0, MAX_LOG_LINES));
    }, []);

    // Pulse animation for scanning indicator
    useEffect(() => {
        const pulse = Animated.loop(
            Animated.sequence([
                Animated.timing(pulseAnim, {
                    toValue: 1,
                    duration: 800,
                    useNativeDriver: true,
                }),
                Animated.timing(pulseAnim, {
                    toValue: 0.3,
                    duration: 800,
                    useNativeDriver: true,
                }),
            ]),
        );

        if (isScanning) {
            pulse.start();
        } else {
            pulse.stop();
            pulseAnim.setValue(0.3);
        }

        return () => pulse.stop();
    }, [isScanning, pulseAnim]);

    // Initialize and start discovery on mount
    useEffect(() => {
        const nearby = NearbyService.getInstance();
        nearbyRef.current = nearby;

        const setup = async () => {
            // Initialize the module
            const initOk = await nearby.init();
            if (!initOk) {
                addLog('INIT_FAILED — Check WiFi');
                return;
            }
            addLog('MODULE_READY');

            // Register peer update callback
            nearby.onPeersUpdated((devices) => {
                setPeers(devices);
                if (devices.length > 0) {
                    addLog(`FOUND_${devices.length}_PEER(S)`);
                }
            });

            // Register connection callback
            nearby.onConnectionChanged((info) => {
                if (info.groupFormed) {
                    addLog('GROUP_FORMED — CONNECTED');
                    setIsConnecting(null);
                }
            });

            // Start scanning
            addLog('STARTING_DISCOVERY...');
            const scanOk = await nearby.startDiscovery();
            if (scanOk) {
                setIsScanning(true);
                addLog('SCANNING_ACTIVE');
            } else {
                addLog('SCAN_FAILED — WiFi must be ON');
            }
        };

        setup();

        return () => {
            // Cleanup on unmount
            if (nearbyRef.current) {
                nearbyRef.current.stopDiscovery();
            }
        };
    }, [addLog]);

    // Refresh peers manually
    const refreshPeers = async () => {
        if (!nearbyRef.current) return;
        addLog('REFRESHING_PEERS...');
        const devices = await nearbyRef.current.getPeers();
        setPeers(devices);
        addLog(`PEERS_COUNT: ${devices.length}`);
    };

    // Toggle scanning (debounced)
    const toggleScan = async () => {
        if (!nearbyRef.current || isBusy) return;
        setIsBusy(true);

        try {
            if (isScanning) {
                await nearbyRef.current.stopDiscovery();
                setIsScanning(false);
                addLog('SCANNING_STOPPED');
            } else {
                const ok = await nearbyRef.current.startDiscovery();
                setIsScanning(ok);
                addLog(ok ? 'SCANNING_RESUMED' : 'SCAN_FAILED');
            }
        } finally {
            setTimeout(() => setIsBusy(false), 500);
        }
    };

    // Connect to a peer
    const handleConnect = async (device) => {
        if (!nearbyRef.current) return;

        setIsConnecting(device.deviceAddress);
        addLog(`CONNECTING_TO: ${device.deviceName || device.deviceAddress}`);

        const ok = await nearbyRef.current.connectToPeer(device.deviceAddress);
        if (ok) {
            addLog('CONNECTION_REQUEST_SENT');
        } else {
            addLog('CONNECTION_FAILED');
            setIsConnecting(null);
        }
    };

    // Render a single peer item
    const renderPeer = ({ item }) => {
        const statusText = DEVICE_STATUS[item.status] || 'UNKNOWN';
        const isThisConnecting = isConnecting === item.deviceAddress;
        const isConnected = item.status === 0;

        return (
            <TouchableOpacity
                style={[
                    styles.peerItem,
                    isConnected && styles.peerConnected,
                ]}
                onPress={() => {
                    if (!isConnected && !isThisConnecting) {
                        handleConnect(item);
                    }
                }}
                activeOpacity={0.7}
                disabled={isThisConnecting}
            >
                <View style={styles.peerHeader}>
                    <Text style={styles.peerName}>
                        {item.deviceName || 'UNKNOWN_DEVICE'}
                    </Text>
                    {isThisConnecting ? (
                        <ActivityIndicator size="small" color="#00FF00" />
                    ) : (
                        <Text style={[
                            styles.peerStatus,
                            isConnected ? styles.statusConnected : styles.statusAvailable,
                        ]}>
                            [{statusText}]
                        </Text>
                    )}
                </View>
                <Text style={styles.peerAddress}>{item.deviceAddress}</Text>
            </TouchableOpacity>
        );
    };

    return (
        <View style={styles.container}>
            <StatusBar barStyle="light-content" backgroundColor="#000000" />

            {/* Header */}
            <View style={styles.header}>
                <View style={styles.titleRow}>
                    <Text style={styles.title}>RADAR</Text>
                    <Animated.View style={[styles.scanDot, { opacity: pulseAnim }]}>
                        <View style={[
                            styles.dot,
                            { backgroundColor: isScanning ? '#00FF00' : '#FF3333' },
                        ]} />
                    </Animated.View>
                </View>
                <Text style={styles.subtitle}>
                    {isScanning ? '> SCANNING_FOR_PEERS...' : '> SCAN_PAUSED'}
                </Text>
            </View>

            {/* Status Log */}
            <View style={styles.logBox}>
                {statusLog.map((log, i) => (
                    <Text
                        key={`${log}-${i}`}
                        style={[styles.logText, i === 0 && styles.logLatest]}
                    >
                        {log}
                    </Text>
                ))}
            </View>

            {/* Peer List */}
            <View style={styles.peerSection}>
                <Text style={styles.sectionLabel}>
                    NEARBY_DEVICES ({peers.length})
                </Text>
                {peers.length === 0 ? (
                    <View style={styles.emptyState}>
                        <Text style={styles.emptyText}>
                            {isScanning
                                ? 'Waiting for peers to appear...'
                                : 'Start scanning to find devices'}
                        </Text>
                        <Text style={styles.emptyHint}>
                            Make sure Wi-Fi is ON on all devices
                        </Text>
                    </View>
                ) : (
                    <FlatList
                        data={peers}
                        keyExtractor={(item) => item.deviceAddress}
                        renderItem={renderPeer}
                        contentContainerStyle={styles.peerList}
                    />
                )}
            </View>

            {/* Bottom Controls */}
            <View style={styles.controls}>
                <TouchableOpacity
                    style={[styles.ctrlBtn, styles.ctrlBtnHalf]}
                    onPress={toggleScan}
                    activeOpacity={0.7}
                >
                    <Text style={styles.ctrlText}>
                        {isScanning ? '[ STOP ]' : '[ SCAN ]'}
                    </Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={[styles.ctrlBtn, styles.ctrlBtnHalf]}
                    onPress={refreshPeers}
                    activeOpacity={0.7}
                >
                    <Text style={styles.ctrlText}>[ REFRESH ]</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#000000',
        padding: 20,
        paddingTop: 50,
    },
    header: {
        marginBottom: 16,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    title: {
        fontFamily: 'monospace',
        fontSize: 32,
        fontWeight: 'bold',
        color: '#00FF00',
        letterSpacing: 3,
    },
    scanDot: {
        marginLeft: 8,
    },
    dot: {
        width: 10,
        height: 10,
        borderRadius: 5,
    },
    subtitle: {
        fontFamily: 'monospace',
        fontSize: 13,
        color: '#008F11',
        marginTop: 4,
    },
    logBox: {
        backgroundColor: '#0A0A0A',
        borderWidth: 1,
        borderColor: '#1A1A1A',
        padding: 10,
        marginBottom: 16,
        height: 100,
        overflow: 'hidden',
    },
    logText: {
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#444444',
        lineHeight: 16,
    },
    logLatest: {
        color: '#008F11',
    },
    peerSection: {
        flex: 1,
    },
    sectionLabel: {
        fontFamily: 'monospace',
        fontSize: 12,
        color: '#555555',
        marginBottom: 8,
        letterSpacing: 1,
    },
    peerList: {
        gap: 8,
    },
    peerItem: {
        borderWidth: 1,
        borderColor: '#222222',
        padding: 14,
        marginBottom: 8,
    },
    peerConnected: {
        borderColor: '#00FF00',
        backgroundColor: '#001A00',
    },
    peerHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    peerName: {
        fontFamily: 'monospace',
        fontSize: 14,
        color: '#CCCCCC',
        fontWeight: 'bold',
        flex: 1,
    },
    peerStatus: {
        fontFamily: 'monospace',
        fontSize: 11,
    },
    statusConnected: {
        color: '#00FF00',
    },
    statusAvailable: {
        color: '#FFAA00',
    },
    peerAddress: {
        fontFamily: 'monospace',
        fontSize: 10,
        color: '#444444',
        marginTop: 4,
    },
    emptyState: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    emptyText: {
        fontFamily: 'monospace',
        color: '#333333',
        fontSize: 13,
        textAlign: 'center',
    },
    emptyHint: {
        fontFamily: 'monospace',
        color: '#222222',
        fontSize: 11,
        marginTop: 8,
        textAlign: 'center',
    },
    controls: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 12,
    },
    ctrlBtn: {
        borderWidth: 1,
        borderColor: '#00FF00',
        paddingVertical: 13,
        alignItems: 'center',
    },
    ctrlBtnHalf: {
        flex: 1,
    },
    ctrlText: {
        fontFamily: 'monospace',
        color: '#00FF00',
        fontSize: 14,
        fontWeight: 'bold',
        letterSpacing: 1,
    },
});

export default RadarScreen;
