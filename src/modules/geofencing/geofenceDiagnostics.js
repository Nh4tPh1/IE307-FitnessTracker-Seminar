
import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  Button,
  ScrollView,
  StyleSheet,
} from 'react-native';

import { startWatchingLocation } from '../gps/LocationService';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import {
  checkGeofence,
  detectGeofenceEntry,
} from './geofenceEngine';
import { calculateDistance } from './geoFenceHelper';

export default function GeofenceDiagnostics() {
  const [running, setRunning] = useState(false);
  const [stationaryMode, setStationaryMode] = useState(false);
  const [logs, setLogs] = useState([]);
  const [report, setReport] = useState(null);
  const [currentInfo, setCurrentInfo] = useState(null);

  const subscription = useRef(null);
  const data = useRef(null);

  // Khởi tạo dữ liệu kiểm thử
  const resetData = () => {
    data.current = {
      samples: 0,
      previous: null,
      entries: [],
      exits: [],
      stateChanges: 0,
      anchor: null,
      maxDrift: 0,
      accuracies: [],
    };
  };

  // Ghi nhận sự kiện
  const addLog = (message) => {
    const time = new Date().toLocaleTimeString();

    setLogs((oldLogs) =>
      [`[${time}] ${message}`, ...oldLogs].slice(0, 50)
    );
  };

  // Xử lý một tọa độ GPS
  const processLocation = (coords) => {
    if (!data.current) return;

    const now = Date.now();
    const { latitude, longitude, accuracy } = coords;

    const result = checkGeofence(
      { latitude, longitude },
      UIT_GEOFENCE
    );

    const current = {
      time: now,
      distance: result.distance,
      isInside: result.isInside,
      latitude,
      longitude,
    };

    const d = data.current;
    d.samples++;

    if (Number.isFinite(accuracy)) {
      d.accuracies.push(accuracy);
    }

    // Kiểm tra thời điểm chuyển trạng thái Geofence
    if (d.previous) {
      const previous = d.previous;

      if (previous.isInside !== current.isInside) {
        d.stateChanges++;

        // Ước lượng thời điểm cắt qua bán kính
        const difference =
          current.distance - previous.distance;

        let crossingTime = now;

        if (difference !== 0) {
          const ratio =
            (UIT_GEOFENCE.radius - previous.distance) /
            difference;

          const clampedRatio = Math.max(0, Math.min(1, ratio));

          crossingTime =
            previous.time +
            clampedRatio * (now - previous.time);
        }

        const latency = Math.max(0, now - crossingTime);

        if (
          detectGeofenceEntry(
            previous.isInside,
            current.isInside
          )
        ) {
          d.entries.push({ crossingTime, latency });
          addLog(`ĐI VÀO Geofence - Độ trễ: ${latency.toFixed(0)} ms`);
        } else {
          d.exits.push({ crossingTime, latency });
          addLog(`ĐI RA Geofence - Độ trễ: ${latency.toFixed(0)} ms`);
        }
      }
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
      distance: result.distance,
      status: result.status,
      accuracy,
      latitude,
      longitude,
      maxDrift: d.maxDrift,
      samples: d.samples,
    });
  };

  // Bắt đầu kiểm thử
  const startTest = async () => {
    if (subscription.current) return;

    resetData();
    setLogs([]);
    setReport(null);
    setCurrentInfo(null);

    const gpsSubscription = await startWatchingLocation(
      processLocation,
      1
    );

    if (!gpsSubscription) {
      addLog('Không thể khởi động GPS. Hãy kiểm tra quyền vị trí.');
      return;
    }

    subscription.current = gpsSubscription;
    setRunning(true);
    addLog('Bắt đầu kiểm thử Geofence.');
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
      entries: d.entries.length,
      exits: d.exits.length,
      stateChanges: d.stateChanges,
      averageLatency,
      averageAccuracy,
      maxDrift: d.maxDrift,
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
    <ScrollView style={styles.container}>
      <Text style={styles.title}>Geofence Diagnostics</Text>

      <Text>Bán kính: {UIT_GEOFENCE.radius} m</Text>

      <View style={styles.buttons}>
        <Button
          title={running ? 'Đang kiểm thử...' : 'Bắt đầu'}
          onPress={startTest}
          disabled={running}
        />

        <Button
          title="Dừng kiểm thử"
          onPress={stopTest}
          disabled={!running}
        />
      </View>

      <Button
        title={
          stationaryMode
            ? 'Tắt kiểm tra GPS Drift'
            : 'Bật kiểm tra GPS Drift'
        }
        onPress={() => {
          setStationaryMode((old) => !old);

          if (data.current) {
            data.current.anchor = null;
            data.current.maxDrift = 0;
          }
        }}
        disabled={!running}
      />

      {currentInfo && (
        <View style={styles.section}>
          <Text style={styles.heading}>GPS hiện tại</Text>
          <Text>Trạng thái: {currentInfo.status}</Text>
          <Text>Khoảng cách: {currentInfo.distance.toFixed(2)} m</Text>
          <Text>Độ chính xác GPS: {currentInfo.accuracy ?? 'N/A'} m</Text>
          <Text>
            Tọa độ: {currentInfo.latitude.toFixed(6)},{' '}
            {currentInfo.longitude.toFixed(6)}
          </Text>
          <Text>Số mẫu GPS: {currentInfo.samples}</Text>
          <Text>GPS Drift lớn nhất: {currentInfo.maxDrift.toFixed(2)} m</Text>
        </View>
      )}

      {report && (
        <View style={styles.section}>
          <Text style={styles.heading}>Báo cáo kiểm thử</Text>
          <Text>Số mẫu GPS: {report.samples}</Text>
          <Text>Số lần đi vào: {report.entries}</Text>
          <Text>Số lần đi ra: {report.exits}</Text>
          <Text>Số lần đổi trạng thái: {report.stateChanges}</Text>
          <Text>
            Độ trễ phát hiện trung bình:{' '}
            {report.averageLatency.toFixed(2)} ms
          </Text>
          <Text>
            Độ chính xác GPS trung bình:{' '}
            {report.averageAccuracy.toFixed(2)} m
          </Text>
          <Text>
            GPS Drift lớn nhất: {report.maxDrift.toFixed(2)} m
          </Text>
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.heading}>Nhật ký sự kiện</Text>

        {logs.map((log, index) => (
          <Text key={index} style={styles.log}>
            {log}
          </Text>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    backgroundColor: '#fff',
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 16,
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginVertical: 12,
  },
  section: {
    marginTop: 20,
    padding: 12,
    backgroundColor: '#f1f1f1',
    borderRadius: 8,
  },
  heading: {
    fontSize: 17,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  log: {
    fontSize: 13,
    marginBottom: 5,
  },
});
