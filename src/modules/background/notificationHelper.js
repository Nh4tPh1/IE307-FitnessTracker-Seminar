
import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';

// =====================================================
// CONSTANTS
// =====================================================

export const GEOFENCE_NOTIFICATION_CHANNEL_ID =
  'geofence-events-private-v1';

export const TRACKING_DEEP_LINK =
  'fitnesstracker://tracking';

// =====================================================
// FOREGROUND NOTIFICATION HANDLER
// =====================================================

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// =====================================================
// ANDROID NOTIFICATION CHANNEL
// =====================================================

/**
 * Tạo Channel riêng cho Geofence.
 * PRIVATE giúp hạn chế hiển thị nội dung thông báo
 * trên màn hình khóa.
 */
export async function configureGeofenceNotificationChannel() {
  if (Platform.OS !== 'android') {
    return;
  }

  await Notifications.setNotificationChannelAsync(
    GEOFENCE_NOTIFICATION_CHANNEL_ID,
    {
      name: 'Thông báo vùng địa lý',
      description:
        'Thông báo khi người dùng vào, ở lại hoặc rời vùng địa lý.',
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
      // Omitting `sound` keeps the system default; the string 'default' is looked up as a custom res/raw file.
      // eslint-disable-next-line import/namespace
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
      showBadge: false,
    }
  );
}

// =====================================================
// NOTIFICATION PERMISSION
// =====================================================

/**
 * Đảm bảo Channel và quyền thông báo đã sẵn sàng.
 */
export async function ensureNotificationPermission({
  canPrompt = true,
} = {}) {
  if (Platform.OS === 'android') {
    await configureGeofenceNotificationChannel();
  }

  const currentPermission =
    await Notifications.getPermissionsAsync();

  let finalStatus = currentPermission.status;

  if (
    finalStatus !== 'granted' &&
    canPrompt &&
    AppState.currentState === 'active'
  ) {
    const permission =
      await Notifications.requestPermissionsAsync();

    finalStatus = permission.status;
  }

  return finalStatus === 'granted';
}

// =====================================================
// SEND LOCAL NOTIFICATION
// =====================================================

/**
 * Gửi thông báo Geofence.
 *
 * Payload luôn có:
 * - url
 * - geofenceId (nếu được truyền vào)
 * - eventType (nếu được truyền vào)
 *
 * Không đưa tên địa điểm hoặc tọa độ vào title/body.
 */
export async function sendLocalNotification(
  customContent = {}
) {
  const {
    canPrompt = AppState.currentState === 'active',
    title,
    body,
    data,
  } = customContent;

  const granted = await ensureNotificationPermission({
    canPrompt,
  });

  if (!granted) {
    throw new Error(
      'Bạn chưa cấp quyền thông báo!'
    );
  }

  const safeData =
    data &&
    typeof data === 'object' &&
    !Array.isArray(data)
      ? data
      : {};

  // Cố định Deep Link Tracking.
  const notificationData = {
    ...safeData,
    url: TRACKING_DEEP_LINK,
  };

  await Notifications.scheduleNotificationAsync({
    content: {
      title: title || 'Fitness Tracker',
      body:
        body ||
        'Bạn có một sự kiện mới. Mở ứng dụng để xem chi tiết.',
      data: notificationData,
      sound: 'default',
    },

    // Android: dùng Geofence Channel riêng.
    // iOS: gửi thông báo ngay lập tức.
    trigger:
      Platform.OS === 'android'
        ? {
            channelId:
              GEOFENCE_NOTIFICATION_CHANNEL_ID,
          }
        : null,
  });
}
