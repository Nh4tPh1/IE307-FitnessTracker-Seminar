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
    timeInterval: 1000, // Cập nhật mỗi 1000ms (1 giây)
    distanceFilter: 0, // 0 mét: cập nhật liên tục ngay cả khi đứng yên
  },
  BALANCED_POWER: {
    name: 'BALANCED_POWER',
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 5000, // Kiểm tra mỗi 5s
    distanceFilter: 10, // Chỉ cập nhật khi di chuyển tối thiểu 10 mét
  },
};

export const CONTEXT_THRESHOLDS = {
  MIN_MOVING_SPEED_MS: 0.7, // ~2.5 km/h
  STOP_SPEED_MS: 0.4,
  MIN_STEP_CADENCE_DELTA: 3,
  STATIONARY_DOWNSHIFT_MS: 15000, // 15s đứng yên liên tục mới hạ sang BALANCED_POWER
  DOWNSHIFT_COOLDOWN_MS: 8000,
};

class BatteryOptimizer {
  constructor() {
    this.currentMode = LOCATION_MODES.HIGH_ACCURACY;
    this.autoContextEnabled = true;
    this.motionContext = 'MOVING';
    this.stationarySinceMs = null;
    this.lastSwitchMs = 0;
  }

  /**
   * Lấy cấu hình tham số GPS hiện tại
   * @returns {Object} Tham số accuracy, timeInterval, distanceFilter
   */
  getCurrentConfig() {
    return this.currentMode;
  }

  setAutoContextEnabled(enabled) {
    this.autoContextEnabled = Boolean(enabled);
    if (!this.autoContextEnabled) {
      this.stationarySinceMs = null;
    }
    return this.autoContextEnabled;
  }

  resetContextState() {
    this.motionContext = 'MOVING';
    this.stationarySinceMs = null;
    this.lastSwitchMs = 0;
  }

  /**
   * Đánh giá ngữ cảnh di chuyển từ Pedometer (stepDelta) và vận tốc GPS (speedMs).
   * Tránh dao động liên tục nhờ ngưỡng thời gian đứng yên 15s và cooldown hạ tần số.
   */
  evaluateMotionContext({ speedMs = null, stepDelta = 0, nowMs = Date.now() } = {}) {
    const safeSpeed = typeof speedMs === 'number' && Number.isFinite(speedMs) ? speedMs : null;
    const hasSteps = Number(stepDelta) >= CONTEXT_THRESHOLDS.MIN_STEP_CADENCE_DELTA;
    const isFastEnough = safeSpeed !== null && safeSpeed >= CONTEXT_THRESHOLDS.MIN_MOVING_SPEED_MS;

    if (hasSteps || isFastEnough) {
      this.stationarySinceMs = null;
      this.motionContext = 'MOVING';
      return {
        context: 'MOVING',
        recommendedMode: 'HIGH_ACCURACY',
        shouldSwitch: this.currentMode.name !== 'HIGH_ACCURACY',
      };
    }

    const looksStill = safeSpeed === null || safeSpeed < CONTEXT_THRESHOLDS.STOP_SPEED_MS;
    if (looksStill) {
      if (this.stationarySinceMs === null) {
        this.stationarySinceMs = nowMs;
      }
      const stationaryElapsed = nowMs - this.stationarySinceMs;
      const cooldownElapsed = nowMs - this.lastSwitchMs;

      if (stationaryElapsed >= CONTEXT_THRESHOLDS.STATIONARY_DOWNSHIFT_MS) {
        this.motionContext = 'STATIONARY';
        const canDownshift =
          this.currentMode.name !== 'BALANCED_POWER' &&
          (this.lastSwitchMs === 0 || cooldownElapsed >= CONTEXT_THRESHOLDS.DOWNSHIFT_COOLDOWN_MS);

        return {
          context: 'STATIONARY',
          recommendedMode: 'BALANCED_POWER',
          shouldSwitch: canDownshift,
        };
      }
    } else {
      // Vùng tốc độ trung gian (0.4 - 0.7 m/s): giữ nguyên chế độ hiện tại để chống rung
      this.stationarySinceMs = null;
    }

    return {
      context: this.motionContext,
      recommendedMode: this.currentMode.name,
      shouldSwitch: false,
    };
  }

  /**
   * Tự động áp dụng mode GPS mới nếu chế độ Context-Aware đang bật.
   */
  applyContextSignal(signal = {}, onConfigChange = null) {
    const nowMs = signal.nowMs ?? Date.now();
    const evaluation = this.evaluateMotionContext({ ...signal, nowMs });

    if (!this.autoContextEnabled || !evaluation.shouldSwitch) {
      return {
        switched: false,
        mode: this.currentMode.name,
        context: evaluation.context,
      };
    }

    this.lastSwitchMs = nowMs;
    const nextConfig = this.setMode(evaluation.recommendedMode, onConfigChange);
    return {
      switched: true,
      mode: nextConfig.name,
      context: evaluation.context,
    };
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
    const nextMode =
      this.currentMode.name === 'HIGH_ACCURACY' ? 'BALANCED_POWER' : 'HIGH_ACCURACY';
    this.lastSwitchMs = Date.now();
    return this.setMode(nextMode, onConfigChange);
  }
}

/**
 * Đăng ký Pedometer phần cứng an toàn (tự fallback nếu emulator/thiết bị không hỗ trợ cảm biến bước chân).
 */
export async function subscribePedometerSafely(onStepsUpdate) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pedometer } = require('expo-sensors');
    if (!Pedometer) return { available: false, remove: () => {} };

    if (typeof Pedometer.requestPermissionsAsync === 'function') {
      const perm = await Pedometer.requestPermissionsAsync();
      if (perm && perm.status && perm.status !== 'granted') {
        return { available: false, remove: () => {} };
      }
    }

    const available = await Pedometer.isAvailableAsync();
    if (!available) {
      return { available: false, remove: () => {} };
    }

    const sub = Pedometer.watchStepCount((result) => {
      if (typeof onStepsUpdate === 'function') {
        onStepsUpdate(Number(result?.steps) || 0);
      }
    });

    return {
      available: true,
      remove: () => sub?.remove?.(),
    };
  } catch (err) {
    console.log('[Pedometer Fallback]:', err?.message ?? 'Unavailable');
    return { available: false, remove: () => {} };
  }
}

export const batteryOptimizer = new BatteryOptimizer();
export default batteryOptimizer;
