import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import { AppState } from 'react-native';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { uitGeofenceMonitor } from '../geofencing/geofenceEngine';
import { ensureNotificationPermission, sendLocalNotification } from './notificationHelper';

export const BACKGROUND_LOCATION_TASK = 'fitness-background-location-task';
export const BACKGROUND_GEOFENCE_TASK = 'fitness-background-geofence-task';

/**
 * Hàm dùng chung để phát thông báo cục bộ cho sự kiện ENTER / DWELL / EXIT.
 */
export async function dispatchGeofenceNotification(evaluation, options = {}) {
  if (!evaluation || !evaluation.event) return;

  const { canPrompt = false, totalDistanceMeters = null } = options;
  const distSuffix =
    evaluation.distance != null ? ` (${Math.round(evaluation.distance)}m)` : '';

  if (evaluation.event === 'ENTER') {
    await sendLocalNotification({
      canPrompt,
      title: '📍 Đã đến khuôn viên UIT!',
      body: `Bạn vừa bước vào khu vực ${UIT_GEOFENCE.name}${distSuffix}. Chúc bạn tập luyện hiệu quả!`,
    });
  } else if (evaluation.event === 'DWELL') {
    const dwellSecs = Math.round((evaluation.dwellDurationMs || 0) / 1000);
    await sendLocalNotification({
      canPrompt,
      title: '⏱️ Đang lưu trú tại khuôn viên UIT (DWELL)',
      body: `Bạn đã ở trong vùng Geofence UIT liên tục ${dwellSecs} giây.`,
    });
  } else if (evaluation.event === 'EXIT') {
    const distanceSummary =
      totalDistanceMeters != null
        ? ` Quãng đường hiện tại: ${(totalDistanceMeters / 1000).toFixed(2)} km.`
        : '';
    await sendLocalNotification({
      canPrompt,
      title: '👋 Đã rời khuôn viên UIT',
      body: `Bạn vừa ra khỏi vùng UIT${distSuffix}.${distanceSummary}`,
    });
  }
}

// 1. Khai báo Background Location Task ở phạm vi toàn cục (được nạp ngay từ index.js)
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.log('[Background Location Task] Lỗi:', error);
    return;
  }

  const locations = data?.locations;
  if (!locations || locations.length === 0) return;

  // Khi app đang mở ở Foreground, MapScreen (watchPositionAsync) trực tiếp đánh giá
  // uitGeofenceMonitor để tránh đếm trùng confirmSamples = 2 giữa 2 watcher song song.
  if (AppState.currentState === 'active') {
    return;
  }

  const latestLocation = locations[locations.length - 1];
  const evaluation = uitGeofenceMonitor.evaluate(
    latestLocation.coords,
    latestLocation.timestamp || Date.now()
  );

  console.log('===== BACKGROUND LOCATION =====');
  console.log(
    `Lat: ${latestLocation.coords.latitude}, Lng: ${latestLocation.coords.longitude}, Acc: ${latestLocation.coords.accuracy ?? 'N/A'}m`
  );
  console.log(
    `Geofence: ${evaluation.status} | Ignored: ${evaluation.ignored} | Event: ${evaluation.event || 'NONE'}`
  );
  console.log('================================');

  if (evaluation.event) {
    try {
      await dispatchGeofenceNotification(evaluation, { canPrompt: false });
    } catch (notifErr) {
      console.warn('[Background Location] Lỗi gửi thông báo nền:', notifErr.message);
    }
  }
});

// 2. Khai báo Native Geofencing Task dùng Location.startGeofencingAsync
TaskManager.defineTask(BACKGROUND_GEOFENCE_TASK, async ({ data, error }) => {
  if (error) {
    console.log('[Background Geofence Task] Lỗi:', error);
    return;
  }

  const { eventType, region } = data || {};
  if (!eventType) return;

  let mappedType = null;
  if (eventType === Location.GeofencingEventType.Enter) {
    mappedType = 'ENTER';
  } else if (eventType === Location.GeofencingEventType.Exit) {
    mappedType = 'EXIT';
  }
  if (!mappedType) return;

  const evaluation = uitGeofenceMonitor.applyNativeGeofenceEvent(mappedType, Date.now());
  console.log(
    `[Native Geofence Event] ${mappedType} region=${region?.identifier || UIT_GEOFENCE.id} duplicate=${evaluation.duplicate}`
  );

  if (evaluation.event && !evaluation.duplicate) {
    try {
      await dispatchGeofenceNotification(evaluation, { canPrompt: false });
    } catch (notifErr) {
      console.warn('[Background Geofence] Lỗi gửi thông báo:', notifErr.message);
    }
  }
});

// Bắt đầu tác vụ nền (Location Updates + Native Geofencing)
export async function startBackgroundTask(locationConfig = {}) {
  const foregroundPermission = await Location.requestForegroundPermissionsAsync();
  if (foregroundPermission.status !== 'granted') {
    throw new Error('Bạn chưa cấp quyền truy cập vị trí.');
  }

  const backgroundPermission = await Location.requestBackgroundPermissionsAsync();
  if (backgroundPermission.status !== 'granted') {
    throw new Error('Bạn chưa cấp quyền truy cập vị trí nền.');
  }

  // Xin trước quyền thông báo khi app còn đang mở trên Foreground
  await ensureNotificationPermission({ canPrompt: true });

  const {
    accuracy = Location.Accuracy.Balanced,
    timeInterval = 5000,
    distanceFilter = 10,
  } = locationConfig;

  const isLocationRegistered = await TaskManager.isTaskRegisteredAsync(
    BACKGROUND_LOCATION_TASK
  );

  if (isLocationRegistered) {
    await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
  }

  await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
    accuracy,
    timeInterval,
    distanceInterval: distanceFilter,
    pausesUpdatesAutomatically: false,
    foregroundService: {
      notificationTitle: 'Fitness Tracker - Seminar IE307',
      notificationBody: 'Ứng dụng đang giám sát GPS & Geofence UIT trong nền.',
      notificationColor: '#0066CC',
    },
  });

  // Đăng ký Native Geofencing vùng UIT (bổ trợ khi tắt app / chạy ngầm sâu)
  try {
    await Location.startGeofencingAsync(BACKGROUND_GEOFENCE_TASK, [
      {
        identifier: UIT_GEOFENCE.id,
        latitude: UIT_GEOFENCE.latitude,
        longitude: UIT_GEOFENCE.longitude,
        radius: UIT_GEOFENCE.radius,
        notifyOnEnter: true,
        notifyOnExit: true,
      },
    ]);
  } catch (geoErr) {
    console.log(
      '[Background Geofence Info] startGeofencingAsync không khả dụng trên container hiện tại:',
      geoErr.message
    );
  }

  console.log('[Background Task] Đã bắt đầu theo dõi GPS & Geofencing trong nền.');
}

// Đồng bộ lại cấu hình tiết kiệm pin nếu tác vụ nền đang chạy
export async function syncBackgroundLocationConfig(locationConfig = {}) {
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(
      BACKGROUND_LOCATION_TASK
    );
    if (!isRegistered) return;

    const {
      accuracy = Location.Accuracy.Balanced,
      timeInterval = 5000,
      distanceFilter = 10,
    } = locationConfig;

    await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
      accuracy,
      timeInterval,
      distanceInterval: distanceFilter,
      pausesUpdatesAutomatically: false,
      foregroundService: {
        notificationTitle: 'Fitness Tracker - Seminar IE307',
        notificationBody: 'Ứng dụng đang giám sát GPS & Geofence UIT trong nền.',
        notificationColor: '#0066CC',
      },
    });
  } catch (err) {
    console.log('[Background Config Sync Info]:', err.message);
  }
}

// Dừng toàn bộ tác vụ nền
export async function stopBackgroundTask() {
  const isLocationRegistered = await TaskManager.isTaskRegisteredAsync(
    BACKGROUND_LOCATION_TASK
  );
  if (isLocationRegistered) {
    await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
  }

  try {
    const isGeofenceRegistered = await TaskManager.isTaskRegisteredAsync(
      BACKGROUND_GEOFENCE_TASK
    );
    if (isGeofenceRegistered) {
      await Location.stopGeofencingAsync(BACKGROUND_GEOFENCE_TASK);
    }
  } catch (err) {
    console.log('[Background Geofence Stop Info]:', err.message);
  }

  console.log('[Background Task] Đã dừng theo dõi vị trí & Geofencing nền.');
}
