
import { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  Alert,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';

import {
  startBackgroundTask,
  stopBackgroundTask,
} from './src/modules/background/backgroundTask';

export default function App() {
  const [loading, setLoading] = useState(false);
  const [isRunning, setIsRunning] = useState(false);

  const handleStart = async () => {
    try {
      setLoading(true);

      await startBackgroundTask();

      setIsRunning(true);
      Alert.alert(
        'Thành công',
        'Background Task đã được khởi động!'
      );
    } catch (error) {
      Alert.alert('Lỗi', error.message || 'Không thể khởi động tác vụ.');
    } finally {
      setLoading(false);
    }
  };

  const handleStop = async () => {
    try {
      setLoading(true);

      await stopBackgroundTask();

      setIsRunning(false);
      Alert.alert('Thông báo', 'Đã dừng Background Task.');
    } catch (error) {
      Alert.alert('Lỗi', error.message || 'Không thể dừng tác vụ.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Fitness Tracker</Text>

      <Text style={styles.description}>
        Demo Background Task - GPS
      </Text>

      <Text style={styles.status}>
        Trạng thái: {isRunning ? 'Đang hoạt động' : 'Đã dừng'}
      </Text>

      <Pressable
        style={[styles.button, styles.startButton]}
        onPress={handleStart}
        disabled={loading || isRunning}
      >
        <Text style={styles.buttonText}>
          Bắt đầu Background Task
        </Text>
      </Pressable>

      <Pressable
        style={[styles.button, styles.stopButton]}
        onPress={handleStop}
        disabled={loading || !isRunning}
      >
        <Text style={styles.buttonText}>
          Dừng Background Task
        </Text>
      </Pressable>

      <Text style={styles.note}>
        Nhấn nút Home để đưa ứng dụng xuống nền và kiểm tra log GPS.
      </Text>

      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5fff5',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#16803c',
    marginBottom: 10,
  },
  description: {
    fontSize: 16,
    marginBottom: 25,
  },
  status: {
    fontSize: 17,
    fontWeight: 'bold',
    marginBottom: 20,
  },
  button: {
    width: '100%',
    padding: 16,
    borderRadius: 12,
    marginBottom: 14,
    alignItems: 'center',
  },
  startButton: {
    backgroundColor: '#16803c',
  },
  stopButton: {
    backgroundColor: '#d9534f',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  note: {
    marginTop: 15,
    textAlign: 'center',
    color: '#555',
  },
});
