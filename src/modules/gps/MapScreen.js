import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation, usePreventRemove } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import FitnessMapView from '../../components/FitnessMapView';
import { ACTIVITY_LIST, ACTIVITY_TYPES } from '../../config/activityTypes';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { invalidateUserFitnessQueries, syncUserData } from '../../services/api/cloudSyncService';
import {
  initLocalDb,
  insertWorkout,
  seedDefaultGeofenceForUser,
} from '../../services/database/localDb';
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
import { colors, radius, spacing } from '../../theme/tokens';
import {
  dispatchGeofenceNotification,
  recordGeofenceEvent,
  startBackgroundTask,
  stopBackgroundTask,
  syncBackgroundLocationConfig,
} from '../background/backgroundTask';
import { ensureNotificationPermission } from '../background/notificationHelper';
import { batteryOptimizer, subscribePedometerSafely } from '../benchmark/batteryOptimizer';
import { metricsLogger } from '../benchmark/metricsLogger';
import { calculateDistance } from '../geofencing/geoFenceHelper';
import GeofenceDiagnostics from '../geofencing/geofenceDiagnostics';
import { multiGeofenceManager } from '../geofencing/geofenceEngine';
import {
  getCurrentLocation,
  isSignificantMovement,
  restartLocationWatcher,
} from './LocationService';

const formatMeters = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

function triggerHapticImpact(style = Haptics.ImpactFeedbackStyle.Medium) {
  Haptics.impactAsync(style).catch(() => {});
}

function triggerHapticNotice(type = Haptics.NotificationFeedbackType.Success) {
  Haptics.notificationAsync(type).catch(() => {});
}

function MapFab({ icon, label, onPress }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.fab}
      onPress={onPress}
      activeOpacity={0.8}
    >
      <Ionicons name={icon} size={20} color={colors.text} />
    </TouchableOpacity>
  );
}

function Metric({ label, value }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={styles.metricLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export default function MapScreen() {
  const navigation = useNavigation();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const user = useAuthStore((s) => s.user);
  const userId = user?.uid ?? '';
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
  const [allowNextRemove, setAllowNextRemove] = useState(false);

  // Trạng thái theo dõi bài tập: 'IDLE' | 'RECORDING' | 'PAUSED'
  const [trackingStatus, setTrackingStatus] = useState('IDLE');
  const [routeSegments, setRouteSegments] = useState([]);

  // Các chỉ số Fitness thời gian thực
  const [totalDistance, setTotalDistance] = useState(0); // Mét
  const [duration, setDuration] = useState(0); // Giây
  const [distanceToUit, setDistanceToUit] = useState(null);
  const [isInGeofence, setIsInGeofence] = useState(false);
  const [geofenceEventLabel, setGeofenceEventLabel] = useState(null);
  const [activeZoneName, setActiveZoneName] = useState(null);
  const [geofences, setGeofences] = useState([]);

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
  const watcherRequestIdRef = useRef(0);
  const timerRef = useRef(null);
  const isMountedRef = useRef(true);
  const diagnosticsWasOpenRef = useRef(false);
  const pendingExitActionRef = useRef(null);

  const syncUiFromMonitor = useCallback(() => {
    if (!isMountedRef.current) return;
    const enabledZones = multiGeofenceManager
      .getGeofences()
      .filter((g) => g.enabled !== false && g.enabled !== 0);
    setGeofences(multiGeofenceManager.getGeofences());

    let insideZone = null;
    let insideState = null;
    let nearestDist = null;

    for (const z of enabledZones) {
      const st = multiGeofenceManager.getGeofenceState(z.id);
      if (!st) continue;
      if (st.lastDistance != null && (nearestDist == null || st.lastDistance < nearestDist)) {
        nearestDist = st.lastDistance;
      }
      if (st.confirmedInside && (!insideState || (st.dwellTriggered && !insideState.dwellTriggered))) {
        insideZone = z;
        insideState = st;
      }
    }

    setIsInGeofence(Boolean(insideZone));
    setActiveZoneName(insideZone ? insideZone.name : null);
    setDistanceToUit(
      insideState?.lastDistance != null
        ? Math.round(insideState.lastDistance)
        : nearestDist != null
        ? Math.round(nearestDist)
        : null
    );
    setGeofenceEventLabel(
      insideState?.dwellTriggered ? 'DWELL' : insideZone ? 'ENTER' : null
    );
  }, []);

  const loadActiveGeofences = useCallback(async () => {
    if (!userId) return;
    try {
      await initLocalDb();
      await seedDefaultGeofenceForUser(userId);
      await multiGeofenceManager.loadGeofences(userId);
      syncUiFromMonitor();
    } catch (err) {
      console.warn('[MapScreen] Failed loading geofences:', err?.message ?? err);
    }
  }, [syncUiFromMonitor, userId]);

  useFocusEffect(
    useCallback(() => {
      void loadActiveGeofences();
    }, [loadActiveGeofences])
  );

  useEffect(() => {
    trackingStatusRef.current = trackingStatus;
    setSessionState(trackingStatus);
  }, [trackingStatus, setSessionState]);

  useEffect(() => {
    if (allowNextRemove && pendingExitActionRef.current) {
      const action = pendingExitActionRef.current;
      pendingExitActionRef.current = null;
      navigation.dispatch(action);
    }
  }, [allowNextRemove, navigation]);

  useEffect(() => {
    autoContextRef.current = autoContextBattery;
    batteryOptimizer.setAutoContextEnabled(autoContextBattery);
  }, [autoContextBattery]);

  const updateGeofence = useCallback(
    (coords) => {
      if (!coords) return null;
      try {
        const nowTs = Date.now();
        const evaluations = multiGeofenceManager.processLocationSample(coords, nowTs);
        if (evaluations.length === 0) {
          return { ignored: false, evaluations: [] };
        }
        if (evaluations.every((e) => e.ignored)) {
          return { ignored: true, evaluations };
        }

        const validEvals = evaluations.filter((e) => !e.ignored);
        const insideEvals = validEvals.filter((e) => e.confirmedInside);
        const primaryEval =
          insideEvals.find((e) => e.dwellTriggered) ||
          insideEvals[0] ||
          validEvals.reduce((best, cur) =>
            cur.distance != null && (best?.distance == null || cur.distance < best.distance)
              ? cur
              : best
          , validEvals[0]);

        setIsInGeofence(insideEvals.length > 0);
        setActiveZoneName(insideEvals.length > 0 ? primaryEval?.geofence?.name ?? null : null);
        if (primaryEval?.distance != null) {
          setDistanceToUit(Math.round(primaryEval.distance));
        }

        const triggeredEval =
          validEvals.find((e) => e.event === 'DWELL') ||
          validEvals.find((e) => e.event === 'ENTER') ||
          validEvals.find((e) => e.event === 'EXIT');
        if (triggeredEval?.event) {
          setGeofenceEventLabel(triggeredEval.event);
        } else if (primaryEval?.dwellTriggered && primaryEval?.confirmedInside) {
          setGeofenceEventLabel('DWELL');
        }

        for (const evaluation of validEvals) {
          if (!evaluation.event) continue;

          if (evaluation.event === 'ENTER') {
            Vibration.vibrate(400);
            triggerHapticNotice(Haptics.NotificationFeedbackType.Success);
          } else {
            Vibration.vibrate(evaluation.event === 'DWELL' ? [0, 200, 120, 200] : 250);
            triggerHapticNotice(Haptics.NotificationFeedbackType.Warning);
          }

          if (userId) {
            void recordGeofenceEvent(userId, evaluation, nowTs).catch((err) =>
              console.warn('[MapScreen] Failed recording geofence event:', err?.message ?? err)
            );
          }

          void dispatchGeofenceNotification(evaluation, {
            canPrompt: true,
            totalDistanceMeters: totalDistanceRef.current,
          }).catch((err) =>
            console.warn('Không thể gửi thông báo Geofence:', err?.message ?? err)
          );
        }

        return { ignored: false, evaluations };
      } catch (err) {
        console.warn('Lỗi kiểm tra Geofence:', err);
        return null;
      }
    },
    [userId]
  );

  const handleIncomingLocationRef = useRef(null);

  const startGpsWatcher = useCallback(async (config) => {
    const reqId = ++watcherRequestIdRef.current;
    const sub = await restartLocationWatcher(
      locationSubscription.current,
      (newCoords) => {
        if (!isMountedRef.current) return;
        handleIncomingLocationRef.current?.(newCoords);
      },
      config
    );

    if (isMountedRef.current && watcherRequestIdRef.current === reqId) {
      locationSubscription.current = sub;
    } else if (sub && typeof sub.remove === 'function') {
      sub.remove();
    }
  }, []);

  useEffect(() => {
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
  });

  // Chặn thoát nhầm màn Tracking khi đang RECORDING hoặc PAUSED (Slide 04 usePreventRemove)
  usePreventRemove(
    trackingStatus !== 'IDLE' && !allowNextRemove,
    ({ data }) => {
      Alert.alert(t('tracking.unsavedWarningTitle'), t('tracking.unsavedWarningBody'), [
        { text: t('tracking.stayContinue'), style: 'cancel' },
        {
          text: t('tracking.discardLeave'),
          style: 'destructive',
          onPress: async () => {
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
            pendingExitActionRef.current = data.action;
            setAllowNextRemove(true);
            setTrackingStatus('IDLE');
            resetSessionTelemetry();
          },
        },
      ]);
    }
  );

  // 1. Khởi tạo vị trí ban đầu và bắt đầu lắng nghe GPS
  useEffect(() => {
    isMountedRef.current = true;

    (async () => {
      try {
        await ensureNotificationPermission({ canPrompt: true });
      } catch (err) {
        console.log('[Notification Permission Info]:', err.message);
      }

      await loadActiveGeofences();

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
      watcherRequestIdRef.current += 1;
      appStateSub.remove();
      pedometerSubRef.current?.remove?.();
      locationSubscription.current?.remove?.();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [loadActiveGeofences, startGpsWatcher, syncUiFromMonitor, updateGeofence]);

  // Tạm nhường GPS watcher khi mở Modal Test Geofence
  useEffect(() => {
    if (showDiagnostics) {
      diagnosticsWasOpenRef.current = true;
      watcherRequestIdRef.current += 1;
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
      isSaving ? t('tracking.modeSaverTitle') : t('tracking.modeHighTitle'),
      isSaving ? t('tracking.modeSaverBody') : t('tracking.modeHighBody')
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
      Alert.alert(t('tracking.waitGpsTitle'), t('tracking.waitGpsBody'));
    }
  };

  // 4. Các nút điều khiển buổi tập (Haptics + Background Task + MetricsLogger)
  const handleStart = async () => {
    if (!currentCoords) {
      Alert.alert(t('tracking.waitGpsTitle'), t('tracking.waitGpsBody'));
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
    setAllowNextRemove(false);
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
        ? `${benchResult.totalCalls} GPS · ${benchResult.totalPlotted} pts · -${benchResult.finalDrop}%`
        : `${gpsUpdateCount} GPS · ${totalPlottedPoints} pts`;
      const formattedPace = formatPace(workoutDraft.avgPaceSecPerKm);
      const savedLine = savedLocally ? `\n✅ ${t('tracking.savedToLocal')}` : '';

      setTrackingStatus('IDLE');
      resetSessionTelemetry();

      Alert.alert(
        t('tracking.summaryTitle'),
        `${t(ACTIVITY_TYPES[activityType].labelKey)}\n` +
          t('tracking.summaryBody', {
            distance: (totalDistance / 1000).toFixed(2),
            time: formatDurationClock(duration),
            pace: formattedPace,
            calories: workoutDraft.calories,
            benchmark: callsSummary,
          }) +
          savedLine,
        [
          { text: t('tracking.resetRoute'), onPress: resetWorkoutVisuals },
          { text: t('tracking.keepRoute'), onPress: () => setTrackingStatus('IDLE') },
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
      Alert.alert(t('tracking.benchmark'), t('tracking.benchmarkIdle', { mode: gpsMode }));
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>{t('tracking.loadingGps')}</Text>
      </View>
    );
  }

  const accuracy = currentCoords?.accuracy;
  const [gpsKey, gpsColor] =
    accuracy == null
      ? ['gpsSearching', colors.textMuted]
      : accuracy <= 15
      ? ['gpsExcellent', colors.secondary]
      : accuracy <= 30
      ? ['gpsGood', colors.secondary]
      : accuracy <= UIT_GEOFENCE.maxAccuracyMeters
      ? ['gpsFair', colors.warning]
      : ['gpsPoor', colors.danger];
  const gpsText = `GPS ${t(`tracking.${gpsKey}`)}${accuracy != null ? ` ±${Math.round(accuracy)}m` : ''}`;

  const [statusLabel, statusColor] = {
    IDLE: [t('tracking.statusReady'), colors.secondary],
    RECORDING: [t('tracking.statusRecording'), colors.danger],
    PAUSED: [t('tracking.statusPaused'), colors.warning],
  }[trackingStatus];

  const weightKg = user?.weightKg ?? 65;
  const liveCalories = calculateCalories({
    activityType,
    weightKg,
    durationSec: duration,
  });
  const livePace = formatPace(calculatePaceSecPerKm(totalDistance, duration));
  const isIdle = trackingStatus === 'IDLE';
  const isPowerSaving = gpsMode === 'BALANCED_POWER';
  const startCoord = routeSegments[0]?.[0] || null;
  const activityLocked = !isIdle;

  const enabledOverlayGeofences = geofences
    .filter((g) => g.enabled !== false && g.enabled !== 0)
    .map((g) => ({
      id: g.id,
      name: g.name,
      latitude: g.latitude,
      longitude: g.longitude,
      radius: g.radius,
      hysteresisMeters: g.hysteresisMeters,
      activeInside: Boolean(multiGeofenceManager.getGeofenceState(g.id)?.confirmedInside),
    }));

  return (
    <View style={styles.container}>
      <FitnessMapView
        ref={mapRef}
        initialCenter={{
          latitude: currentCoords ? currentCoords.latitude : UIT_GEOFENCE.latitude,
          longitude: currentCoords ? currentCoords.longitude : UIT_GEOFENCE.longitude,
          latitudeDelta: 0.005,
          longitudeDelta: 0.005,
        }}
        routeSegments={routeSegments}
        startCoord={startCoord}
        geofences={enabledOverlayGeofences}
        showsUserLocation={true}
      />

      {/* Thanh trên: trạng thái Geofence + chế độ pin + Context-Aware Auto */}
      <View style={[styles.topBar, { top: insets.top + spacing.sm }]} pointerEvents="box-none">
        <View style={styles.chip}>
          <View
            style={[
              styles.dot,
              { backgroundColor: isInGeofence ? colors.secondary : colors.textMuted },
            ]}
          />
          <Text style={styles.chipText} numberOfLines={1}>
            {isInGeofence ? activeZoneName || t('tracking.insideZone') : t('tracking.outsideZone')}
            {isInGeofence && geofenceEventLabel === 'DWELL' ? ` · ${t('tracking.dwelling')}` : ''}
          </Text>
          {distanceToUit != null ? (
            <Text style={styles.chipMuted}>{formatMeters(distanceToUit)}</Text>
          ) : null}
        </View>

        <View style={styles.topRightChips}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={isPowerSaving ? t('tracking.modeSaver') : t('tracking.modeHigh')}
            style={styles.chip}
            onPress={handleToggleBatteryMode}
            activeOpacity={0.85}
          >
            <Ionicons
              name={isPowerSaving ? 'leaf' : 'flash'}
              size={14}
              color={isPowerSaving ? colors.secondary : colors.warning}
            />
            <Text style={styles.chipText} numberOfLines={1}>
              {isPowerSaving ? t('tracking.modeSaver') : t('tracking.modeHigh')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ selected: autoContextBattery }}
            style={[styles.chip, autoContextBattery && styles.autoChipActive]}
            onPress={handleToggleAutoContext}
            activeOpacity={0.85}
          >
            <Ionicons
              name={autoContextBattery ? 'hardware-chip-outline' : 'hand-left-outline'}
              size={13}
              color={autoContextBattery ? colors.onPrimary : colors.textSecondary}
            />
            <Text
              style={[styles.chipText, autoContextBattery && styles.autoChipTextActive]}
              numberOfLines={1}
            >
              {autoContextBattery ? t('tracking.contextAutoOn') : t('tracking.contextAutoOff')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Cụm dưới: nút nổi + bảng điều khiển */}
      <View style={styles.bottomArea} pointerEvents="box-none">
        <View style={styles.fabColumn}>
          <MapFab
            icon="flask-outline"
            label={t('tracking.diagnostics')}
            onPress={() => setShowDiagnostics(true)}
          />
          <MapFab
            icon="stats-chart-outline"
            label={t('tracking.benchmark')}
            onPress={handleQuickBenchmarkSnapshot}
          />
          <MapFab icon="locate" label={t('tracking.recenter')} onPress={handleRecenter} />
        </View>

        <View style={styles.sheet}>
          {/* Thanh chọn môn tập WALK / RUN / BIKE */}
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
                  activeOpacity={0.85}
                >
                  <Ionicons
                    name={item.icon}
                    size={15}
                    color={selected ? colors.onPrimary : item.accentColor}
                  />
                  <Text
                    style={[styles.activityChipText, selected && styles.activityChipTextSelected]}
                    numberOfLines={1}
                  >
                    {t(item.labelKey)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.sheetHeader}>
            <View style={styles.inlineRow}>
              <View style={[styles.dot, { backgroundColor: statusColor }]} />
              <Text style={styles.statusText}>{statusLabel}</Text>
              {sessionSteps > 0 ? (
                <Text style={styles.statusMuted}>
                  · {sessionSteps} {t('tracking.steps').toLowerCase()}
                </Text>
              ) : null}
            </View>
            <View style={styles.inlineRow}>
              <Ionicons name="cellular" size={12} color={gpsColor} />
              <Text style={[styles.gpsText, { color: gpsColor }]}>{gpsText}</Text>
            </View>
          </View>

          <View style={styles.distanceRow}>
            <Text style={styles.distanceValue}>{(totalDistance / 1000).toFixed(2)}</Text>
            <Text style={styles.distanceUnit}>km</Text>
          </View>

          <View style={styles.metricsRow}>
            <Metric label={t('tracking.time')} value={formatDurationClock(duration)} />
            <View style={styles.metricDivider} />
            <Metric label={t('tracking.pace')} value={livePace} />
            <View style={styles.metricDivider} />
            <Metric
              label={t('tracking.speed')}
              value={`${((currentCoords?.speed || 0) * 3.6).toFixed(1)} km/h`}
            />
            <View style={styles.metricDivider} />
            <Metric label={t('tracking.calories')} value={`${liveCalories} kcal`} />
          </View>

          {isIdle ? (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.btn, styles.btnPrimary]}
              onPress={handleStart}
              activeOpacity={0.85}
            >
              <Ionicons name="play" size={20} color={colors.onPrimary} />
              <Text style={styles.btnTextLight}>{t('tracking.start')}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.btnRow}>
              {trackingStatus === 'RECORDING' ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  style={[styles.btn, styles.btnFlex, styles.btnPause]}
                  onPress={handlePause}
                  activeOpacity={0.85}
                >
                  <Ionicons name="pause" size={20} color={colors.warningDark} />
                  <Text style={[styles.btnText, { color: colors.warningDark }]}>
                    {t('tracking.pause')}
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  accessibilityRole="button"
                  style={[styles.btn, styles.btnFlex, styles.btnResume]}
                  onPress={handleResume}
                  activeOpacity={0.85}
                >
                  <Ionicons name="play" size={20} color={colors.onPrimary} />
                  <Text style={styles.btnTextLight}>{t('tracking.resume')}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                accessibilityRole="button"
                disabled={isSavingWorkout}
                style={[styles.btn, styles.btnFlex, styles.btnFinish, isSavingWorkout && styles.btnDisabled]}
                onPress={handleFinish}
                activeOpacity={0.85}
              >
                <Ionicons name="stop" size={18} color={colors.onPrimary} />
                <Text style={styles.btnTextLight}>{t('tracking.finish')}</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>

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

const shadow = {
  shadowColor: '#0F172A',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.12,
  shadowRadius: 12,
  elevation: 6,
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  loadingText: { marginTop: spacing.md, fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  modalSafeArea: { flex: 1, backgroundColor: colors.surface },

  topBar: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  topRightChips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  chip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: spacing.xs + 3,
    borderRadius: radius.full,
    ...shadow,
  },
  autoChipActive: { backgroundColor: colors.primary },
  chipText: { flexShrink: 1, fontSize: 12, fontWeight: '600', color: colors.text },
  autoChipTextActive: { color: colors.onPrimary },
  chipMuted: { fontSize: 11, fontWeight: '500', color: colors.textMuted },
  dot: { width: 8, height: 8, borderRadius: 4 },

  bottomArea: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
  },
  fabColumn: { alignSelf: 'flex-end', gap: spacing.sm, marginBottom: spacing.sm },
  fab: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },

  sheet: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: spacing.lg,
    gap: spacing.sm + 2,
    ...shadow,
  },
  activitySelectorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  activityChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  activityChipLocked: { opacity: 0.45 },
  activityChipText: { fontSize: 12, fontWeight: '700', color: colors.text },
  activityChipTextSelected: { color: colors.onPrimary },

  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  statusText: { fontSize: 13, fontWeight: '700', color: colors.text },
  statusMuted: { fontSize: 12, color: colors.textSecondary, fontWeight: '600' },
  gpsText: { fontSize: 12, fontWeight: '600' },

  distanceRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 6 },
  distanceValue: {
    fontSize: 48,
    fontWeight: '800',
    color: colors.text,
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  distanceUnit: { fontSize: 18, fontWeight: '600', color: colors.textSecondary },

  metricsRow: { flexDirection: 'row', alignItems: 'center' },
  metric: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  metricValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  metricLabel: { marginTop: 2, fontSize: 12, fontWeight: '500', color: colors.textMuted },
  metricDivider: { width: 1, height: 28, backgroundColor: colors.border },

  btnRow: { flexDirection: 'row', gap: spacing.sm },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: 14,
    borderRadius: radius.lg,
  },
  btnFlex: { flex: 1 },
  btnPrimary: { backgroundColor: colors.primary },
  btnPause: { backgroundColor: colors.warningLight },
  btnResume: { backgroundColor: colors.secondary },
  btnFinish: { backgroundColor: colors.danger },
  btnDisabled: { opacity: 0.6 },
  btnText: { fontSize: 16, fontWeight: '700' },
  btnTextLight: { fontSize: 16, fontWeight: '700', color: colors.onPrimary },
});
