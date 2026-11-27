import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';

// Cho phép hiển thị thông báo khi ứng dụng đang mở
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Đảm bảo kênh thông báo và quyền hiển thị thông báo trên thiết bị.
 * Khi gọi từ Background Task (AppState !== 'active'), không bật popup xin quyền.
 */
export async function ensureNotificationPermission({ canPrompt = true } = {}) {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Thông báo Geofence & Fitness',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
      sound: 'default',
    });
  }

  const currentPermission = await Notifications.getPermissionsAsync();
  let finalStatus = currentPermission.status;

  if (finalStatus !== 'granted' && canPrompt && AppState.currentState === 'active') {
    const permission = await Notifications.requestPermissionsAsync();
    finalStatus = permission.status;
  }

  return finalStatus === 'granted';
}

// Hàm gửi thông báo nội bộ (hoạt động an toàn cả khi Foreground lẫn Background)
export async function sendLocalNotification(customContent = {}) {
  const { canPrompt = AppState.currentState === 'active', ...notificationPayload } =
    customContent;

  const granted = await ensureNotificationPermission({ canPrompt });
  if (!granted) {
    throw new Error('Bạn chưa cấp quyền thông báo!');
  }

  await Notifications.scheduleNotificationAsync({
    content: {
      title: notificationPayload.title || 'Fitness Tracker',
      body: notificationPayload.body || 'Bạn đã kích hoạt thông báo thành công!',
      sound: 'default',
    },
    trigger: null,
  });
}
