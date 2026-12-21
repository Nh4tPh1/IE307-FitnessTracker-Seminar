import React, { useState, useRef, useEffect } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, Switch } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { getDistance } from 'geolib';

import { startWatchingLocation } from '../gps/LocationService';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { GeofenceMonitor } from './geofenceEngine';
import { calculateDistance } from './geoFenceHelper';
import { colors, radius, spacing } from '../../theme/tokens';

const LOG_ICONS = {
  ENTER: { name: 'log-in-outline', color: colors.secondary },
  EXIT: { name: 'log-out-outline', color: colors.danger },
  DWELL: { name: 'time-outline', color: colors.primary },
  NOISE: { name: 'warning-outline', color: colors.warning },
  INFO: { name: 'information-circle-outline', color: colors.textMuted },
};

export default function GeofenceDiagnostics({ onClose = null }) {
  const [running, setRunning] = useState(false);
  const [stationaryMode, setStationaryMode] = useState(false);
  const stationaryRef = useRef(false);
  const [logs, setLogs] = useState([]);
  const [report, setReport] = useState(null);
  const [currentInfo, setCurrentInfo] = useState(null);

  const subscription = useRef(null);
  const data = useRef(null);
  const monitorRef = useRef(new GeofenceMonitor(UIT_GEOFENCE));

  // Khởi tạo dữ liệu kiểm thử
  const resetData = () => {
    monitorRef.current = new GeofenceMonitor(UIT_GEOFENCE);
    data.current = {
      samples: 0,
      ignoredSamples: 0,
      previous: null,
      entries: [],
      exits: [],
      dwells: [],
      stateChanges: 0,
      anchor: null,
      maxDrift: 0,
      accuracies: [],
      maxCrossCheckDiff: 0,
    };
  };

  // Ghi nhận sự kiện
  const addLog = (message, type = 'INFO') => {
    const time = new Date().toLocaleTimeString('vi-VN', { hour12: false });
    setLogs((oldLogs) => [{ id: `${Date.now()}-${Math.random()}`, time, type, message }, ...oldLogs].slice(0, 60));
  };

  // Xử lý một tọa độ GPS
  const processLocation = (coords) => {
    if (!data.current) return;

    const now = Date.now();
    const { latitude, longitude, accuracy } = coords;
    const d = data.current;
    d.samples++;

    if (Number.isFinite(accuracy)) {
      d.accuracies.push(accuracy);
    }

    const evaluation = monitorRef.current.evaluate({ latitude, longitude, accuracy }, now);

    if (evaluation.ignored) {
      d.ignoredSamples++;
      addLog(`Bỏ qua mẫu nhiễu (±${accuracy?.toFixed(1)} m > ${UIT_GEOFENCE.maxAccuracyMeters} m)`, 'NOISE');
      setCurrentInfo((prev) =>
        prev
          ? {
              ...prev,
              accuracy,
              ignoredSamples: d.ignoredSamples,
              samples: d.samples,
            }
          : null
      );
      return;
    }

    // Kiểm chứng chéo công thức Haversine tự viết với thư viện geolib
    const haversineDist = calculateDistance(
      latitude,
      longitude,
      UIT_GEOFENCE.latitude,
      UIT_GEOFENCE.longitude
    );
    const geolibDist = getDistance(
      { latitude, longitude },
      { latitude: UIT_GEOFENCE.latitude, longitude: UIT_GEOFENCE.longitude }
    );
    const crossCheckDiff = Math.abs(haversineDist - geolibDist);
    d.maxCrossCheckDiff = Math.max(d.maxCrossCheckDiff, crossCheckDiff);

    const current = {
      time: now,
      distance: evaluation.distance,
      isInside: evaluation.confirmedInside,
      latitude,
      longitude,
    };

    // Theo dõi các sự kiện ENTER / EXIT / DWELL từ GeofenceMonitor (đã có hysteresis & confirmSamples)
    if (evaluation.event === 'ENTER' || evaluation.event === 'EXIT') {
      d.stateChanges++;
      const previous = d.previous;
      let crossingTime = now;

      if (previous) {
        const threshold =
          evaluation.event === 'EXIT'
            ? UIT_GEOFENCE.radius + UIT_GEOFENCE.hysteresisMeters
            : UIT_GEOFENCE.radius;
        const difference = current.distance - previous.distance;
        if (difference !== 0) {
          const ratio = (threshold - previous.distance) / difference;
          const clampedRatio = Math.max(0, Math.min(1, ratio));
          crossingTime = previous.time + clampedRatio * (now - previous.time);
        }
      }

      const latency = Math.max(0, now - crossingTime);

      if (evaluation.event === 'ENTER') {
        d.entries.push({ crossingTime, latency });
        addLog(`ENTER · độ trễ ${latency.toFixed(0)} ms`, 'ENTER');
      } else {
        d.exits.push({ crossingTime, latency });
        addLog(`EXIT · độ trễ ${latency.toFixed(0)} ms`, 'EXIT');
      }
    } else if (evaluation.event === 'DWELL') {
      const dwellSecs = Math.round(evaluation.dwellDurationMs / 1000);
      d.dwells.push({ time: now, dwellDurationMs: evaluation.dwellDurationMs });
      addLog(`DWELL · trong vùng ${dwellSecs} giây`, 'DWELL');
    }

    d.previous = current;

    // Kiểm tra GPS Drift khi thiết bị đứng yên
    if (stationaryRef.current) {
      if (!d.anchor) {
        d.anchor = { latitude, longitude };
        addLog('Đã đặt tọa độ gốc để đo GPS Drift');
      } else {
        const drift = calculateDistance(
          d.anchor.latitude,
          d.anchor.longitude,
          latitude,
          longitude
        );

        d.maxDrift = Math.max(d.maxDrift, drift);
      }
    } else {
      d.anchor = null;
    }

    setCurrentInfo({
      distance: evaluation.distance,
      geolibDistance: geolibDist,
      crossCheckDiff,
      status: evaluation.status,
      inBufferZone: evaluation.inBufferZone,
      dwellSeconds: Math.round(evaluation.dwellDurationMs / 1000),
      accuracy,
      latitude,
      longitude,
      maxDrift: d.maxDrift,
      samples: d.samples,
      ignoredSamples: d.ignoredSamples,
    });
  };

  // Bắt đầu kiểm thử
  const startTest = async () => {
    if (subscription.current) return;

    resetData();
    setLogs([]);
    setReport(null);
    setCurrentInfo(null);

    stationaryRef.current = false;
    setStationaryMode(false);

    // Truyền object cấu hình chuẩn cho LocationService.startWatchingLocation
    const gpsSubscription = await startWatchingLocation(processLocation, {
      accuracy: Location.Accuracy.High,
      timeInterval: 1000,
      distanceFilter: 0,
    });

    if (!gpsSubscription) {
      addLog('Không thể khởi động GPS. Hãy kiểm tra quyền vị trí.');
      return;
    }

    subscription.current = gpsSubscription;
    setRunning(true);
    addLog('Bắt đầu kiểm thử (1 mẫu/giây)');
  };

  // Dừng kiểm thử và tổng hợp kết quả
  const stopTest = () => {
    if (subscription.current) {
      subscription.current.remove();
      subscription.current = null;
    }

    setRunning(false);

    const d = data.current;
    if (!d) return;

    const allEvents = [...d.entries, ...d.exits];
    const averageLatency = allEvents.length
      ? allEvents.reduce((sum, event) => sum + event.latency, 0) /
        allEvents.length
      : 0;

    const averageAccuracy = d.accuracies.length
      ? d.accuracies.reduce((sum, value) => sum + value, 0) /
        d.accuracies.length
      : 0;

    const result = {
      samples: d.samples,
      ignoredSamples: d.ignoredSamples,
      entries: d.entries.length,
      exits: d.exits.length,
      dwells: d.dwells.length,
      stateChanges: d.stateChanges,
      averageLatency,
      averageAccuracy,
      maxDrift: d.maxDrift,
      maxCrossCheckDiff: d.maxCrossCheckDiff,
    };

    setReport(result);
    addLog('Đã dừng kiểm thử và tạo báo cáo');
  };

  // Dọn dẹp GPS khi rời màn hình
  useEffect(() => {
    return () => {
      if (subscription.current) {
        subscription.current.remove();
        subscription.current = null;
      }
    };
  }, []);

  const toggleDrift = (enabled) => {
    stationaryRef.current = enabled;
    setStationaryMode(enabled);
    if (data.current) {
      data.current.anchor = null;
      data.current.maxDrift = 0;
    }
  };

  const statusTone =
    currentInfo?.status === 'INSIDE'
      ? { bg: colors.secondaryLight, fg: colors.secondary, label: 'Trong vùng' }
      : currentInfo?.inBufferZone
      ? { bg: colors.warningLight, fg: colors.warningDark, label: 'Vùng đệm' }
      : { bg: colors.surfaceMuted, fg: colors.textSecondary, label: 'Ngoài vùng' };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        {typeof onClose === 'function' && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Quay lại bản đồ"
            style={styles.backBtn}
            onPress={onClose}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
        )}
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={1}>
            Geofence Diagnostics
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {UIT_GEOFENCE.name}
          </Text>
        </View>
      </View>

      <View style={styles.chips}>
        {[
          `R ${UIT_GEOFENCE.radius} m`,
          `Hysteresis +${UIT_GEOFENCE.hysteresisMeters} m`,
          `Lọc > ${UIT_GEOFENCE.maxAccuracyMeters} m`,
          `Xác nhận ${UIT_GEOFENCE.confirmSamples} mẫu`,
          `DWELL ${UIT_GEOFENCE.dwellTimeMs / 1000} s`,
        ].map((label) => (
          <View key={label} style={styles.chip}>
            <Text style={styles.chipText}>{label}</Text>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        {running ? (
          <View style={styles.runningRow}>
            <View style={styles.liveDot} />
            <Text style={styles.runningText} numberOfLines={1}>
              Đang ghi · {currentInfo?.samples ?? 0} mẫu
            </Text>
            <TouchableOpacity accessibilityRole="button" style={[styles.btn, styles.btnDanger]} onPress={stopTest}>
              <Ionicons name="stop" size={16} color={colors.onPrimary} />
              <Text style={styles.btnText}>Dừng</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity accessibilityRole="button" style={[styles.btn, styles.btnPrimary]} onPress={startTest}>
            <Ionicons name="play" size={16} color={colors.onPrimary} />
            <Text style={styles.btnText}>{report ? 'Kiểm thử lại' : 'Bắt đầu kiểm thử'}</Text>
          </TouchableOpacity>
        )}

        <View style={styles.divider} />

        <View style={styles.toggleRow}>
          <Ionicons name="locate-outline" size={20} color={running ? colors.primary : colors.textMuted} />
          <View style={styles.toggleText}>
            <Text style={[styles.toggleTitle, !running && styles.muted]}>Đo GPS Drift</Text>
            <Text style={styles.toggleHint}>Bật khi đặt máy đứng yên</Text>
          </View>
          <Switch
            accessibilityLabel="Đo GPS Drift"
            value={stationaryMode}
            onValueChange={toggleDrift}
            disabled={!running}
            trackColor={{ true: colors.primary, false: colors.border }}
          />
        </View>
      </View>

      {currentInfo && (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>GPS hiện tại</Text>
            <View style={[styles.badge, { backgroundColor: statusTone.bg }]}>
              <Text style={[styles.badgeText, { color: statusTone.fg }]}>{statusTone.label}</Text>
            </View>
          </View>
          <Row label="Khoảng cách (Haversine)" value={`${currentInfo.distance?.toFixed(2)} m`} />
          <Row label="Khoảng cách (geolib)" value={`${currentInfo.geolibDistance} m`} />
          <Row label="Sai lệch Haversine / geolib" value={`${currentInfo.crossCheckDiff.toFixed(2)} m`} />
          <Row
            label="Độ chính xác"
            value={currentInfo.accuracy != null ? `±${currentInfo.accuracy.toFixed(1)} m` : '—'}
          />
          <Row label="Thời gian trong vùng" value={`${currentInfo.dwellSeconds} s`} />
          <Row label="Mẫu nhận / bỏ qua" value={`${currentInfo.samples} / ${currentInfo.ignoredSamples}`} />
          <Row label="GPS Drift lớn nhất" value={`${currentInfo.maxDrift.toFixed(2)} m`} />
          <Text style={styles.coords}>
            {currentInfo.latitude.toFixed(6)}, {currentInfo.longitude.toFixed(6)}
          </Text>
        </View>
      )}

      {report && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Báo cáo kiểm thử</Text>
          <View style={styles.tiles}>
            {[
              ['ENTER', report.entries],
              ['DWELL', report.dwells],
              ['EXIT', report.exits],
            ].map(([label, count]) => (
              <View key={label} style={styles.tile}>
                <Ionicons name={LOG_ICONS[label].name} size={18} color={LOG_ICONS[label].color} />
                <Text style={styles.tileValue}>{count}</Text>
                <Text style={styles.tileLabel}>{label}</Text>
              </View>
            ))}
          </View>
          <Row label="Độ trễ phát hiện TB" value={`${(report.averageLatency / 1000).toFixed(2)} s`} />
          <Row label="Độ chính xác GPS TB" value={`${report.averageAccuracy.toFixed(2)} m`} />
          <Row label="Sai lệch Haversine / geolib tối đa" value={`${report.maxCrossCheckDiff.toFixed(2)} m`} />
          <Row label="GPS Drift lớn nhất" value={`${report.maxDrift.toFixed(2)} m`} />
          <Row label="Tổng mẫu / đã lọc nhiễu" value={`${report.samples} / ${report.ignoredSamples}`} />
          <Row label="Số lần đổi trạng thái" value={String(report.stateChanges)} />
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Nhật ký sự kiện</Text>
        {logs.length === 0 ? (
          <Text style={styles.emptyLog}>Chưa có sự kiện. Bấm “Bắt đầu kiểm thử”.</Text>
        ) : (
          logs.map((log) => (
            <View key={log.id} style={styles.logRow}>
              <Ionicons name={LOG_ICONS[log.type].name} size={16} color={LOG_ICONS[log.type].color} />
              <Text style={styles.logTime}>{log.time}</Text>
              <Text style={styles.logText}>{log.message}</Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

function Row({ label, value }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const tabular = { fontVariant: ['tabular-nums'] };

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1 },
  title: { fontSize: 20, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.primaryLight,
  },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.primaryDark },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  cardTitle: { fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: spacing.xs },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
  },
  btnPrimary: { backgroundColor: colors.primary },
  btnDanger: { backgroundColor: colors.danger },
  btnText: { color: colors.onPrimary, fontWeight: '700', fontSize: 14 },
  runningRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  runningText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text, ...tabular },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.md },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  toggleText: { flex: 1 },
  toggleTitle: { fontSize: 14, fontWeight: '600', color: colors.text },
  toggleHint: { fontSize: 12, color: colors.textMuted },
  muted: { color: colors.textMuted },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.full },
  badgeText: { fontSize: 12, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceMuted,
  },
  rowLabel: { flex: 1, fontSize: 13, color: colors.textSecondary },
  rowValue: { fontSize: 13, fontWeight: '700', color: colors.text, ...tabular },
  coords: { marginTop: spacing.sm, fontSize: 12, color: colors.textMuted, ...tabular },
  tiles: { flexDirection: 'row', gap: spacing.sm, marginVertical: spacing.sm },
  tile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.background,
  },
  tileValue: { fontSize: 20, fontWeight: '700', color: colors.text, marginTop: 2, ...tabular },
  tileLabel: { fontSize: 11, fontWeight: '600', color: colors.textSecondary },
  emptyLog: { fontSize: 13, color: colors.textMuted },
  logRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: 4 },
  logTime: { fontSize: 12, color: colors.textMuted, ...tabular },
  logText: { flex: 1, fontSize: 13, color: colors.text },
});
