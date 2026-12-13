import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { useNavigation, usePreventRemove } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import FitnessMapView from '../../components/FitnessMapView';
import { ACTIVITY_LIST, ACTIVITY_TYPES } from '../../config/activityTypes';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { syncUserData, invalidateUserFitnessQueries } from '../../services/api/cloudSyncService';
import { initLocalDb, insertWorkout } from '../../services/database/localDb';
import { createWorkoutRecordDraft } from '../../services/database/schemaContract';
import {
  calculateCalories,
  calculatePaceSecPerKm,
  formatDurationClock,
  formatPace,
} from '../../services/fitnessCalculator';
import { captureAppError } from '../../services/monitoring/sentry';
import { useAuthStore } from '../../store/useAuthStore';
import { useTranslation } from '../../store/useSettingsStore';
import { useTrackingStore } from '../../store/useTrackingStore';
import { colors } from '../../theme/tokens';
import {
  dispatchGeofenceNotification,
  startBackgroundTask,
  stopBackgroundTask,
  syncBackgroundLocationConfig,
} from '../background/backgroundTask';
import { ensureNotificationPermission } from '../background/notificationHelper';
import batteryOptimizer, { subscribePedometerSafely } from '../benchmark/batteryOptimizer';
import metricsLogger from '../benchmark/metricsLogger';
import { calculateDistance } from '../geofencing/geoFenceHelper';
import GeofenceDiagnostics from '../geofencing/geofenceDiagnostics';
import { uitGeofenceMonitor } from '../geofencing/geofenceEngine';
import {
  getCurrentLocation,
  isSignificantMovement,
  restartLocationWatcher,
} from './LocationService';

function triggerHapticImpact(style = Haptics.ImpactFeedbackStyle.Medium) {
  Haptics.impactAsync(style).catch(() => {});
}

function triggerHapticNotice(type = Haptics.NotificationFeedbackType.Success) {
  Haptics.notificationAsync(type).catch(() => {});
}

export default function MapScreen() {
  const navigation = useNavigation();
  const { t } = useTranslation();

  const user = useAuthStore((s) => s.user);
  const activityType = useTrackingStore((s) => s.activityType);
  const setActivityType = useTrackingStore((s) => s.setActivityType);
  const autoContextBattery = useTrackingStore((s) => s.autoContextBattery);
  const setAutoContextBattery = useTrackingStore((s) => s.setAutoContextBattery);
  const sessionSteps = useTrackingStore((s) => s.sessionSteps);
  const setSessionState = useTrackingStore((s) => s.setSessionState);
  const setMotionContext = useTrackingStore((s) => s.setMotionContext);
  const setSessionSteps = useTrackingStore((s) => s.setSessionSteps);
  const setLastSavedWorkoutId = useTrackingStore((s) => s.setLastSavedWorkoutId);
  const resetSessionTelemetry = useTrackingStore((s) => s.resetSessionTelemetry);

  const [currentCoords, setCurrentCoords] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isSavingWorkout, setIsSavingWorkout] = useState(false);

  // Trạng thái theo dõi bài tập: 'IDLE' | 'RECORDING' | 'PAUSED'
  const [trackingStatus, setTrackingStatus] = useState('IDLE');

  // Danh sách các đoạn lộ trình (mỗi lần Pause/Resume tạo một đoạn mới để không nối đường thẳng)
  const [routeSegments, setRouteSegments] = useState([]);

  // Các chỉ số Fitness thời gian thực
  const [totalDistance, setTotalDistance] = useState(0); // Mét
  const [duration, setDuration] = useState(0); // Giây
  const [distanceToUit, setDistanceToUit] = useState(null);
  const [isInGeofence, setIsInGeofence] = useState(false);
  const [geofenceEventLabel, setGeofenceEventLabel] = useState(null);

  // Chế độ tối ưu pin, thống kê gói tin GPS & Modal Diagnostics
  const [gpsMode, setGpsMode] = useState(batteryOptimizer.getCurrentConfig().name);
  const [gpsUpdateCount, setGpsUpdateCount] = useState(0);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  // Dùng ref để tránh race condition / closure cũ trong callback GPS & Pedometer
  const trackingStatusRef = useRef('IDLE');
  const autoContextRef = useRef(autoContextBattery);
  const lastPointRef = useRef(null);
  const totalDistanceRef = useRef(0);
  const sessionStartTimeRef = useRef(null);
  const lastStepCountRef = useRef(0);
  const prevStepEvalRef = useRef(0);
  const pedometerSubRef = useRef(null);
  const mapRef = useRef(null);
  const locationSubscription = useRef(null);
  const timerRef = useRef(null);
  const isMountedRef = useRef(true);
  const diagnosticsWasOpenRef = useRef(false);
  const allowNextRemoveRef = useRef(false);

  const syncUiFromMonitor = useCallback(() => {
    if (!isMountedRef.current) return;
    if (uitGeofenceMonitor.confirmedInside !== null) {
      setIsInGeofence(uitGeofenceMonitor.confirmedInside === true);
    }
    if (uitGeofenceMonitor.lastDistance != null) {
      setDistanceToUit(Math.round(uitGeofenceMonitor.lastDistance));
    }
    setGeofenceEventLabel(
      uitGeofenceMonitor.dwellTriggered && uitGeofenceMonitor.confirmedInside
        ? 'DWELL'
        : uitGeofenceMonitor.lastEvent
    );
  }, []);

  useEffect(() => {
    trackingStatusRef.current = trackingStatus;
    setSessionState(trackingStatus);
    if (trackingStatus === 'IDLE') {
      allowNextRemoveRef.current = false;
    }
  }, [trackingStatus, setSessionState]);

  useEffect(() => {
    autoContextRef.current = autoContextBattery;
    batteryOptimizer.setAutoContextEnabled(autoContextBattery);
  }, [autoContextBattery]);

  const updateGeofence = useCallback((coords) => {
    if (!coords) return null;
    try {
      const evaluation = uitGeofenceMonitor.evaluate(coords, Date.now());
      if (evaluation.ignored) {
        return evaluation;
      }

      if (evaluation.distance != null) {
        setDistanceToUit(Math.round(evaluation.distance));
      }
      setIsInGeofence(evaluation.confirmedInside);
      setGeofenceEventLabel(
        uitGeofenceMonitor.dwellTriggered && evaluation.confirmedInside
          ? 'DWELL'
          : evaluation.event || uitGeofenceMonitor.lastEvent
      );

      if (evaluation.event === 'ENTER') {
        setGeofenceEventLabel('ENTER');
        Vibration.vibrate(400);
        triggerHapticNotice(Haptics.NotificationFeedbackType.Success);
        dispatchGeofenceNotification(evaluation, {
          canPrompt: true,
          totalDistanceMeters: totalDistanceRef.current,
        }).catch((err) => console.warn('Không thể gửi thông báo vào vùng:', err.message));
      } else if (evaluation.event === 'DWELL') {
        setGeofenceEventLabel('DWELL');
        Vibration.vibrate([0, 200, 120, 200]);
        triggerHapticNotice(Haptics.NotificationFeedbackType.Warning);
        dispatchGeofenceNotification(evaluation, {
          canPrompt: true,
          totalDistanceMeters: totalDistanceRef.current,
        }).catch((err) => console.warn('Không thể gửi thông báo DWELL:', err.message));
      } else if (evaluation.event === 'EXIT') {
        setGeofenceEventLabel('EXIT');
        Vibration.vibrate(250);
        triggerHapticNotice(Haptics.NotificationFeedbackType.Warning);
        dispatchGeofenceNotification(evaluation, {
          canPrompt: true,
          totalDistanceMeters: totalDistanceRef.current,
        }).catch((err) => console.warn('Không thể gửi thông báo rời vùng:', err.message));
      }

      return evaluation;
    } catch (err) {
      console.warn('Lỗi kiểm tra Geofence:', err);
      return null;
    }
  }, []);

  const handleIncomingLocationRef = useRef(null);

  const startGpsWatcher = useCallback(async (config) => {
    const sub = await restartLocationWatcher(
      locationSubscription.current,
      (newCoords) => {
        if (!isMountedRef.current) return;
        handleIncomingLocationRef.current?.(newCoords);
      },
      config
    );

    if (isMountedRef.current) {
      locationSubscription.current = sub;
    } else if (sub) {
      sub.remove();
    }
  }, []);

  handleIncomingLocationRef.current = (coords) => {
    setGpsUpdateCount((prev) => prev + 1);
    metricsLogger.recordGpsCall();
    setCurrentCoords(coords);

    const evaluation = updateGeofence(coords);
    if (evaluation?.ignored) {
      console.log(
        `[GPS Discard] Độ chính xác quá kém (±${coords.accuracy?.toFixed(1)}m > ${UIT_GEOFENCE.maxAccuracyMeters}m), bỏ qua cập nhật Geofence & Polyline.`
      );
      return;
    }

    if (trackingStatusRef.current !== 'RECORDING') return;

    // Context-Aware Battery + Pedometer: điều chỉnh tần suất GPS theo trạng thái di chuyển
    if (autoContextRef.current) {
      const stepDelta = Math.max(0, lastStepCountRef.current - prevStepEvalRef.current);
      prevStepEvalRef.current = lastStepCountRef.current;

      const ctxRes = batteryOptimizer.applyContextSignal(
        { speedMs: coords.speed ?? null, stepDelta, nowMs: Date.now() },
        (newConfig) => {
          setGpsMode(newConfig.name);
          startGpsWatcher(newConfig);
          syncBackgroundLocationConfig(newConfig);
        }
      );
      setMotionContext(ctxRes.context);
    }

    const currentLat = coords.latitude;
    const currentLng = coords.longitude;

    const appendPointToCurrentSegment = (pt) => {
      setRouteSegments((prev) => {
        if (prev.length === 0) return [[pt]];
        const updated = [...prev];
        updated[updated.length - 1] = [...updated[updated.length - 1], pt];
        return updated;
      });
    };

    if (!lastPointRef.current) {
      const firstInSegment = { latitude: currentLat, longitude: currentLng };
      lastPointRef.current = firstInSegment;
      appendPointToCurrentSegment(firstInSegment);
      metricsLogger.recordPlottedPoint();
      return;
    }

    const deltaMeters = calculateDistance(
      lastPointRef.current.latitude,
      lastPointRef.current.longitude,
      currentLat,
      currentLng
    );

    if (isSignificantMovement(deltaMeters, coords.speed ?? null)) {
      totalDistanceRef.current += deltaMeters;
      setTotalDistance(totalDistanceRef.current);

      const newPoint = { latitude: currentLat, longitude: currentLng };
      lastPointRef.current = newPoint;
      appendPointToCurrentSegment(newPoint);
      metricsLogger.recordPlottedPoint();

      if (mapRef.current?.focusPoint) {
        mapRef.current.focusPoint(currentLat, currentLng, 16.5, 800);
      }
    }
  };

  // Chặn thoát nhầm màn Tracking khi đang RECORDING hoặc PAUSED (Slide 04 usePreventRemove)
  usePreventRemove(
    trackingStatus !== 'IDLE' && !allowNextRemoveRef.current,
    ({ data }) => {
      Alert.alert(t('tracking.unsavedWarningTitle'), t('tracking.unsavedWarningBody'), [
        { text: t('tracking.stayContinue'), style: 'cancel' },
        {
          text: t('tracking.discardLeave'),
          style: 'destructive',
          onPress: async () => {
            allowNextRemoveRef.current = true;
            pedometerSubRef.current?.remove?.();
            pedometerSubRef.current = null;
            try {
              await stopBackgroundTask();
            } catch {
              // Ignore cleanup errors when discarding session
            }
            if (metricsLogger.isLogging) {
              await metricsLogger.stopBenchmark({ showAlert: false, exportFile: false });
            }
            setTrackingStatus('IDLE');
            resetSessionTelemetry();
            navigation.dispatch(data.action);
          },
        },
      ]);
    }
  );

  // 1. Khởi tạo vị trí ban đầu và lắng nghe GPS liên tục
  useEffect(() => {
    isMountedRef.current = true;

    (async () => {
      try {
        await ensureNotificationPermission({ canPrompt: true });
      } catch (err) {
        console.log('[Notification Permission Info]:', err.message);
      }

      const coords = await getCurrentLocation();
      if (coords && isMountedRef.current) {
        setCurrentCoords(coords);
        updateGeofence(coords);
      }
      if (isMountedRef.current) setLoading(false);

      await startGpsWatcher(batteryOptimizer.getCurrentConfig());
    })();

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncUiFromMonitor();
      }
    });

    return () => {
      isMountedRef.current = false;
      appStateSub.remove();
      pedometerSubRef.current?.remove?.();
      locationSubscription.current?.remove?.();
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [startGpsWatcher, syncUiFromMonitor, updateGeofence]);

  // Tạm nhường GPS watcher khi mở Modal Test Geofence
  useEffect(() => {
    if (showDiagnostics) {
      diagnosticsWasOpenRef.current = true;
      locationSubscription.current?.remove?.();
      locationSubscription.current = null;
    } else if (diagnosticsWasOpenRef.current) {
      diagnosticsWasOpenRef.current = false;
      syncUiFromMonitor();
      startGpsWatcher(batteryOptimizer.getCurrentConfig());
    }
  }, [showDiagnostics, startGpsWatcher, syncUiFromMonitor]);

  // 2. Bộ đếm thời gian & đăng ký Pedometer phần cứng khi đang RECORDING
  useEffect(() => {
    let active = true;

    if (trackingStatus === 'RECORDING') {
      timerRef.current = setInterval(() => {
        setDuration((prev) => prev + 1);
      }, 1000);

      const baseSteps = lastStepCountRef.current;
      subscribePedometerSafely((deltaSinceWatch) => {
        if (!active) return;
        const total = baseSteps + deltaSinceWatch;
        lastStepCountRef.current = total;
        setSessionSteps(total);
      }).then((sub) => {
        if (active) {
          pedometerSubRef.current = sub;
        } else {
          sub.remove();
        }
      });
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
      pedometerSubRef.current?.remove?.();
      pedometerSubRef.current = null;
    }

    return () => {
      active = false;
      if (timerRef.current) clearInterval(timerRef.current);
      pedometerSubRef.current?.remove?.();
      pedometerSubRef.current = null;
    };
  }, [trackingStatus, setSessionSteps]);

  const handleToggleBatteryMode = () => {
    triggerHapticImpact(Haptics.ImpactFeedbackStyle.Light);
    setAutoContextBattery(false);
    const newConfig = batteryOptimizer.toggleMode((config) => {
      setGpsMode(config.name);
      startGpsWatcher(config);
      syncBackgroundLocationConfig(config);
    });

    const isSaving = newConfig.name === 'BALANCED_POWER';
    Alert.alert(
      isSaving ? '🔋 Đã bật Tiết kiệm Pin' : '⚡ Đã bật Hiệu năng Cao',
      isSaving
        ? 'Tần suất GPS: 5 giây/lần, di chuyển tối thiểu 10m mới cập nhật.'
        : 'Tần suất GPS: 1 giây/lần, độ chính xác cao nhất (High Accuracy).'
    );
  };

  const handleToggleAutoContext = () => {
    triggerHapticImpact(Haptics.ImpactFeedbackStyle.Light);
    const next = !autoContextBattery;
    setAutoContextBattery(next);
    if (next) {
      batteryOptimizer.resetContextState();
    }
  };

  const handleRecenter = () => {
    triggerHapticImpact(Haptics.ImpactFeedbackStyle.Light);
    if (currentCoords && mapRef.current?.focusPoint) {
      mapRef.current.focusPoint(currentCoords.latitude, currentCoords.longitude, 16, 600);
    } else {
      Alert.alert('Thông báo', 'Đang cập nhật tín hiệu GPS, vui lòng đợi trong giây lát...');
    }
  };

  // 4. Điều khiển buổi tập (Haptics + Background Task + MetricsLogger)
  const handleStart = async () => {
    if (!currentCoords) {
      Alert.alert('Chờ tín hiệu GPS', 'Đang xác định vị trí vệ tinh, vui lòng thử lại sau vài giây.');
      return;
    }

    triggerHapticImpact(Haptics.ImpactFeedbackStyle.Medium);

    const startPoint = {
      latitude: currentCoords.latitude,
      longitude: currentCoords.longitude,
    };
    lastPointRef.current = startPoint;
    totalDistanceRef.current = 0;
    sessionStartTimeRef.current = Date.now();
    lastStepCountRef.current = 0;
    prevStepEvalRef.current = 0;
    setSessionSteps(0);
    batteryOptimizer.resetContextState();

    setRouteSegments([[startPoint]]);
    setTotalDistance(0);
    setDuration(0);
    setGpsUpdateCount(0);
    setTrackingStatus('RECORDING');

    const currentConfig = batteryOptimizer.getCurrentConfig();
    await metricsLogger.startBenchmark(currentConfig.name);
    metricsLogger.recordPlottedPoint();

    try {
      await startBackgroundTask(currentConfig);
    } catch (err) {
      console.log('[Background Info] Không thể bật tác vụ nền:', err.message);
    }
  };

  const handlePause = () => {
    triggerHapticImpact(Haptics.ImpactFeedbackStyle.Light);
    lastPointRef.current = null;
    setTrackingStatus('PAUSED');
  };

  const handleResume = () => {
    triggerHapticImpact(Haptics.ImpactFeedbackStyle.Medium);
    lastPointRef.current = null;
    setRouteSegments((prev) =>
      prev.length > 0 && prev[prev.length - 1].length === 0 ? prev : [...prev, []]
    );
    setTrackingStatus('RECORDING');
  };

  const resetWorkoutVisuals = () => {
    setTrackingStatus('IDLE');
    setRouteSegments([]);
    setTotalDistance(0);
    setDuration(0);
    setGpsUpdateCount(0);
    totalDistanceRef.current = 0;
    lastPointRef.current = null;
    lastStepCountRef.current = 0;
    prevStepEvalRef.current = 0;
    resetSessionTelemetry();
  };

  const handleFinish = async () => {
    if (isSavingWorkout) return;
    setIsSavingWorkout(true);
    triggerHapticNotice(Haptics.NotificationFeedbackType.Success);

    try {
      try {
        await stopBackgroundTask();
      } catch (err) {
        console.log('[Background Info] Lỗi dừng tác vụ nền:', err.message);
      }

      const benchResult = await metricsLogger.stopBenchmark({
        showAlert: false,
        exportFile: false,
      });

      const weightKg = user?.weightKg ?? 65;
      const startTime = sessionStartTimeRef.current ?? Date.now() - duration * 1000;
      const endTime = Date.now();
      const workoutDraft = createWorkoutRecordDraft({
        userId: user?.uid || 'local_guest',
        activityType,
        weightKg,
        startTime,
        endTime,
        durationSec: duration,
        distanceMeters: totalDistanceRef.current,
        gpsMode,
        routeSegments,
      });

      let savedLocally = false;
      if (user?.uid) {
        try {
          await initLocalDb();
          await insertWorkout(workoutDraft);
          savedLocally = true;
          invalidateUserFitnessQueries(user.uid);
          // Kích hoạt sync nền không chặn UI (offline vẫn giữ synced = 0 an toàn)
          void syncUserData(user.uid).catch((syncErr) => {
            captureAppError(syncErr, { area: 'workout_finish_sync' });
          });
          setLastSavedWorkoutId(workoutDraft.id);
        } catch (dbErr) {
          captureAppError(dbErr, { area: 'workout_finish_save' });
        }
      }

      const totalPlottedPoints = routeSegments.reduce((sum, seg) => sum + seg.length, 0);
      const callsSummary = benchResult
        ? `${benchResult.totalCalls} gói (${benchResult.totalPlotted} điểm vẽ | Pin -${benchResult.finalDrop}%)`
        : `${gpsUpdateCount} / ${totalPlottedPoints}`;
      const formattedPace = formatPace(workoutDraft.avgPaceSecPerKm);
      const savedLine = savedLocally ? `\n✅ ${t('tracking.savedToLocal')}` : '';

      setTrackingStatus('IDLE');
      resetSessionTelemetry();

      Alert.alert(
        t('tracking.workoutSummaryTitle'),
        `🎉 ${t(ACTIVITY_TYPES[activityType].labelKey)} · ${(totalDistance / 1000).toFixed(2)} km (${Math.round(totalDistance)}m)\n- ${t('home.duration')}: ${formatDurationClock(duration)}\n- Pace: ${formattedPace} (${workoutDraft.avgSpeedKmh} km/h)\n- Calo (MET ${ACTIVITY_TYPES[activityType].met}): ${workoutDraft.calories} kcal\n- GPS / Benchmark: ${callsSummary}${savedLine}`,
        [
          {
            text: t('tracking.resetWorkout'),
            onPress: resetWorkoutVisuals,
          },
          {
            text: t('tracking.keepRoute'),
            onPress: () => setTrackingStatus('IDLE'),
          },
        ]
      );
    } finally {
      setIsSavingWorkout(false);
    }
  };

  const handleQuickBenchmarkSnapshot = async () => {
    triggerHapticImpact(Haptics.ImpactFeedbackStyle.Light);
    if (metricsLogger.isLogging) {
      await metricsLogger.captureLiveSnapshot({ showAlert: true, exportFile: true });
    } else {
      Alert.alert(
        '📊 Benchmark Logger',
        `Chế độ hiện tại: ${gpsMode}\nNhấn "▶ BẮT ĐẦU CHẠY" để hệ thống ghi nhận số lần gọi GPS, điểm vẽ Map và % pin theo từng mốc thời gian.`
      );
    }
  };

  const getGpsQualityText = () => {
    if (!currentCoords || !currentCoords.accuracy) return 'Đang tìm vệ tinh...';
    const acc = currentCoords.accuracy;
    if (acc <= 15) return `Rất tốt (±${acc.toFixed(0)}m)`;
    if (acc <= 30) return `Tốt (±${acc.toFixed(0)}m)`;
    if (acc <= 45) return `Trung bình (±${acc.toFixed(0)}m)`;
    return `Nhiễu - Đã lọc (±${acc.toFixed(0)}m)`;
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ marginTop: 10, fontSize: 15, color: colors.textSecondary }}>
          Đang kết nối vệ tinh GPS & Tải bản đồ...
        </Text>
      </View>
    );
  }

  const initialRegion = {
    latitude: currentCoords ? currentCoords.latitude : UIT_GEOFENCE.latitude,
    longitude: currentCoords ? currentCoords.longitude : UIT_GEOFENCE.longitude,
    latitudeDelta: 0.005,
    longitudeDelta: 0.005,
  };

  const weightKg = user?.weightKg ?? 65;
  const liveCalories = calculateCalories({
    activityType,
    weightKg,
    durationSec: duration,
  });
  const livePace = formatPace(calculatePaceSecPerKm(totalDistance, duration));
  const isPowerSaving = gpsMode === 'BALANCED_POWER';
  const totalPlottedPoints = routeSegments.reduce((sum, seg) => sum + seg.length, 0);
  const startCoord = routeSegments[0]?.[0] || null;
  const activityLocked = trackingStatus !== 'IDLE';

  return (
    <View style={styles.container}>
      {/* 🗺️ BẢN ĐỒ MAPLIBRE NATIVE (OPENFREEMAP VECTOR) */}
      <FitnessMapView
        ref={mapRef}
        initialCenter={initialRegion}
        routeSegments={routeSegments}
        startCoord={startCoord}
        geofences={[
          {
            id: UIT_GEOFENCE.id,
            name: UIT_GEOFENCE.name,
            latitude: UIT_GEOFENCE.latitude,
            longitude: UIT_GEOFENCE.longitude,
            radius: UIT_GEOFENCE.radius,
            hysteresisMeters: UIT_GEOFENCE.hysteresisMeters,
            activeInside: isInGeofence,
          },
        ]}
        showsUserLocation={true}
      />

      {/* 🟢 TOP OVERLAYS: GEOFENCE BADGE, CHẾ ĐỘ PIN, AUTO CONTEXT & DIAGNOSTICS */}
      <View style={styles.topOverlayContainer}>
        <View style={styles.geofenceBadge}>
          <View
            style={[
              styles.badgeDot,
              { backgroundColor: isInGeofence ? colors.secondary : '#6C757D' },
            ]}
          />
          <Text style={styles.badgeText}>
            {isInGeofence ? '🟢 Đang ở trong khuôn viên UIT' : '⚪ Ngoài khuôn viên UIT'}
            {distanceToUit !== null && ` (${distanceToUit}m)`}
            {geofenceEventLabel === 'DWELL' && isInGeofence ? ' • DWELL' : ''}
          </Text>
        </View>

        <View style={styles.topActionRow}>
          <TouchableOpacity
            accessibilityRole="button"
            style={[
              styles.batteryToggleBtn,
              isPowerSaving ? styles.batteryModeSaving : styles.batteryModeHigh,
            ]}
            onPress={handleToggleBatteryMode}
            activeOpacity={0.85}
          >
            <Text style={styles.batteryToggleText}>
              {isPowerSaving ? '🔋 Tiết kiệm (5s)' : '⚡ Hiệu năng (1s)'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            style={[
              styles.contextPillBtn,
              autoContextBattery ? styles.contextPillActive : styles.contextPillManual,
            ]}
            onPress={handleToggleAutoContext}
            activeOpacity={0.85}
          >
            <Text style={styles.contextPillText}>
              {autoContextBattery ? `🤖 ${t('tracking.contextAutoOn')}` : `🎛️ ${t('tracking.contextAutoOff')}`}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            style={styles.diagBtn}
            onPress={() => setShowDiagnostics(true)}
            activeOpacity={0.85}
          >
            <Text style={styles.diagBtnText}>🧪 Test</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 📊 NÚT XUẤT BENCHMARK NHANH & 🎯 NÚT ĐỊNH VỊ LẠI */}
      <TouchableOpacity
        accessibilityRole="button"
        style={styles.benchmarkFab}
        onPress={handleQuickBenchmarkSnapshot}
        activeOpacity={0.8}
      >
        <Text style={styles.recenterBtnIcon}>📊</Text>
      </TouchableOpacity>

      <TouchableOpacity
        accessibilityRole="button"
        style={styles.recenterBtn}
        onPress={handleRecenter}
        activeOpacity={0.8}
      >
        <Text style={styles.recenterBtnIcon}>🎯</Text>
      </TouchableOpacity>

      {/* 📊 BOTTOM DASHBOARD: CHỌN MÔN + THỐNG KÊ FITNESS THỜI GIAN THỰC */}
      <View style={styles.dashboardCard}>
        {/* Thanh chọn môn WALK / RUN / BIKE */}
        <View style={styles.activitySelectorRow}>
          {ACTIVITY_LIST.map((item) => {
            const selected = activityType === item.type;
            return (
              <TouchableOpacity
                key={item.type}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: activityLocked }}
                disabled={activityLocked}
                onPress={() => {
                  triggerHapticImpact(Haptics.ImpactFeedbackStyle.Light);
                  setActivityType(item.type);
                }}
                style={[
                  styles.activityChip,
                  selected && { backgroundColor: item.accentColor, borderColor: item.accentColor },
                  activityLocked && !selected && styles.activityChipLocked,
                ]}
              >
                <Ionicons
                  name={item.icon}
                  size={15}
                  color={selected ? colors.onPrimary : item.accentColor}
                />
                <Text style={[styles.activityChipText, selected && styles.activityChipTextSelected]}>
                  {t(item.labelKey)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.diagnosticsRow}>
          <Text style={styles.diagnosticsText}>
            🛰️ <Text style={{ fontWeight: 'bold' }}>{getGpsQualityText()}</Text>
          </Text>
          <Text style={styles.diagnosticsText}>
            📦 <Text style={{ fontWeight: 'bold' }}>{gpsUpdateCount}</Text> | 📍{' '}
            <Text style={{ fontWeight: 'bold' }}>{totalPlottedPoints}</Text>
            {sessionSteps > 0 ? ` | 👟 ${sessionSteps} ${t('tracking.steps')}` : ''}
          </Text>
        </View>

        {/* Hàng 1: Quãng đường chính */}
        <View style={styles.mainMetricRow}>
          <Text style={styles.mainMetricValue}>{(totalDistance / 1000).toFixed(2)}</Text>
          <Text style={styles.mainMetricUnit}>KM ({Math.round(totalDistance)}m)</Text>
        </View>

        {/* Hàng 2: Lưới chỉ số phụ */}
        <View style={styles.metricsGrid}>
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>THỜI GIAN</Text>
            <Text style={styles.metricValue}>{formatDurationClock(duration)}</Text>
          </View>

          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>PACE</Text>
            <Text style={styles.metricValue}>{livePace}</Text>
          </View>

          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>TỐC ĐỘ</Text>
            <Text style={styles.metricValue}>
              {((currentCoords?.speed || 0) * 3.6).toFixed(1)} km/h
            </Text>
          </View>

          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>CALORIES</Text>
            <Text style={styles.metricValue}>{liveCalories} kcal</Text>
          </View>
        </View>

        {/* Hàng 3: Cụm nút điều khiển */}
        <View style={styles.controlsRow}>
          {trackingStatus === 'IDLE' && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.btn, styles.btnStart]}
              onPress={handleStart}
            >
              <Text style={styles.btnText}>▶ BẮT ĐẦU CHẠY</Text>
            </TouchableOpacity>
          )}

          {trackingStatus === 'RECORDING' && (
            <View style={styles.actionButtonGroup}>
              <TouchableOpacity
                accessibilityRole="button"
                style={[styles.btn, styles.btnPause]}
                onPress={handlePause}
              >
                <Text style={styles.btnText}>⏸ TẠM DỪNG</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={isSavingWorkout}
                style={[styles.btn, styles.btnFinish, isSavingWorkout && styles.btnDisabled]}
                onPress={handleFinish}
              >
                <Text style={styles.btnText}>⏹ KẾT THÚC</Text>
              </TouchableOpacity>
            </View>
          )}

          {trackingStatus === 'PAUSED' && (
            <View style={styles.actionButtonGroup}>
              <TouchableOpacity
                accessibilityRole="button"
                style={[styles.btn, styles.btnResume]}
                onPress={handleResume}
              >
                <Text style={styles.btnText}>▶ TIẾP TỤC</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={isSavingWorkout}
                style={[styles.btn, styles.btnFinish, isSavingWorkout && styles.btnDisabled]}
                onPress={handleFinish}
              >
                <Text style={styles.btnText}>⏹ KẾT THÚC</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>

      {/* 🧪 MODAL CHẨN ĐOÁN GEOFENCE DIAGNOSTICS */}
      <Modal
        visible={showDiagnostics}
        animationType="slide"
        onRequestClose={() => setShowDiagnostics(false)}
      >
        <SafeAreaView style={styles.modalSafeArea}>
          <GeofenceDiagnostics onClose={() => setShowDiagnostics(false)} />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  modalSafeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
  },
  topOverlayContainer: {
    position: 'absolute',
    top: 44,
    left: 10,
    right: 10,
    alignItems: 'center',
  },
  geofenceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
    marginBottom: 8,
  },
  badgeDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  badgeText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#333',
  },
  topActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  batteryToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
  },
  batteryModeHigh: {
    backgroundColor: '#E67E22',
  },
  batteryModeSaving: {
    backgroundColor: '#27AE60',
  },
  batteryToggleText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  contextPillBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    elevation: 4,
  },
  contextPillActive: {
    backgroundColor: colors.primary,
  },
  contextPillManual: {
    backgroundColor: '#475569',
  },
  contextPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  diagBtn: {
    backgroundColor: '#003366',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
  },
  diagBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  dashboardCard: {
    position: 'absolute',
    bottom: 18,
    left: 14,
    right: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 20,
    padding: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  activitySelectorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  activityChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  activityChipLocked: {
    opacity: 0.45,
  },
  activityChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  activityChipTextSelected: {
    color: colors.onPrimary,
  },
  diagnosticsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderColor: '#F0F0F0',
    marginBottom: 6,
  },
  diagnosticsText: {
    fontSize: 11,
    color: '#555',
  },
  mainMetricRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    marginBottom: 4,
  },
  mainMetricValue: {
    fontSize: 40,
    fontWeight: '900',
    color: colors.primary,
    letterSpacing: 1,
  },
  mainMetricUnit: {
    fontSize: 13,
    fontWeight: '700',
    color: '#666',
    marginLeft: 6,
  },
  metricsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#EFEFEF',
    marginBottom: 10,
  },
  metricItem: {
    alignItems: 'center',
    flex: 1,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#888',
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#222',
  },
  controlsRow: {
    marginTop: 2,
  },
  actionButtonGroup: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  btn: {
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    color: '#FFF',
    fontSize: 15,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  btnStart: {
    backgroundColor: colors.primary,
  },
  btnPause: {
    backgroundColor: '#F0AD4E',
    flex: 0.48,
  },
  btnResume: {
    backgroundColor: colors.secondary,
    flex: 0.48,
  },
  btnFinish: {
    backgroundColor: colors.danger,
    flex: 0.48,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  benchmarkFab: {
    position: 'absolute',
    bottom: 356,
    right: 18,
    backgroundColor: '#FFFFFF',
    width: 46,
    height: 46,
    borderRadius: 23,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 6,
    borderWidth: 1,
    borderColor: '#E8E8E8',
  },
  recenterBtn: {
    position: 'absolute',
    bottom: 300,
    right: 18,
    backgroundColor: '#FFFFFF',
    width: 46,
    height: 46,
    borderRadius: 23,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 6,
    borderWidth: 1,
    borderColor: '#E8E8E8',
  },
  recenterBtnIcon: {
    fontSize: 21,
  },
});
