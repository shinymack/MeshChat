import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

const HomeScreen = () => {
    return (
        <View style={styles.container}>
            <Text style={styles.text}>[ MESH_ACTIVE ]</Text>
            <Text style={styles.subtext}>Scanning for peers...</Text>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#000000',
        justifyContent: 'center',
        alignItems: 'center',
    },
    text: {
        fontFamily: 'monospace',
        color: '#00FF00',
        fontSize: 24,
        fontWeight: 'bold',
    },
    subtext: {
        fontFamily: 'monospace',
        color: '#008F11',
        marginTop: 10,
    }
});

export default HomeScreen;
