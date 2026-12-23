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
import { useTranslation } from '../../store/useSettingsStore';

export default function GeofenceDiagnostics({ onClose = null }) {
  const { t } = useTranslation();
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
      addLog(
        t('diagnostics.logIgnored', {
          acc: accuracy?.toFixed(1) ?? 'N/A',
          max: UIT_GEOFENCE.maxAccuracyMeters,
        })
      );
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
        addLog(t('diagnostics.logEntered', { latency: latency.toFixed(0) }));
      } else {
        d.exits.push({ crossingTime, latency });
        addLog(t('diagnostics.logExited', { latency: latency.toFixed(0) }));
      }
    } else if (evaluation.event === 'DWELL') {
      const dwellSecs = Math.round(evaluation.dwellDurationMs / 1000);
      d.dwells.push({ time: now, dwellDurationMs: evaluation.dwellDurationMs });
      addLog(t('diagnostics.logDwell', { seconds: dwellSecs }));
    }

    d.previous = current;

    // Kiểm tra GPS Drift khi thiết bị đứng yên
    if (stationaryMode) {
      if (!d.anchor) {
        d.anchor = { latitude, longitude };
        addLog(t('diagnostics.logDriftAnchor'));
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
      distanceInterval: 0,
    });

    if (!gpsSubscription) {
      addLog(t('diagnostics.logNoGps'));
      return;
    }

    subscription.current = gpsSubscription;
    setRunning(true);
    addLog(t('diagnostics.logStarted'));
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
    addLog(t('diagnostics.logStopped'));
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
        <Text style={styles.title}>{t('diagnostics.title')}</Text>
        {typeof onClose === 'function' && (
          <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
            <Text style={styles.closeBtnText}>{t('diagnostics.backToMap')}</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.configCard}>
        <Text style={styles.configText}>
          {t('diagnostics.zoneSummary', { name: UIT_GEOFENCE.name, radius: UIT_GEOFENCE.radius })}
        </Text>
        <Text style={styles.configSubText}>
          {t('diagnostics.configSummary', {
            hysteresis: UIT_GEOFENCE.hysteresisMeters,
            maxAcc: UIT_GEOFENCE.maxAccuracyMeters,
            samples: UIT_GEOFENCE.confirmSamples,
            dwell: UIT_GEOFENCE.dwellTimeMs / 1000,
          })}
        </Text>
      </View>

      <View style={styles.buttons}>
        <TouchableOpacity
          style={[styles.actionBtn, running ? styles.btnDisabled : styles.btnPrimary]}
          onPress={startTest}
          disabled={running}
        >
          <Text style={styles.actionBtnText}>
            {running ? t('diagnostics.running') : t('diagnostics.start')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionBtn, !running ? styles.btnDisabled : styles.btnDanger]}
          onPress={stopTest}
          disabled={!running}
        >
          <Text style={styles.actionBtnText}>{t('diagnostics.stop')}</Text>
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
          {stationaryMode ? t('diagnostics.driftOn') : t('diagnostics.driftOff')}
        </Text>
      </TouchableOpacity>

      {currentInfo && (
        <View style={styles.section}>
          <Text style={styles.heading}>{t('diagnostics.currentHeading')}</Text>
          <Text>
            {t('diagnostics.status', {
              status: currentInfo.status,
              buffer: currentInfo.inBufferZone ? t('diagnostics.bufferZone') : '',
            })}
          </Text>
          <Text>{t('diagnostics.dwellTime', { seconds: currentInfo.dwellSeconds })}</Text>
          <Text>{t('diagnostics.distHaversine', { distance: currentInfo.distance?.toFixed(2) ?? '0' })}</Text>
          <Text>{t('diagnostics.distGeolib', { distance: currentInfo.geolibDistance })}</Text>
          <Text>{t('diagnostics.crossCheckDiff', { diff: currentInfo.crossCheckDiff.toFixed(2) })}</Text>
          <Text>
            {t('diagnostics.gpsAccuracy', {
              accuracy: currentInfo.accuracy != null ? `±${currentInfo.accuracy.toFixed(1)} m` : 'N/A',
            })}
          </Text>
          <Text>
            {t('diagnostics.coords', {
              lat: currentInfo.latitude.toFixed(6),
              lng: currentInfo.longitude.toFixed(6),
            })}
          </Text>
          <Text>
            {t('diagnostics.samplesRatio', {
              samples: currentInfo.samples,
              ignored: currentInfo.ignoredSamples,
            })}
          </Text>
          <Text>{t('diagnostics.maxDrift', { drift: currentInfo.maxDrift.toFixed(2) })}</Text>
        </View>
      )}

      {report && (
        <View style={styles.section}>
          <Text style={styles.heading}>{t('diagnostics.reportHeading')}</Text>
          <Text>
            {t('diagnostics.totalSamples', {
              samples: report.samples,
              ignored: report.ignoredSamples,
            })}
          </Text>
          <Text>{t('diagnostics.entries', { count: report.entries })}</Text>
          <Text>{t('diagnostics.dwells', { count: report.dwells })}</Text>
          <Text>{t('diagnostics.exits', { count: report.exits })}</Text>
          <Text>{t('diagnostics.stateChanges', { count: report.stateChanges })}</Text>
          <Text>{t('diagnostics.avgLatency', { ms: report.averageLatency.toFixed(2) })}</Text>
          <Text>{t('diagnostics.avgAccuracy', { m: report.averageAccuracy.toFixed(2) })}</Text>
          <Text>{t('diagnostics.maxDiff', { m: report.maxCrossCheckDiff.toFixed(2) })}</Text>
          <Text>{t('diagnostics.maxDrift', { drift: report.maxDrift.toFixed(2) })}</Text>
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.heading}>{t('diagnostics.eventLog')}</Text>
        {logs.length === 0 ? (
          <Text style={styles.emptyLog}>{t('diagnostics.emptyLog')}</Text>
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
