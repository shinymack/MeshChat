import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, StatusBar } from 'react-native';

const WelcomeScreen = ({ navigation }) => {
    return (
        <View style={styles.container}>
            <StatusBar barStyle="light-content" backgroundColor="#000000" />

            <View style={styles.content}>
                <Text style={styles.title}>MESHCHAT</Text>
                <Text style={styles.subtitle}>{'> OFFLINE_PROTOCOL_INITIATED'}</Text>
                <Text style={styles.version}>v0.1.0-alpha</Text>
            </View>

            <TouchableOpacity
                style={styles.button}
                onPress={() => navigation.navigate('Permissions')}
                activeOpacity={0.7}
            >
                <Text style={styles.buttonText}>[ CONNECT_TO_MESH ]</Text>
            </TouchableOpacity>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#000000',
        justifyContent: 'space-between',
        padding: 24,
        paddingTop: 100,
        paddingBottom: 50,
    },
    content: {
        alignItems: 'flex-start',
    },
    title: {
        fontFamily: 'monospace',
        fontSize: 42,
        fontWeight: 'bold',
        color: '#00FF00', // Hacker Green
        letterSpacing: 2,
        marginBottom: 10,
    },
    subtitle: {
        fontFamily: 'monospace',
        fontSize: 14,
        color: '#008F11', // Darker Green
        marginBottom: 20,
    },
    version: {
        fontFamily: 'monospace',
        fontSize: 10,
        color: '#333333',
    },
    button: {
        borderWidth: 1,
        borderColor: '#00FF00',
        paddingVertical: 15,
        alignItems: 'center',
        backgroundColor: 'transparent',
    },
    buttonText: {
        fontFamily: 'monospace',
        color: '#00FF00',
        fontSize: 16,
        fontWeight: 'bold',
        letterSpacing: 1,
    },
});

export default WelcomeScreen;
