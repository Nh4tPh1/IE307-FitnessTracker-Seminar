import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Platform,
  StatusBar,
} from 'react-native';
import * as Location from 'expo-location';
import { getDistance } from 'geolib';

import { startWatchingLocation } from '../gps/LocationService';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { GeofenceMonitor } from './geofenceEngine';
import { calculateDistance } from './geoFenceHelper';

export default function GeofenceDiagnostics({ onClose = null }) {
  const [running, setRunning] = useState(false);
  const [stationaryMode, setStationaryMode] = useState(false);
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
  const addLog = (message) => {
    const time = new Date().toLocaleTimeString();

    setLogs((oldLogs) =>
      [`[${time}] ${message}`, ...oldLogs].slice(0, 60)
    );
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
      addLog(`BỎ QUA mẫu nhiễu (accuracy = ±${accuracy?.toFixed(1)}m > ${UIT_GEOFENCE.maxAccuracyMeters}m)`);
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
        addLog(`ĐI VÀO Geofence (ENTER) - Độ trễ: ${latency.toFixed(0)} ms`);
      } else {
        d.exits.push({ crossingTime, latency });
        addLog(`ĐI RA Geofence (EXIT) - Độ trễ: ${latency.toFixed(0)} ms`);
      }
    } else if (evaluation.event === 'DWELL') {
      const dwellSecs = Math.round(evaluation.dwellDurationMs / 1000);
      d.dwells.push({ time: now, dwellDurationMs: evaluation.dwellDurationMs });
      addLog(`LƯU TRÚ Geofence (DWELL) - Ở trong vùng ${dwellSecs} giây`);
    }

    d.previous = current;

    // Kiểm tra GPS Drift khi thiết bị đứng yên
    if (stationaryMode) {
      if (!d.anchor) {
        d.anchor = { latitude, longitude };
        addLog('Đã thiết lập tọa độ gốc kiểm tra GPS Drift.');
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
    addLog('Bắt đầu kiểm thử Geofence (1s/mẫu, lọc ±45m, Hysteresis +15m, DWELL 30s).');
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
    addLog('Đã dừng kiểm thử và tạo báo cáo.');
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

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.contentContainer}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>🧪 Geofence Diagnostics</Text>
        {typeof onClose === 'function' && (
          <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
            <Text style={styles.closeBtnText}>← Quay lại Bản đồ</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.configCard}>
        <Text style={styles.configText}>
          Vùng: {UIT_GEOFENCE.name} ({UIT_GEOFENCE.radius}m)
        </Text>
        <Text style={styles.configSubText}>
          Vùng đệm Hysteresis: +{UIT_GEOFENCE.hysteresisMeters}m | Lọc nhiễu: &gt;
          {UIT_GEOFENCE.maxAccuracyMeters}m | Xác nhận: {UIT_GEOFENCE.confirmSamples} mẫu | DWELL:{' '}
          {UIT_GEOFENCE.dwellTimeMs / 1000}s
        </Text>
      </View>

      <View style={styles.buttons}>
        <TouchableOpacity
          style={[styles.actionBtn, running ? styles.btnDisabled : styles.btnPrimary]}
          onPress={startTest}
          disabled={running}
        >
          <Text style={styles.actionBtnText}>
            {running ? '⏳ Đang kiểm thử...' : '▶ Bắt đầu'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionBtn, !running ? styles.btnDisabled : styles.btnDanger]}
          onPress={stopTest}
          disabled={!running}
        >
          <Text style={styles.actionBtnText}>⏹ Dừng kiểm thử</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[
          styles.actionBtn,
          !running ? styles.btnDisabled : stationaryMode ? styles.btnWarning : styles.btnSecondary,
        ]}
        onPress={() => {
          setStationaryMode((old) => !old);

          if (data.current) {
            data.current.anchor = null;
            data.current.maxDrift = 0;
          }
        }}
        disabled={!running}
      >
        <Text style={styles.actionBtnText}>
          {stationaryMode ? '📍 Tắt kiểm tra GPS Drift' : '📍 Bật kiểm tra GPS Drift'}
        </Text>
      </TouchableOpacity>

      {currentInfo && (
        <View style={styles.section}>
          <Text style={styles.heading}>GPS hiện tại & Đối chiếu Geolib</Text>
          <Text>
            Trạng thái: {currentInfo.status}
            {currentInfo.inBufferZone ? ' (Trong vùng đệm Hysteresis)' : ''}
          </Text>
          <Text>Thời gian lưu trú (DWELL): {currentInfo.dwellSeconds} giây</Text>
          <Text>Khoảng cách (Haversine): {currentInfo.distance?.toFixed(2)} m</Text>
          <Text>Khoảng cách (geolib): {currentInfo.geolibDistance} m</Text>
          <Text>Sai lệch Haversine vs geolib: {currentInfo.crossCheckDiff.toFixed(2)} m</Text>
          <Text>
            Độ chính xác GPS:{' '}
            {currentInfo.accuracy != null ? `±${currentInfo.accuracy.toFixed(1)} m` : 'N/A'}
          </Text>
          <Text>
            Tọa độ: {currentInfo.latitude.toFixed(6)}, {currentInfo.longitude.toFixed(6)}
          </Text>
          <Text>
            Mẫu nhận / Bỏ qua (nhiễu): {currentInfo.samples} / {currentInfo.ignoredSamples}
          </Text>
          <Text>GPS Drift lớn nhất: {currentInfo.maxDrift.toFixed(2)} m</Text>
        </View>
      )}

      {report && (
        <View style={styles.section}>
          <Text style={styles.heading}>Báo cáo kiểm thử tổng hợp</Text>
          <Text>Tổng số mẫu GPS: {report.samples} (Đã lọc nhiễu: {report.ignoredSamples})</Text>
          <Text>Số lần đi vào (ENTER): {report.entries}</Text>
          <Text>Số lần lưu trú (DWELL): {report.dwells}</Text>
          <Text>Số lần đi ra (EXIT): {report.exits}</Text>
          <Text>Số lần đổi trạng thái: {report.stateChanges}</Text>
          <Text>Độ trễ phát hiện trung bình: {report.averageLatency.toFixed(2)} ms</Text>
          <Text>Độ chính xác GPS trung bình: {report.averageAccuracy.toFixed(2)} m</Text>
          <Text>Sai lệch tối đa Haversine vs geolib: {report.maxCrossCheckDiff.toFixed(2)} m</Text>
          <Text>GPS Drift lớn nhất: {report.maxDrift.toFixed(2)} m</Text>
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.heading}>Nhật ký sự kiện</Text>
        {logs.length === 0 ? (
          <Text style={styles.emptyLog}>Chưa có sự kiện nào. Nhấn &ldquo;Bắt đầu&rdquo; để kiểm thử.</Text>
        ) : (
          logs.map((log, index) => (
            <Text key={index} style={styles.log}>
              {log}
            </Text>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  contentContainer: {
    padding: 16,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 12 : 16,
    paddingBottom: 40,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#003366',
  },
  closeBtn: {
    backgroundColor: '#E9ECEF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  closeBtnText: {
    color: '#003366',
    fontWeight: '700',
    fontSize: 13,
  },
  configCard: {
    backgroundColor: '#EBF3FA',
    padding: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  configText: {
    fontWeight: '700',
    color: '#003366',
    marginBottom: 4,
  },
  configSubText: {
    fontSize: 12,
    color: '#355070',
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 10,
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnPrimary: {
    backgroundColor: '#0066CC',
  },
  btnSecondary: {
    backgroundColor: '#17A2B8',
  },
  btnWarning: {
    backgroundColor: '#E67E22',
  },
  btnDanger: {
    backgroundColor: '#D9534F',
  },
  btnDisabled: {
    backgroundColor: '#BDBDBD',
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  section: {
    marginTop: 16,
    padding: 12,
    backgroundColor: '#F5F7FA',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E3E8EF',
  },
  heading: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#003366',
    marginBottom: 8,
  },
  log: {
    fontSize: 12.5,
    color: '#222',
    marginBottom: 5,
  },
  emptyLog: {
    fontSize: 13,
    color: '#666',
    fontStyle: 'italic',
  },
});
