
import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import { AppState, Platform } from 'react-native';

import {
  multiGeofenceManager,
} from '../geofencing/geofenceEngine';

import {
  restoreSession,
} from '../../services/api/authService';

import {
  insertGeofenceEvent,
} from '../../services/database/localDb';

import {
  ensureNotificationPermission,
  sendLocalNotification,
} from './notificationHelper';
import { translate } from '../../locales/i18n';
import { useSettingsStore } from '../../store/useSettingsStore';

// =====================================================
// CONSTANTS
// =====================================================

export const BACKGROUND_LOCATION_TASK =
  'fitness-background-location-task';

export const BACKGROUND_GEOFENCE_TASK =
  'fitness-background-geofence-task';

const MAX_ACTIVE_GEOFENCES =
  Platform.OS === 'ios' ? 20 : 100;

// Cache session trong JS runtime.
let activeUserId = null;
let managerLoadingPromise = null;

// =====================================================
// RESTORE SESSION AND LOAD GEOFENCES
// =====================================================

/**
 * Khôi phục session và tải danh sách Geofence.
 */
async function ensureGeofenceManagerReady() {
  if (
    activeUserId &&
    multiGeofenceManager.userId === activeUserId
  ) {
    return activeUserId;
  }

  if (managerLoadingPromise) {
    return managerLoadingPromise;
  }

  managerLoadingPromise = (async () => {
    const session = await restoreSession();

    if (!session?.uid) {
      multiGeofenceManager.clear();
      activeUserId = null;
      return null;
    }

    if (
      multiGeofenceManager.userId !== session.uid
    ) {
      await multiGeofenceManager.loadGeofences(
        session.uid
      );
    }

    activeUserId = session.uid;

    console.log(
      `[MultiGeofence] Loaded ${
        multiGeofenceManager.getGeofences().length
      } geofences.`
    );

    return activeUserId;
  })();

  try {
    return await managerLoadingPromise;
  } finally {
    managerLoadingPromise = null;
  }
}

// =====================================================
// GEOFENCE HELPERS
// =====================================================

function isEnabled(geofence) {
  return (
    geofence?.enabled !== false &&
    geofence?.enabled !== 0
  );
}

function isNotificationEnabled(value) {
  return value !== false && value !== 0;
}

// =====================================================
// SAVE GEOFENCE EVENTS
// =====================================================

/**
 * Ghi ENTER / DWELL / EXIT vào SQLite.
 */
export async function recordGeofenceEvent(
  userId,
  evaluation,
  timestamp
) {
  if (!userId || !evaluation?.event) {
    return;
  }

  const geofence = evaluation.geofence;
  const geofenceId = evaluation.geofenceId;

  if (!geofenceId || !geofence) {
    throw new Error(
      'Thiếu thông tin Geofence khi ghi sự kiện.'
    );
  }

  await insertGeofenceEvent({
    id: `${userId}_${geofenceId}_${evaluation.event}_${timestamp}`,
    userId,
    geofenceId: String(geofenceId),
    geofenceName: geofence.name ?? String(geofenceId),
    eventType: evaluation.event,
    distanceMeters:
      Number.isFinite(evaluation.distance)
        ? evaluation.distance
        : null,
    timestamp,
  });
}

// =====================================================
// DISPATCH NOTIFICATIONS
// =====================================================

/**
 * Gửi thông báo chung cho tất cả Geofence.
 */
export async function dispatchGeofenceNotification(
  evaluation,
  options = {}
) {
  if (!evaluation?.event) {
    return;
  }

  const { canPrompt = false } = options;

  const geofence = evaluation.geofence;

  // Tôn trọng cấu hình thông báo của từng Geofence.
  if (
    evaluation.event === 'ENTER' &&
    !isNotificationEnabled(geofence?.notifyOnEnter)
  ) {
    return;
  }

  if (
    evaluation.event === 'EXIT' &&
    !isNotificationEnabled(geofence?.notifyOnExit)
  ) {
    return;
  }

  const lang = useSettingsStore.getState().language;
  let title;
  let body;

  switch (evaluation.event) {
    case 'ENTER':
      title = translate(lang, 'notifications.geofenceEnterTitle');
      body = translate(lang, 'notifications.geofenceEnterBody');
      break;

    case 'DWELL': {
      const seconds = Math.round(
        (evaluation.dwellDurationMs ?? 0) / 1000
      );

      title = translate(lang, 'notifications.geofenceDwellTitle');
      body = translate(lang, 'notifications.geofenceDwellBody', { seconds });
      break;
    }

    case 'EXIT':
      title = translate(lang, 'notifications.geofenceExitTitle');
      body = translate(lang, 'notifications.geofenceExitBody');
      break;

    default:
      return;
  }

  await sendLocalNotification({
    canPrompt,
    title,
    body,
    data: {
      geofenceId: String(evaluation.geofenceId),
      eventType: evaluation.event,
    },
  });
}

// =====================================================
// HANDLE EVENT
// =====================================================

/**
 * Một điểm xử lý chung:
 * 1. Ghi SQLite.
 * 2. Gửi Notification.
 */
async function handleGeofenceEvaluation(
  userId,
  evaluation,
  timestamp
) {
  if (!evaluation?.event) {
    return;
  }

  const eventTimestamp =
    Number.isFinite(timestamp)
      ? timestamp
      : Date.now();

  console.log(
    `[MultiGeofence] ${evaluation.geofenceId} - ${evaluation.event}`
  );

  // Lưu sự kiện kể cả khi người dùng tắt notification.
  try {
    await recordGeofenceEvent(
      userId,
      evaluation,
      eventTimestamp
    );
  } catch (error) {
    console.warn(
      '[MultiGeofence] SQLite error:',
      error?.message ?? error
    );
  }

  try {
    await dispatchGeofenceNotification(
      evaluation,
      { canPrompt: false }
    );
  } catch (error) {
    console.warn(
      '[MultiGeofence] Notification error:',
      error?.message ?? error
    );
  }
}

// =====================================================
// REGISTER NATIVE GEOFENCING
// =====================================================

/**
 * Đăng ký tất cả vùng Geofence đang bật.
 */
async function registerNativeGeofences() {
  const regions = multiGeofenceManager
    .getGeofences()
    .filter(isEnabled)
    .map((geofence) => ({
      identifier: String(geofence.id),
      latitude: Number(geofence.latitude),
      longitude: Number(geofence.longitude),
      radius: Number(geofence.radius),
      notifyOnEnter: isNotificationEnabled(
        geofence.notifyOnEnter
      ),
      notifyOnExit: isNotificationEnabled(
        geofence.notifyOnExit
      ),
    }));

  if (regions.length > MAX_ACTIVE_GEOFENCES) {
    throw new Error(
      `Số Geofence vượt giới hạn ${MAX_ACTIVE_GEOFENCES} của nền tảng.`
    );
  }

  const isRegistered =
    await TaskManager.isTaskRegisteredAsync(
      BACKGROUND_GEOFENCE_TASK
    );

  if (regions.length === 0) {
    if (isRegistered) {
      await Location.stopGeofencingAsync(
        BACKGROUND_GEOFENCE_TASK
      );
    }

    return;
  }

  // Gọi lại startGeofencingAsync với danh sách mới
  // để thay thế/cập nhật các vùng đang theo dõi.
  await Location.startGeofencingAsync(
    BACKGROUND_GEOFENCE_TASK,
    regions
  );

  console.log(
    `[MultiGeofence] Native monitoring: ${regions.length} regions.`
  );
}

/**
 * Cho phép màn hình quản lý Geofence gọi sau khi
 * thêm, sửa, xóa hoặc bật/tắt một vùng.
 *
 * Phải gọi sau khi SQLite đã lưu thành công.
 */
export async function syncNativeGeofenceRegions() {
  const userId =
    await ensureGeofenceManagerReady();

  if (!userId) {
    throw new Error(
      'Không tìm thấy phiên đăng nhập.'
    );
  }

  // Đọc lại SQLite để cập nhật Manager.
  await multiGeofenceManager.loadGeofences(userId);

  // Cập nhật danh sách Native Geofencing.
  await registerNativeGeofences();
}

// =====================================================
// 1. BACKGROUND LOCATION TASK
// =====================================================

TaskManager.defineTask(
  BACKGROUND_LOCATION_TASK,
  async ({ data, error }) => {
    if (error) {
      console.warn(
        '[Background Location Task]',
        error
      );
      return;
    }

    const locations = data?.locations;

    if (!locations?.length) {
      return;
    }

    /**
     * MapScreen dùng chung multiGeofenceManager khi Foreground đang mở (AppState === 'active')
     * để đánh giá mẫu GPS trực tiếp. Background location task bỏ qua khi active để tránh
     * hai watcher đánh giá cùng lúc gây đếm trùng confirmSamples.
     */
    if (AppState.currentState === 'active') {
      return;
    }

    try {
      const userId =
        await ensureGeofenceManagerReady();

      if (!userId) {
        console.warn(
          '[Background Location] No active user.'
        );
        return;
      }

      // Xử lý TẤT CẢ mẫu GPS trong batch.
      for (const location of locations) {
        if (!location?.coords) {
          continue;
        }

        const timestamp =
          Number.isFinite(location.timestamp)
            ? location.timestamp
            : Date.now();

        const evaluations =
          multiGeofenceManager.processLocationSample(
            location.coords,
            timestamp
          );

        // Mỗi Geofence có kết quả độc lập.
        for (const evaluation of evaluations) {
          if (!evaluation.event) {
            continue;
          }

          await handleGeofenceEvaluation(
            userId,
            evaluation,
            timestamp
          );
        }
      }
    } catch (taskError) {
      console.warn(
        '[Background Location] Error:',
        taskError?.message ?? taskError
      );
    }
  }
);

// =====================================================
// 2. NATIVE GEOFENCING TASK
// =====================================================

TaskManager.defineTask(
  BACKGROUND_GEOFENCE_TASK,
  async ({ data, error }) => {
    if (error) {
      console.warn(
        '[Background Geofence Task]',
        error
      );
      return;
    }

    // Tránh xử lý trùng với MapScreen cũ.
    if (AppState.currentState === 'active') {
      return;
    }

    const { eventType, region } = data || {};

    if (!eventType || !region?.identifier) {
      return;
    }

    let mappedType = null;

    if (
      eventType === Location.GeofencingEventType.Enter
    ) {
      mappedType = 'ENTER';
    } else if (
      eventType === Location.GeofencingEventType.Exit
    ) {
      mappedType = 'EXIT';
    }

    if (!mappedType) {
      return;
    }

    try {
      const userId =
        await ensureGeofenceManagerReady();

      if (!userId) {
        return;
      }

      const geofenceId =
        String(region.identifier);

      const geofence =
        multiGeofenceManager
          .getGeofences()
          .find(
            (item) => String(item.id) === geofenceId
          );

      if (!geofence || !isEnabled(geofence)) {
        console.log(
          `[Native Geofence] Ignored: ${geofenceId}`
        );
        return;
      }

      const timestamp = Date.now();

      // Chỉ cập nhật Monitor của geofenceId tương ứng.
      const evaluation =
        multiGeofenceManager.applyNativeGeofenceEvent(
          geofenceId,
          mappedType,
          timestamp
        );

      console.log(
        `[Native Geofence] id=${geofenceId} event=${mappedType} duplicate=${evaluation.duplicate}`
      );

      if (
        evaluation.event &&
        !evaluation.duplicate
      ) {
        await handleGeofenceEvaluation(
          userId,
          {
            ...evaluation,
            geofenceId,
            geofence,
          },
          timestamp
        );
      }
    } catch (taskError) {
      console.warn(
        '[Background Geofence] Error:',
        taskError?.message ?? taskError
      );
    }
  }
);

// =====================================================
// 3. START BACKGROUND TASKS
// =====================================================

export async function startBackgroundTask(
  locationConfig = {}
) {
  const foregroundPermission =
    await Location.requestForegroundPermissionsAsync();

  if (foregroundPermission.status !== 'granted') {
    throw new Error(
      'Bạn chưa cấp quyền truy cập vị trí.'
    );
  }

  const backgroundPermission =
    await Location.requestBackgroundPermissionsAsync();

  if (backgroundPermission.status !== 'granted') {
    throw new Error(
      'Bạn chưa cấp quyền truy cập vị trí nền.'
    );
  }

  // Xin quyền thông báo khi ứng dụng đang mở.
  const notificationGranted =
    await ensureNotificationPermission({
      canPrompt: true,
    });

  if (!notificationGranted) {
    console.warn(
      '[Background Task] Notification permission not granted.'
    );
  }

  const userId =
    await ensureGeofenceManagerReady();

  if (!userId) {
    throw new Error(
      'Không tìm thấy session. Vui lòng đăng nhập lại.'
    );
  }

  const {
    accuracy = Location.Accuracy.Balanced,
    timeInterval = 5000,
    distanceFilter = 10,
  } = locationConfig;

  const isLocationRegistered =
    await TaskManager.isTaskRegisteredAsync(
      BACKGROUND_LOCATION_TASK
    );

  if (isLocationRegistered) {
    await Location.stopLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK
    );
  }

  await Location.startLocationUpdatesAsync(
    BACKGROUND_LOCATION_TASK,
    {
      accuracy,
      timeInterval,
      distanceInterval: distanceFilter,
      pausesUpdatesAutomatically: false,

      ...(Platform.OS === 'android'
        ? {
            foregroundService: {
              notificationTitle: translate(
                useSettingsStore.getState().language,
                'notifications.foregroundTitle'
              ),
              notificationBody: translate(
                useSettingsStore.getState().language,
                'notifications.foregroundBody'
              ),
              notificationColor: '#1D4ED8',
            },
          }
        : {}),
    }
  );

  try {
    await registerNativeGeofences();
  } catch (geoError) {
    console.warn(
      '[Background Geofence] Registration error:',
      geoError?.message ?? geoError
    );
  }

  console.log(
    '[Background Task] Multi-Geofence monitoring started.'
  );
}

// =====================================================
// 4. SYNC LOCATION CONFIG
// =====================================================

export async function syncBackgroundLocationConfig(
  locationConfig = {}
) {
  try {
    const isRegistered =
      await TaskManager.isTaskRegisteredAsync(
        BACKGROUND_LOCATION_TASK
      );

    if (!isRegistered) {
      return;
    }

    const {
      accuracy = Location.Accuracy.Balanced,
      timeInterval = 5000,
      distanceFilter = 10,
    } = locationConfig;

    await Location.stopLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK
    );

    await Location.startLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK,
      {
        accuracy,
        timeInterval,
        distanceInterval: distanceFilter,
        pausesUpdatesAutomatically: false,

        ...(Platform.OS === 'android'
          ? {
              foregroundService: {
                notificationTitle: translate(
                  useSettingsStore.getState().language,
                  'notifications.foregroundTitle'
                ),
                notificationBody: translate(
                  useSettingsStore.getState().language,
                  'notifications.foregroundBody'
                ),
                notificationColor: '#1D4ED8',
              },
            }
          : {}),
      }
    );
  } catch (error) {
    console.warn(
      '[Background Config Sync]',
      error?.message ?? error
    );
  }
}

// =====================================================
// 5. STOP BACKGROUND TASKS
// =====================================================

export async function stopBackgroundTask() {
  const isLocationRegistered =
    await TaskManager.isTaskRegisteredAsync(
      BACKGROUND_LOCATION_TASK
    );

  if (isLocationRegistered) {
    await Location.stopLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK
    );
  }

  try {
    const isGeofenceRegistered =
      await TaskManager.isTaskRegisteredAsync(
        BACKGROUND_GEOFENCE_TASK
      );

    if (isGeofenceRegistered) {
      await Location.stopGeofencingAsync(
        BACKGROUND_GEOFENCE_TASK
      );
    }
  } catch (error) {
    console.warn(
      '[Background Geofence Stop]',
      error?.message ?? error
    );
  }

  // Xóa trạng thái cũ, tránh giữ UID khi đăng xuất.
  multiGeofenceManager.clear();
  activeUserId = null;

  console.log(
    '[Background Task] Location and Geofencing stopped.'
  );
}
