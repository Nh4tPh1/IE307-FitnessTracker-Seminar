import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Vibration,
  Modal,
  AppState,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import FitnessMapView from '../../components/FitnessMapView';
import { getCurrentLocation, startWatchingLocation } from './LocationService';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { calculateDistance } from '../geofencing/geoFenceHelper';
import { uitGeofenceMonitor } from '../geofencing/geofenceEngine';
import GeofenceDiagnostics from '../geofencing/geofenceDiagnostics';
import { ensureNotificationPermission } from '../background/notificationHelper';
import {
  dispatchGeofenceNotification,
  startBackgroundTask,
  stopBackgroundTask,
  syncBackgroundLocationConfig,
} from '../background/backgroundTask';
import batteryOptimizer from '../benchmark/batteryOptimizer';
import metricsLogger from '../benchmark/metricsLogger';
import { useTranslation } from '../../store/useSettingsStore';
import { colors, radius, spacing } from '../../theme/tokens';

const formatMeters = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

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
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [currentCoords, setCurrentCoords] = useState(null);
  const [loading, setLoading] = useState(true);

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

  // Dùng ref để tránh race condition / closure cũ trong hàm callback GPS
  const trackingStatusRef = useRef('IDLE');
  const lastPointRef = useRef(null);
  const totalDistanceRef = useRef(0);
  const mapRef = useRef(null);
  const locationSubscription = useRef(null);
  const timerRef = useRef(null);
  const isMountedRef = useRef(true);
  const diagnosticsWasOpenRef = useRef(false);

  // Đồng bộ UI badge khi trạng thái Geofence / DWELL thay đổi lúc chạy ngầm
  const syncUiFromMonitor = () => {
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
  };

  // Đồng bộ ref mỗi khi state trackingStatus thay đổi
  useEffect(() => {
    trackingStatusRef.current = trackingStatus;
  }, [trackingStatus]);

  // Hàm khởi động / khởi động lại trình theo dõi GPS theo cấu hình Pin
  const startGpsWatcher = async (config) => {
    if (locationSubscription.current) {
      locationSubscription.current.remove();
      locationSubscription.current = null;
    }

    const sub = await startWatchingLocation(
      (newCoords) => {
        if (!isMountedRef.current) return;
        handleIncomingLocation(newCoords);
      },
      {
        accuracy: config.accuracy,
        timeInterval: config.timeInterval,
        distanceFilter: config.distanceFilter,
      }
    );

    if (isMountedRef.current) {
      locationSubscription.current = sub;
    } else if (sub) {
      sub.remove();
    }
  };

  // 1. Khởi tạo vị trí ban đầu và bắt đầu lắng nghe GPS liên tục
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

      // Bắt đầu lắng nghe với cấu hình từ BatteryOptimizer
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
      if (locationSubscription.current) {
        locationSubscription.current.remove();
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, []);

  // Tạm nhường GPS watcher khi mở Modal Test Geofence để tránh chạy 2 listener song song
  useEffect(() => {
    if (showDiagnostics) {
      diagnosticsWasOpenRef.current = true;
      if (locationSubscription.current) {
        locationSubscription.current.remove();
        locationSubscription.current = null;
      }
    } else if (diagnosticsWasOpenRef.current) {
      diagnosticsWasOpenRef.current = false;
      syncUiFromMonitor();
      startGpsWatcher(batteryOptimizer.getCurrentConfig());
    }
  }, [showDiagnostics]);

  // 2. Bộ đếm thời gian (Timer) chạy khi đang RECORDING
  useEffect(() => {
    if (trackingStatus === 'RECORDING') {
      timerRef.current = setInterval(() => {
        setDuration((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [trackingStatus]);

  // 3. Xử lý toạ độ GPS mới nhận được từ điện thoại (Lọc nhiễu TRƯỚC khi xét Geofence)
  const handleIncomingLocation = (coords) => {
    setGpsUpdateCount((prev) => prev + 1);
    metricsLogger.recordGpsCall();

    // Cập nhật hiển thị toạ độ GPS thô để quan sát trên UI
    setCurrentCoords(coords);

    // GeofenceMonitor tự lọc accuracy > 45m, hysteresis +15m, đếm mẫu liên tiếp & DWELL
    const evaluation = updateGeofence(coords);
    if (evaluation?.ignored) {
      console.log(
        `[GPS Discard] Độ chính xác quá kém (±${coords.accuracy?.toFixed(1)}m > ${UIT_GEOFENCE.maxAccuracyMeters}m), bỏ qua cập nhật Geofence & Polyline.`
      );
      return;
    }

    // Chỉ xử lý vẽ Polyline và tính khoảng cách khi người dùng đã bấm BẮT ĐẦU
    if (trackingStatusRef.current !== 'RECORDING') return;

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

    // Bộ lọc chống rung GPS Drift: di chuyển >= 1.5m hoặc tốc độ > 0.4 m/s
    const isMoving = coords.speed != null && coords.speed > 0.4;
    if (deltaMeters >= 1.5 || isMoving) {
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

  // Cập nhật trạng thái Geofence (ENTER / DWELL / EXIT) qua GeofenceMonitor dùng chung
  const updateGeofence = (coords) => {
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
        dispatchGeofenceNotification(evaluation, {
          canPrompt: true,
          totalDistanceMeters: totalDistanceRef.current,
        }).catch((err) => console.warn('Không thể gửi thông báo vào vùng:', err.message));
      } else if (evaluation.event === 'DWELL') {
        setGeofenceEventLabel('DWELL');
        Vibration.vibrate([0, 200, 120, 200]);
        dispatchGeofenceNotification(evaluation, {
          canPrompt: true,
          totalDistanceMeters: totalDistanceRef.current,
        }).catch((err) => console.warn('Không thể gửi thông báo DWELL:', err.message));
      } else if (evaluation.event === 'EXIT') {
        setGeofenceEventLabel('EXIT');
        Vibration.vibrate(250);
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
  };

  // Nút chuyển đổi chế độ Tiết kiệm Pin (đồng bộ cả Foreground & Background Task)
  const handleToggleBatteryMode = () => {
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

  // Định vị lại camera bản đồ về vị trí hiện tại của người dùng
  const handleRecenter = () => {
    if (currentCoords && mapRef.current?.focusPoint) {
      mapRef.current.focusPoint(currentCoords.latitude, currentCoords.longitude, 16, 600);
    } else {
      Alert.alert(t('tracking.waitGpsTitle'), t('tracking.waitGpsBody'));
    }
  };

  // 4. Các nút điều khiển buổi chạy (Kết hợp Background Task & MetricsLogger)
  const handleStart = async () => {
    if (!currentCoords) {
      Alert.alert(t('tracking.waitGpsTitle'), t('tracking.waitGpsBody'));
      return;
    }

    const startPoint = {
      latitude: currentCoords.latitude,
      longitude: currentCoords.longitude,
    };
    lastPointRef.current = startPoint;
    totalDistanceRef.current = 0;

    setRouteSegments([[startPoint]]);
    setTotalDistance(0);
    setDuration(0);
    setGpsUpdateCount(0);
    setTrackingStatus('RECORDING');

    const currentConfig = batteryOptimizer.getCurrentConfig();
    await metricsLogger.startBenchmark(currentConfig.name);
    metricsLogger.recordPlottedPoint();

    // Kích hoạt Background Task & Native Geofencing để chạy ngầm khi bấm nút Home
    try {
      await startBackgroundTask(currentConfig);
    } catch (err) {
      console.log('[Background Info] Không thể bật tác vụ nền:', err.message);
    }
  };

  const handlePause = () => {
    // Ngắt điểm neo cũ để khi di chuyển lúc đang Pause sẽ không nối đường thẳng & cộng dồn quãng đường
    lastPointRef.current = null;
    setTrackingStatus('PAUSED');
  };

  const handleResume = () => {
    lastPointRef.current = null;
    setRouteSegments((prev) => (prev.length > 0 && prev[prev.length - 1].length === 0 ? prev : [...prev, []]));
    setTrackingStatus('RECORDING');
  };

  const handleFinish = async () => {
    try {
      await stopBackgroundTask();
    } catch (err) {
      console.log('[Background Info] Lỗi dừng tác vụ nền:', err.message);
    }

    const benchResult = await metricsLogger.stopBenchmark({
      showAlert: false,
      exportFile: false,
    });

    const totalPlottedPoints = routeSegments.reduce((sum, seg) => sum + seg.length, 0);
    const callsSummary = benchResult
      ? `${benchResult.totalCalls} GPS · ${benchResult.totalPlotted} pts · -${benchResult.finalDrop}%`
      : `${gpsUpdateCount} GPS · ${totalPlottedPoints} pts`;

    Alert.alert(
      t('tracking.summaryTitle'),
      t('tracking.summaryBody', {
        distance: (totalDistance / 1000).toFixed(2),
        time: formatTime(duration),
        pace: getPaceString(),
        calories: calculateCalories(),
        benchmark: callsSummary,
      }),
      [
        {
          text: t('tracking.resetRoute'),
          onPress: () => {
            setTrackingStatus('IDLE');
            setRouteSegments([]);
            setTotalDistance(0);
            setDuration(0);
            setGpsUpdateCount(0);
            totalDistanceRef.current = 0;
            lastPointRef.current = null;
          },
        },
        {
          text: t('tracking.keepRoute'),
          onPress: () => setTrackingStatus('IDLE'),
        },
      ]
    );
  };

  // Nút xem / xuất Snapshot Benchmark lũy kế mà KHÔNG làm reset bộ đếm
  const handleQuickBenchmarkSnapshot = async () => {
    if (metricsLogger.isLogging) {
      await metricsLogger.captureLiveSnapshot({ showAlert: true, exportFile: true });
    } else {
      Alert.alert(t('tracking.benchmark'), t('tracking.benchmarkIdle', { mode: gpsMode }));
    }
  };

  // 5. Định dạng chỉ số
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    if (hrs > 0) {
      return `${hrs.toString().padStart(2, '0')}:${remMins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const getPaceString = () => {
    const distanceKm = totalDistance / 1000;
    if (distanceKm < 0.02 || duration < 5) return "--'--\"";
    const paceSecondsPerKm = duration / distanceKm;
    if (!isFinite(paceSecondsPerKm) || paceSecondsPerKm > 3600) return "--'--\"";
    const pMins = Math.floor(paceSecondsPerKm / 60);
    const pSecs = Math.floor(paceSecondsPerKm % 60);
    return `${pMins}'${pSecs.toString().padStart(2, '0')}"`;
  };

  const calculateCalories = () => {
    const distanceKm = totalDistance / 1000;
    return Math.round(distanceKm * 65 * 1.036);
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

  const isIdle = trackingStatus === 'IDLE';
  const isPowerSaving = gpsMode === 'BALANCED_POWER';
  const startCoord = routeSegments[0]?.[0] || null;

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

      {/* Thanh trên: trạng thái Geofence + chế độ GPS */}
      <View style={[styles.topBar, { top: insets.top + spacing.sm }]} pointerEvents="box-none">
        <View style={styles.chip}>
          <View
            style={[
              styles.dot,
              { backgroundColor: isInGeofence ? colors.secondary : colors.textMuted },
            ]}
          />
          <Text style={styles.chipText} numberOfLines={1}>
            {isInGeofence ? t('tracking.insideZone') : t('tracking.outsideZone')}
            {isInGeofence && geofenceEventLabel === 'DWELL' ? ` · ${t('tracking.dwelling')}` : ''}
          </Text>
          {distanceToUit != null ? (
            <Text style={styles.chipMuted}>{formatMeters(distanceToUit)}</Text>
          ) : null}
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={isPowerSaving ? t('tracking.modeSaver') : t('tracking.modeHigh')}
          style={[styles.chip, styles.modeChip]}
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
          <View style={styles.sheetHeader}>
            <View style={styles.inlineRow}>
              <View style={[styles.dot, { backgroundColor: statusColor }]} />
              <Text style={styles.statusText}>{statusLabel}</Text>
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
            <Metric label={t('tracking.time')} value={formatTime(duration)} />
            <View style={styles.metricDivider} />
            <Metric label={t('tracking.pace')} value={getPaceString()} />
            <View style={styles.metricDivider} />
            <Metric
              label={t('tracking.speed')}
              value={`${((currentCoords?.speed || 0) * 3.6).toFixed(1)} km/h`}
            />
            <View style={styles.metricDivider} />
            <Metric label={t('tracking.calories')} value={`${calculateCalories()} kcal`} />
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
                style={[styles.btn, styles.btnFlex, styles.btnFinish]}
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
    alignItems: 'center',
    gap: spacing.sm,
  },
  chip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    ...shadow,
  },
  modeChip: { marginLeft: 'auto', flexShrink: 0 },
  chipText: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: colors.text },
  chipMuted: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  dot: { width: 8, height: 8, borderRadius: 4 },

  bottomArea: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
  },
  fabColumn: { alignSelf: 'flex-end', gap: spacing.sm, marginBottom: spacing.md },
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
    gap: spacing.md,
    ...shadow,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  statusText: { fontSize: 13, fontWeight: '700', color: colors.text },
  statusMuted: { fontSize: 13, color: colors.textSecondary },
  gpsText: { fontSize: 12, fontWeight: '600' },

  distanceRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 6 },
  distanceValue: {
    fontSize: 52,
    fontWeight: '800',
    color: colors.text,
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  distanceUnit: { fontSize: 18, fontWeight: '600', color: colors.textSecondary },

  metricsRow: { flexDirection: 'row', alignItems: 'center' },
  metric: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  metricValue: {
    fontSize: 17,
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
  btnText: { fontSize: 16, fontWeight: '700' },
  btnTextLight: { fontSize: 16, fontWeight: '700', color: colors.onPrimary },
});
