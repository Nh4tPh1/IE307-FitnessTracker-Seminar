import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, SafeAreaView } from 'react-native';
// Phải import sớm để TaskManager.defineTask chạy ở phạm vi toàn cục
import './src/modules/background/backgroundTask';
import './src/modules/background/notificationHelper';
import MapScreen from './src/modules/gps/MapScreen';

export default function App() {
  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      <MapScreen />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
});