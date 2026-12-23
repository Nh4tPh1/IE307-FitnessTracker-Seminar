import * as Location from 'expo-location';

/**
 * Yêu cầu quyền truy cập vị trí khi ứng dụng đang mở (Foreground)
 * @returns {Promise<boolean>} true nếu được cấp quyền, ngược lại false
 */
export const requestLocationPermissions = async () => {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    return status === 'granted';
  } catch (error) {
    console.error('Lỗi khi xin quyền vị trí:', error);
    return false;
  }
};

/**
 * Lấy toạ độ GPS hiện tại một lần
 * @returns {Promise<Location.LocationObjectCoords | null>}
 */
export const getCurrentLocation = async () => {
  try {
    const hasPermission = await requestLocationPermissions();
    if (!hasPermission) {
      alert('Ứng dụng cần quyền vị trí chính xác để vẽ bản đồ!');
      return null;
    }

    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.BestForNavigation,
    });
    return location.coords;
  } catch (error) {
    console.error('Lỗi khi lấy vị trí hiện tại:', error);
    return null;
  }
};

/**
 * Đăng ký lắng nghe toạ độ GPS thời gian thực (Real-time GPS Tracking)
 * @param {Function} onLocationUpdate Callback nhận toạ độ mới
 * @param {object} options Cấu hình tần suất và độ chính xác
 * @returns {Promise<Location.LocationSubscription | null>}
 */
export const startWatchingLocation = async (onLocationUpdate, options = {}) => {
  try {
    const hasPermission = await requestLocationPermissions();
    if (!hasPermission) return null;

    const {
      accuracy = Location.Accuracy.BestForNavigation,
      timeInterval = 1000, // Quét mỗi 1 giây
      distanceInterval: rawDistanceInterval,
      distanceFilter,
    } = options;
    const distanceInterval = rawDistanceInterval ?? distanceFilter ?? 0; // 0 mét: đảm bảo Android liên tục phát sự kiện khi di chuyển

    const subscription = await Location.watchPositionAsync(
      {
        accuracy,
        timeInterval,
        distanceInterval,
      },
      (location) => {
        if (location && location.coords) {
          onLocationUpdate(location.coords);
        }
      }
    );
    return subscription;
  } catch (error) {
    console.error('Lỗi khi theo dõi vị trí liên tục:', error);
    return null;
  }
};

/**
 * Khởi động lại GPS watcher an toàn khi chuyển chế độ pin (HIGH_ACCURACY <-> BALANCED_POWER).
 */
export const restartLocationWatcher = async (previousSubscription, onLocationUpdate, config = {}) => {
  if (previousSubscription && typeof previousSubscription.remove === 'function') {
    previousSubscription.remove();
  }
  return startWatchingLocation(onLocationUpdate, {
    accuracy: config.accuracy,
    timeInterval: config.timeInterval,
    distanceInterval: config.distanceInterval ?? config.distanceFilter ?? 0,
  });
};

/**
 * Bộ lọc chống rung GPS drift: chỉ vẽ điểm khi dịch chuyển >= 1.5m hoặc tốc độ > 0.4 m/s.
 */
export const isSignificantMovement = (deltaMeters, speedMs = null) => {
  const movedEnough = Number.isFinite(deltaMeters) && deltaMeters >= 1.5;
  const hasVelocity = speedMs !== null && speedMs !== undefined && Number(speedMs) > 0.4;
  return movedEnough || hasVelocity;
};
