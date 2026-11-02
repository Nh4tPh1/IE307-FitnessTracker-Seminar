import * as Location from 'expo-location';

/**
 * Định nghĩa 2 chế độ định vị GPS:
 * - HIGH_ACCURACY (Tốn pin): Độ chính xác cao nhất, quét liên tục mỗi 1s không phụ thuộc khoảng cách.
 * - BALANCED_POWER (Tiết kiệm pin): Độ chính xác cân bằng, chỉ quét khi di chuyển từ 10m trở lên.
 */
export const LOCATION_MODES = {
  HIGH_ACCURACY: {
    name: 'HIGH_ACCURACY',
    accuracy: Location.Accuracy.High,
    timeInterval: 1000,      // Cập nhật mỗi 1000ms (1 giây)
    distanceFilter: 0,       // 0 mét: cập nhật liên tục ngay cả khi đứng yên
  },
  BALANCED_POWER: {
    name: 'BALANCED_POWER',
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 5000,      // Kiểm tra mỗi 5s
    distanceFilter: 10,      // Chỉ cập nhật khi di chuyển tối thiểu 10 mét
  },
};

class BatteryOptimizer {
  constructor() {
    this.currentMode = LOCATION_MODES.HIGH_ACCURACY;
  }

  /**
   * Lấy cấu hình tham số GPS hiện tại
   * @returns {Object} Tham số accuracy, timeInterval, distanceFilter
   */
  getCurrentConfig() {
    return this.currentMode;
  }

  /**
   * Chuyển đổi linh hoạt giữa 2 chế độ định vị
   * @param {string} modeKey - 'HIGH_ACCURACY' hoặc 'BALANCED_POWER'
   * @param {Function} [onConfigChange] - Callback tùy chọn để restart Location watcher nếu đang chạy
   * @returns {Object} Cấu hình mới vừa được áp dụng
   */
  setMode(modeKey, onConfigChange = null) {
    if (!LOCATION_MODES[modeKey]) {
      console.warn(`[BatteryOptimizer] Chế độ ${modeKey} không hợp lệ! Giữ nguyên chế độ cũ.`);
      return this.currentMode;
    }

    this.currentMode = LOCATION_MODES[modeKey];
    console.log(`[BatteryOptimizer] Đã chuyển sang chế độ: ${this.currentMode.name}`, {
      accuracy: this.currentMode.accuracy,
      timeInterval: this.currentMode.timeInterval,
      distanceFilter: this.currentMode.distanceFilter,
    });

    if (typeof onConfigChange === 'function') {
      onConfigChange(this.currentMode);
    }

    return this.currentMode;
  }

  /**
   * Hàm chuyển đổi qua lại nhanh (Toggle switch)
   */
  toggleMode(onConfigChange = null) {
    const nextMode = this.currentMode.name === 'HIGH_ACCURACY' 
      ? 'BALANCED_POWER' 
      : 'HIGH_ACCURACY';
    return this.setMode(nextMode, onConfigChange);
  }
}

export const batteryOptimizer = new BatteryOptimizer();
export default batteryOptimizer;