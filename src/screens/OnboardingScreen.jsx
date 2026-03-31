/**
 * OnboardingScreen - First-launch name entry
 * 
 * Single input: "What should people call you?"
 * Max 20 chars, confirm disabled until >= 2 chars.
 * Saves name, navigates to Inbox, never shown again.
 */
import React, { useState } from 'react';
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StyleSheet,
    StatusBar,
    KeyboardAvoidingView,
    Platform,
} from 'react-native';
import StorageService from '../services/StorageService';

const OnboardingScreen = ({ navigation }) => {
    const [name, setName] = useState('');
    const [saving, setSaving] = useState(false);
    const isValid = name.trim().length >= 2;

    const handleContinue = async () => {
        if (!isValid || saving) return;
        setSaving(true);

        const trimmed = name.trim();
        await StorageService.setUsername(trimmed);
        navigation.replace('Inbox');
    };

    return (
        <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
            <StatusBar barStyle="light-content" backgroundColor="#0a0f0a" />

            <View style={styles.header}>
                <Text style={styles.step}>SETUP</Text>
                <Text style={styles.title}>What should{'\n'}people call you?</Text>
                <Text style={styles.subtitle}>
                    This name will be shown to nearby peers when you connect.
                </Text>
            </View>

            <View style={styles.inputSection}>
                <View style={styles.inputWrapper}>
                    <Text style={styles.inputPrefix}>{'>'}</Text>
                    <TextInput
                        style={styles.input}
                        value={name}
                        onChangeText={(text) => setName(text.substring(0, 20))}
                        placeholder="Enter your name..."
                        placeholderTextColor="#374151"
                        autoFocus
                        autoCapitalize="words"
                        maxLength={20}
                    />
                </View>
                <Text style={styles.charCount}>{name.length}/20</Text>
            </View>

            <View style={styles.footer}>
                <TouchableOpacity
                    style={[styles.button, !isValid && styles.buttonDisabled]}
                    onPress={handleContinue}
                    disabled={!isValid || saving}
                    activeOpacity={0.7}
                >
                    <Text style={[styles.buttonText, !isValid && styles.buttonTextDisabled]}>
                        {saving ? '[ INITIALIZING... ]' : '[ ENTER THE MESH ]'}
                    </Text>
                </TouchableOpacity>
            </View>
        </KeyboardAvoidingView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#0a0f0a',
        padding: 24,
        paddingTop: 80,
        justifyContent: 'space-between',
    },
    header: {},
    step: {
        fontFamily: 'monospace',
        fontSize: 12,
        color: '#4ade80',
        letterSpacing: 3,
        marginBottom: 16,
    },
    title: {
        fontFamily: 'monospace',
        fontSize: 28,
        fontWeight: 'bold',
        color: '#e5e7eb',
        lineHeight: 38,
        marginBottom: 12,
    },
    subtitle: {
        fontFamily: 'monospace',
        fontSize: 13,
        color: '#6b7280',
        lineHeight: 20,
    },
    inputSection: {
        marginTop: -40,
    },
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
        fontSize: 20,
        color: '#4ade80',
        marginRight: 12,
    },
    input: {
        flex: 1,
        fontFamily: 'monospace',
        fontSize: 18,
        color: '#e5e7eb',
        paddingVertical: 16,
    },
    charCount: {
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#374151',
        textAlign: 'right',
        marginTop: 8,
    },
    footer: {
        paddingBottom: 20,
    },
    button: {
        backgroundColor: '#166534',
        borderRadius: 8,
        paddingVertical: 16,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#22c55e',
    },
    buttonDisabled: {
        backgroundColor: '#111827',
        borderColor: '#1f2937',
    },
    buttonText: {
        fontFamily: 'monospace',
        color: '#4ade80',
        fontSize: 15,
        fontWeight: 'bold',
        letterSpacing: 1,
    },
    buttonTextDisabled: {
        color: '#374151',
    },
});

export default OnboardingScreen;
