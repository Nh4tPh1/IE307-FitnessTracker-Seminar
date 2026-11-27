import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { calculateDistance } from './geoFenceHelper';

/**
 * Kiểm tra vị trí hiện tại so với vùng Geofence.
 * Hỗ trợ lọc sai số GPS (maxAccuracyMeters) và vùng đệm chống rung biên (hysteresisMeters).
 */
export function checkGeofence(currentLocation, geofence, options = {}) {
  if (!currentLocation || !geofence) {
    throw new Error('Thiếu thông tin tọa độ Geofence.');
  }

  const {
    previousInside = null,
    hysteresisMeters = geofence.hysteresisMeters ?? 0,
    maxAccuracyMeters = geofence.maxAccuracyMeters ?? 45,
  } = options;

  const accuracy = Number.isFinite(currentLocation.accuracy)
    ? currentLocation.accuracy
    : null;

  if (accuracy !== null && accuracy > maxAccuracyMeters) {
    const fallbackInside = previousInside === true;
    return {
      distance: null,
      accuracy,
      ignored: true,
      reason: 'LOW_ACCURACY',
      isInside: fallbackInside,
      inBufferZone: false,
      status: previousInside === null ? 'UNKNOWN' : fallbackInside ? 'INSIDE' : 'OUTSIDE',
    };
  }

  const distance = calculateDistance(
    currentLocation.latitude,
    currentLocation.longitude,
    geofence.latitude,
    geofence.longitude
  );

  // Vùng đệm (Hysteresis): Khi đã ở INSIDE, chỉ tính OUTSIDE nếu vượt ra hẳn radius + hysteresisMeters
  const effectiveRadius =
    previousInside === true ? geofence.radius + hysteresisMeters : geofence.radius;
  const isInside = distance <= effectiveRadius;
  const inBufferZone =
    previousInside === true && distance > geofence.radius && distance <= effectiveRadius;

  return {
    distance,
    accuracy,
    ignored: false,
    isInside,
    inBufferZone,
    status: isInside ? 'INSIDE' : 'OUTSIDE',
  };
}

// Phát hiện người dùng chuyển từ Ngoài vào Trong Geofence
export function detectGeofenceEntry(previousInside, currentInside) {
  return previousInside === false && currentInside === true;
}

// Phát hiện người dùng chuyển từ Trong ra Ngoài Geofence
export function detectGeofenceExit(previousInside, currentInside) {
  return previousInside === true && currentInside === false;
}

/**
 * Bộ theo dõi trạng thái Geofence có trạng thái (Stateful Monitor):
 * - Lọc mẫu GPS nhiễu trước khi xét vùng (accuracy > maxAccuracyMeters)
 * - Vùng đệm Hysteresis chống dội ranh giới (Boundary Bouncing)
 * - Đếm mẫu liên tiếp (confirmSamples) chống nhảy tọa độ 1 điểm đơn lẻ
 * - Phát hiện sự kiện ENTER, EXIT và DWELL (lưu trú đủ thời gian trong vùng)
 */
export class GeofenceMonitor {
  constructor(geofence = UIT_GEOFENCE, overrides = {}) {
    this.geofence = geofence;
    this.hysteresisMeters =
      overrides.hysteresisMeters ?? geofence.hysteresisMeters ?? 15;
    this.maxAccuracyMeters =
      overrides.maxAccuracyMeters ?? geofence.maxAccuracyMeters ?? 45;
    this.confirmSamples =
      overrides.confirmSamples ?? geofence.confirmSamples ?? 2;
    this.dwellTimeMs =
      overrides.dwellTimeMs ?? geofence.dwellTimeMs ?? 30000;
    this.reset();
  }

  reset() {
    this.confirmedInside = null;
    this.pendingState = null;
    this.pendingCount = 0;
    this.enteredAt = null;
    this.dwellTriggered = false;
    this.lastDistance = null;
    this.lastAccuracy = null;
    this.lastEvent = null;
    this.lastTransitionEvent = null;
    this.lastTransitionAt = 0;
    this.ignoredCount = 0;
  }

  getDwellDuration(timestamp = Date.now()) {
    if (this.confirmedInside !== true || this.enteredAt === null) {
      return 0;
    }
    return Math.max(0, timestamp - this.enteredAt);
  }

  evaluate(location, timestamp = Date.now()) {
    const check = checkGeofence(location, this.geofence, {
      previousInside: this.confirmedInside,
      hysteresisMeters: this.hysteresisMeters,
      maxAccuracyMeters: this.maxAccuracyMeters,
    });

    if (check.ignored) {
      this.ignoredCount += 1;
      this.lastAccuracy = check.accuracy;
      return {
        ...check,
        distance: this.lastDistance,
        event: null,
        stateChanged: false,
        confirmedInside: this.confirmedInside === true,
        pendingTransition: this.pendingState !== null,
        pendingCount: this.pendingCount,
        dwellTriggered: this.dwellTriggered,
        dwellDurationMs: this.getDwellDuration(timestamp),
        ignoredCount: this.ignoredCount,
      };
    }

    this.lastDistance = check.distance;
    this.lastAccuracy = check.accuracy;

    // Lần đầu tiên nhận tọa độ hợp lệ: khởi tạo trạng thái gốc, không kích hoạt sự kiện giả
    if (this.confirmedInside === null) {
      this.confirmedInside = check.isInside;
      this.enteredAt = check.isInside ? timestamp : null;
      this.dwellTriggered = false;
      this.pendingState = null;
      this.pendingCount = 0;
      this.lastEvent = null;

      return {
        ...check,
        initialized: true,
        event: null,
        stateChanged: false,
        confirmedInside: this.confirmedInside,
        pendingTransition: false,
        pendingCount: 0,
        dwellTriggered: false,
        dwellDurationMs: 0,
        ignoredCount: this.ignoredCount,
      };
    }

    // Nếu trạng thái thô khác trạng thái đã xác nhận -> cần confirmSamples mẫu liên tiếp
    if (check.isInside !== this.confirmedInside) {
      if (this.pendingState === check.isInside) {
        this.pendingCount += 1;
      } else {
        this.pendingState = check.isInside;
        this.pendingCount = 1;
      }

      if (this.pendingCount >= this.confirmSamples) {
        const previousInside = this.confirmedInside;
        this.confirmedInside = check.isInside;
        this.pendingState = null;
        this.pendingCount = 0;

        let event = null;
        let dwellDurationMs = 0;

        if (detectGeofenceEntry(previousInside, this.confirmedInside)) {
          event = 'ENTER';
          this.enteredAt = timestamp;
          this.dwellTriggered = false;
        } else if (detectGeofenceExit(previousInside, this.confirmedInside)) {
          event = 'EXIT';
          dwellDurationMs =
            this.enteredAt !== null ? Math.max(0, timestamp - this.enteredAt) : 0;
          this.enteredAt = null;
          this.dwellTriggered = false;
        }

        if (event) {
          this.lastEvent = event;
          this.lastTransitionEvent = event;
          this.lastTransitionAt = timestamp;
        }

        return {
          ...check,
          event,
          stateChanged: true,
          confirmedInside: this.confirmedInside,
          status: this.confirmedInside ? 'INSIDE' : 'OUTSIDE',
          pendingTransition: false,
          pendingCount: 0,
          dwellTriggered: this.dwellTriggered,
          dwellDurationMs,
          ignoredCount: this.ignoredCount,
        };
      }

      // Chưa đủ số mẫu xác nhận liên tiếp -> giữ nguyên trạng thái ổn định cũ
      return {
        ...check,
        event: null,
        stateChanged: false,
        confirmedInside: this.confirmedInside,
        isInside: this.confirmedInside,
        status: this.confirmedInside ? 'INSIDE' : 'OUTSIDE',
        pendingTransition: true,
        pendingCount: this.pendingCount,
        dwellTriggered: this.dwellTriggered,
        dwellDurationMs: this.getDwellDuration(timestamp),
        ignoredCount: this.ignoredCount,
      };
    }

    // Trạng thái khớp với trạng thái đã xác nhận -> reset bộ đếm chuyển trạng thái & xét DWELL
    this.pendingState = null;
    this.pendingCount = 0;

    const dwellDurationMs = this.getDwellDuration(timestamp);
    let event = null;

    if (
      this.confirmedInside === true &&
      !this.dwellTriggered &&
      this.enteredAt !== null &&
      dwellDurationMs >= this.dwellTimeMs
    ) {
      this.dwellTriggered = true;
      this.lastEvent = 'DWELL';
      event = 'DWELL';
    }

    return {
      ...check,
      event,
      stateChanged: false,
      confirmedInside: this.confirmedInside,
      status: this.confirmedInside ? 'INSIDE' : 'OUTSIDE',
      pendingTransition: false,
      pendingCount: 0,
      dwellTriggered: this.dwellTriggered,
      dwellDurationMs,
      ignoredCount: this.ignoredCount,
    };
  }

  /**
   * Đồng bộ sự kiện Geofencing gốc từ hệ điều hành (Location.startGeofencingAsync)
   * và chống bắn trùng thông báo nếu GPS location task vừa phát hiện trước đó.
   */
  applyNativeGeofenceEvent(nativeEventType, timestamp = Date.now(), dedupeWindowMs = 10000) {
    if (nativeEventType === 'ENTER') {
      const recentlyNotified =
        this.lastTransitionEvent === 'ENTER' &&
        timestamp - this.lastTransitionAt < dedupeWindowMs;
      if (this.confirmedInside === true || recentlyNotified) {
        return { event: null, duplicate: true, confirmedInside: true };
      }
      // Không dùng lại lastDistance nếu khoảng cách cũ nằm ngoài bán kính ENTER (> radius)
      const validDistance =
        this.lastDistance !== null && this.lastDistance <= this.geofence.radius
          ? this.lastDistance
          : null;
      this.confirmedInside = true;
      this.pendingState = null;
      this.pendingCount = 0;
      this.enteredAt = timestamp;
      this.dwellTriggered = false;
      this.lastEvent = 'ENTER';
      this.lastTransitionEvent = 'ENTER';
      this.lastTransitionAt = timestamp;
      return {
        event: 'ENTER',
        duplicate: false,
        confirmedInside: true,
        distance: validDistance,
        dwellDurationMs: 0,
      };
    }

    if (nativeEventType === 'EXIT') {
      const recentlyNotified =
        this.lastTransitionEvent === 'EXIT' &&
        timestamp - this.lastTransitionAt < dedupeWindowMs;
      if (this.confirmedInside === false || recentlyNotified) {
        return { event: null, duplicate: true, confirmedInside: false };
      }
      const exitThreshold = this.geofence.radius + this.hysteresisMeters;
      // Không dùng lại lastDistance nếu khoảng cách cũ vẫn đang ở bên trong vùng
      const validDistance =
        this.lastDistance !== null && this.lastDistance > exitThreshold
          ? this.lastDistance
          : null;
      const dwellDurationMs =
        this.enteredAt !== null ? Math.max(0, timestamp - this.enteredAt) : 0;
      this.confirmedInside = false;
      this.pendingState = null;
      this.pendingCount = 0;
      this.enteredAt = null;
      this.dwellTriggered = false;
      this.lastEvent = 'EXIT';
      this.lastTransitionEvent = 'EXIT';
      this.lastTransitionAt = timestamp;
      return {
        event: 'EXIT',
        duplicate: false,
        confirmedInside: false,
        distance: validDistance,
        dwellDurationMs,
      };
    }

    return { event: null, duplicate: false, confirmedInside: this.confirmedInside === true };
  }
}

export const uitGeofenceMonitor = new GeofenceMonitor(UIT_GEOFENCE);
