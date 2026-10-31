import { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  Vibration,
  Alert,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';

import { sendLocalNotification } from './src/modules/background/notificationHelper';

export default function App() {
  const [loading, setLoading] = useState(false);

  const handlePress = async () => {
    try {
      setLoading(true);

      // Làm điện thoại rung
      Vibration.vibrate(400);

      // Gửi thông báo nội bộ
      await sendLocalNotification();
    } catch (error) {
      Alert.alert(
        'Thông báo',
        error.message || 'Đã xảy ra lỗi!'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>
        Demo Local Notification
      </Text>

      <Text style={styles.description}>
        Nhấn nút bên dưới để điện thoại rung và hiển thị thông báo.
      </Text>

      <Pressable
        style={styles.button}
        onPress={handlePress}
        disabled={loading}
      >
        <Text style={styles.buttonText}>
          {loading ? 'Đang xử lý...' : 'Gửi thông báo'}
        </Text>
      </Pressable>

      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  description: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 24,
  },
  button: {
    backgroundColor: '#2563eb',
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 10,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
});