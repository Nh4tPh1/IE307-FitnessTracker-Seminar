
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// Cho phép hiển thị thông báo khi ứng dụng đang mở
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Hàm gửi thông báo nội bộ (hỗ trợ tùy chỉnh tiêu đề và nội dung)
export async function sendLocalNotification(customContent = {}) {
  // Tạo kênh thông báo trên Android
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Thông báo',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
      sound: 'default',
    });
  }

  // Kiểm tra quyền thông báo
  const currentPermission =
    await Notifications.getPermissionsAsync();

  let finalStatus = currentPermission.status;

  // Nếu chưa được cấp quyền thì xin quyền
  if (finalStatus !== 'granted') {
    const permission =
      await Notifications.requestPermissionsAsync();

    finalStatus = permission.status;
  }

  // Nếu người dùng từ chối quyền
  if (finalStatus !== 'granted') {
    throw new Error('Bạn chưa cấp quyền thông báo!');
  }

  // Gửi thông báo ngay lập tức
  await Notifications.scheduleNotificationAsync({
    content: {
      title: customContent.title || 'Fitness Tracker',
      body: customContent.body || 'Bạn đã kích hoạt thông báo thành công!',
      sound: 'default',
    },
    trigger: null,
  });
}
