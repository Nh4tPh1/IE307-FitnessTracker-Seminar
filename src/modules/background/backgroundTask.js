
import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';

export const BACKGROUND_LOCATION_TASK = 'fitness-background-location-task';

// Khai báo tác vụ ở phạm vi toàn cục
TaskManager.defineTask(
  BACKGROUND_LOCATION_TASK,
  async ({ data, error }) => {
    if (error) {
      console.log('[Background Task] Lỗi:', error);
      return;
    }

    const locations = data?.locations;

    if (locations && locations.length > 0) {
      const latestLocation = locations[locations.length - 1];

      console.log('===== BACKGROUND LOCATION =====');
      console.log('Latitude:', latestLocation.coords.latitude);
      console.log('Longitude:', latestLocation.coords.longitude);
      console.log('Thời gian:', new Date(latestLocation.timestamp));
      console.log('================================');
    }
  }
);

// Bắt đầu tác vụ nền
export async function startBackgroundTask() {
  const foregroundPermission =
    await Location.requestForegroundPermissionsAsync();

  if (foregroundPermission.status !== 'granted') {
    throw new Error('Bạn chưa cấp quyền truy cập vị trí.');
  }

  const backgroundPermission =
    await Location.requestBackgroundPermissionsAsync();

  if (backgroundPermission.status !== 'granted') {
    throw new Error('Bạn chưa cấp quyền truy cập vị trí nền.');
  }

  const isRegistered = await TaskManager.isTaskRegisteredAsync(
    BACKGROUND_LOCATION_TASK
  );

  if (!isRegistered) {
    await Location.startLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK,
      {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 5000,
        distanceInterval: 0,
        foregroundService: {
          notificationTitle: 'Fitness Tracker',
          notificationBody: 'Ứng dụng đang theo dõi vị trí trong nền.',
        },
      }
    );
  }

  console.log('[Background Task] Đã bắt đầu theo dõi vị trí.');
}

// Dừng tác vụ nền
export async function stopBackgroundTask() {
  const isRegistered = await TaskManager.isTaskRegisteredAsync(
    BACKGROUND_LOCATION_TASK
  );

  if (isRegistered) {
    await Location.stopLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK
    );
  }

  console.log('[Background Task] Đã dừng theo dõi vị trí.');
}
