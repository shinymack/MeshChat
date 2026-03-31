/**
 * SplashScreen - Boot router for MeshChat
 * 
 * Checks if a username exists in storage:
 *   - If yes → navigate to Inbox (returning user)
 *   - If no  → navigate to Onboarding (first launch)
 */
import React, { useEffect } from 'react';
import { View, Text, StyleSheet, StatusBar, ActivityIndicator } from 'react-native';
import StorageService from '../services/StorageService';

const SplashScreen = ({ navigation }) => {
    useEffect(() => {
        const checkUser = async () => {
            try {
                const username = await StorageService.getUsername();
                // Short delay for splash feel
                await new Promise(resolve => setTimeout(resolve, 800));

                if (username) {
                    navigation.replace('Inbox');
                } else {
                    navigation.replace('Onboarding');
                }
            } catch (err) {
                console.error('[SplashScreen] Error:', err);
                navigation.replace('Onboarding');
            }
        };

        checkUser();
    }, [navigation]);

    return (
        <View style={styles.container}>
            <StatusBar barStyle="light-content" backgroundColor="#0a0f0a" />
            <View style={styles.content}>
                <Text style={styles.logo}>MESH</Text>
                <Text style={styles.logoAccent}>CHAT</Text>
                <View style={styles.taglineRow}>
                    <View style={styles.taglineDot} />
                    <Text style={styles.tagline}>OFFLINE P2P PROTOCOL</Text>
                </View>
            </View>
            <ActivityIndicator size="small" color="#4ade80" style={styles.spinner} />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#0a0f0a',
        justifyContent: 'center',
        alignItems: 'center',
    },
    content: {
        alignItems: 'center',
    },
    logo: {
        fontFamily: 'monospace',
        fontSize: 48,
        fontWeight: 'bold',
        color: '#4ade80',
        letterSpacing: 8,
    },
    logoAccent: {
        fontFamily: 'monospace',
        fontSize: 48,
        fontWeight: '300',
        color: '#22c55e',
        letterSpacing: 8,
        marginTop: -8,
    },
    taglineRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 16,
        gap: 8,
    },
    taglineDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#4ade80',
    },
    tagline: {
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#6b7280',
        letterSpacing: 3,
    },
    spinner: {
        position: 'absolute',
        bottom: 80,
    },
});

export default SplashScreen;
