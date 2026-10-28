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
      alert('Ứng dụng cần quyền vị trí để hiển thị bản đồ!');
      return null;
    }

    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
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
 * @param {number} distanceFilter Khoảng cách tối thiểu (mét) để kích hoạt cập nhật
 * @returns {Promise<Location.LocationSubscription | null>}
 */
export const startWatchingLocation = async (onLocationUpdate, distanceFilter = 5) => {
  try {
    const hasPermission = await requestLocationPermissions();
    if (!hasPermission) return null;

    const subscription = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.High,
        timeInterval: 2000,     // Quét mỗi 2 giây
        distanceFilter: distanceFilter, // Hoặc di chuyển tối thiểu X mét
      },
      (location) => {
        onLocationUpdate(location.coords);
      }
    );
    return subscription;
  } catch (error) {
    console.error('Lỗi khi theo dõi vị trí liên tục:', error);
    return null;
  }
};