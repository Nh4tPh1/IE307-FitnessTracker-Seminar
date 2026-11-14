import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { getCurrentLocation, startWatchingLocation } from './LocationService';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { calculateDistance } from '../geofencing/geoFenceHelper';
import { checkGeofence, detectGeofenceEntry } from '../geofencing/geofenceEngine';
import { startBackgroundTask, stopBackgroundTask } from '../background/backgroundTask';
import { sendLocalNotification } from '../background/notificationHelper';
import batteryOptimizer from '../benchmark/batteryOptimizer';
import metricsLogger from '../benchmark/metricsLogger';

export default function MapScreen() {
  const [currentCoords, setCurrentCoords] = useState(null);
  const [loading, setLoading] = useState(true);
  const [trackingStatus, setTrackingStatus] = useState('IDLE');
  const [routeCoordinates, setRouteCoordinates] = useState([]);

  const [totalDistance, setTotalDistance] = useState(0);
  const [duration, setDuration] = useState(0);
  const [distanceToUit, setDistanceToUit] = useState(null);
  const [isInGeofence, setIsInGeofence] = useState(false);

  const trackingStatusRef = useRef('IDLE');
  const lastPointRef = useRef(null);
  const totalDistanceRef = useRef(0);
  const webViewRef = useRef(null);
  const locationSubscription = useRef(null);
  const timerRef = useRef(null);
  const prevInsideRef = useRef(null);
  const isMountedRef = useRef(true);
  const [powerMode, setPowerMode] = useState(batteryOptimizer.getCurrentConfig().name);
  const [benchmarking, setBenchmarking] = useState(false);

  useEffect(() => {
    trackingStatusRef.current = trackingStatus;
  }, [trackingStatus]);

  useEffect(() => {
    let isMounted = true;

    (async () => {
      const coords = await getCurrentLocation();
      if (coords && isMounted) {
        setCurrentCoords(coords);
        updateGeofence(coords);
      }
      if (isMounted) setLoading(false);
      await restartWatcher();
    })();

    return () => {
      isMounted = false;
      isMountedRef.current = false;
      metricsLogger.stopBenchmark();
      if (locationSubscription.current) locationSubscription.current.remove();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const restartWatcher = async () => {
    if (locationSubscription.current) {
      locationSubscription.current.remove();
      locationSubscription.current = null;
    }
    const cfg = batteryOptimizer.getCurrentConfig();
    const sub = await startWatchingLocation(
      (newCoords) => {
        if (!isMountedRef.current) return;
        handleIncomingLocation(newCoords);
      },
      {
        accuracy: cfg.accuracy,
        timeInterval: cfg.timeInterval,
        distanceFilter: cfg.distanceFilter,
      }
    );
    if (!isMountedRef.current) {
      sub?.remove();
      return;
    }
    locationSubscription.current = sub;
  };

  const handleToggleMode = () => {
    const cfg = batteryOptimizer.toggleMode();
    setPowerMode(cfg.name);
    restartWatcher();
  };

  const handleToggleBenchmark = async () => {
    if (benchmarking) {
      await metricsLogger.stopBenchmark();
      setBenchmarking(false);
    } else {
      await metricsLogger.startBenchmark(powerMode);
      setBenchmarking(true);
    }
  };

  useEffect(() => {
    if (trackingStatus === 'RECORDING') {
      timerRef.current = setInterval(() => setDuration((prev) => prev + 1), 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [trackingStatus]);

  // Gửi tọa độ mới vào bản đồ Leaflet
  const syncMapJS = (lat, lng, routeList, insideGeofence) => {
    if (!webViewRef.current) return;
    const payload = JSON.stringify({
      lat,
      lng,
      route: routeList.map((p) => [p.latitude, p.longitude]),
      inside: insideGeofence,
    });
    webViewRef.current.injectJavaScript(`window.updateMapData(${payload}); true;`);
  };

  const handleIncomingLocation = (coords) => {
    metricsLogger.recordGpsCall();
    setCurrentCoords(coords);
    const inside = updateGeofence(coords);

    const currentLat = coords.latitude;
    const currentLng = coords.longitude;

    if (trackingStatusRef.current !== 'RECORDING') {
      syncMapJS(currentLat, currentLng, routeCoordinates, inside);
      return;
    }

    if (coords.accuracy && coords.accuracy > 45) return;

    if (!lastPointRef.current) {
      const firstPt = { latitude: currentLat, longitude: currentLng };
      lastPointRef.current = firstPt;
      setRouteCoordinates([firstPt]);
      syncMapJS(currentLat, currentLng, [firstPt], inside);
      return;
    }

    const deltaMeters = calculateDistance(
      lastPointRef.current.latitude,
      lastPointRef.current.longitude,
      currentLat,
      currentLng
    );

    const isMoving = coords.speed != null && coords.speed > 0.4;
    if (deltaMeters >= 1.5 || isMoving) {
      totalDistanceRef.current += deltaMeters;
      setTotalDistance(totalDistanceRef.current);

      const newPoint = { latitude: currentLat, longitude: currentLng };
      lastPointRef.current = newPoint;
      setRouteCoordinates((prev) => {
        const updated = [...prev, newPoint];
        syncMapJS(currentLat, currentLng, updated, inside);
        return updated;
      });
    } else {
      syncMapJS(currentLat, currentLng, routeCoordinates, inside);
    }
  };

  const updateGeofence = (coords) => {
    if (!coords) return false;
    try {
      const result = checkGeofence(coords, UIT_GEOFENCE);
      setDistanceToUit(Math.round(result.distance));
      setIsInGeofence(result.isInside);
      if (detectGeofenceEntry(prevInsideRef.current, result.isInside)) {
        sendLocalNotification().catch(() => {});
      }
      prevInsideRef.current = result.isInside;
      return result.isInside;
    } catch (err) {
      return false;
    }
  };

  const handleStart = () => {
    if (!currentCoords) {
      Alert.alert('Chờ tín hiệu GPS', 'Đang xác định vị trí vệ tinh, vui lòng thử lại sau vài giây.');
      return;
    }
    const startPoint = { latitude: currentCoords.latitude, longitude: currentCoords.longitude };
    lastPointRef.current = startPoint;
    totalDistanceRef.current = 0;
    setRouteCoordinates([startPoint]);
    setTotalDistance(0);
    setDuration(0);
    setTrackingStatus('RECORDING');
    syncMapJS(startPoint.latitude, startPoint.longitude, [startPoint], isInGeofence);
    startBackgroundTask().catch(() => {});
  };

  const handlePause = () => setTrackingStatus('PAUSED');
  const handleResume = () => setTrackingStatus('RECORDING');

  const handleFinish = () => {
    stopBackgroundTask().catch(() => {});
    Alert.alert(
      'Tổng kết buổi tập',
      `🎉 Bạn đã hoàn thành bài tập!\nQuãng đường: ${(totalDistance / 1000).toFixed(2)} km (${Math.round(totalDistance)} mét)\nThời gian: ${formatTime(duration)}\nNhịp độ (Pace): ${getPaceString()}\nCalo tiêu thụ: ${calculateCalories()} kcal\nSố điểm GPS đã ghi: ${routeCoordinates.length}`,
      [
        {
          text: 'Đặt lại từ đầu',
          onPress: () => {
            setTrackingStatus('IDLE');
            setRouteCoordinates([]);
            setTotalDistance(0);
            setDuration(0);
            totalDistanceRef.current = 0;
            lastPointRef.current = null;
            if (currentCoords) {
              syncMapJS(currentCoords.latitude, currentCoords.longitude, [], isInGeofence);
            }
          },
        },
        { text: 'Giữ lại lộ trình', onPress: () => setTrackingStatus('IDLE') },
      ]
    );
  };

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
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

  const calculateCalories = () => Math.round((totalDistance / 1000) * 65 * 1.036);

  const getGpsQualityText = () => {
    if (!currentCoords || !currentCoords.accuracy) return 'Đang tìm vệ tinh...';
    const acc = currentCoords.accuracy;
    if (acc <= 15) return `Rất tốt (±${acc.toFixed(0)}m)`;
    if (acc <= 30) return `Tốt (±${acc.toFixed(0)}m)`;
    return `Trung bình (±${acc.toFixed(0)}m)`;
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#0066CC" />
        <Text style={{ marginTop: 10, fontSize: 15, color: '#555' }}>
          Đang kết nối vệ tinh GPS & Tải bản đồ...
        </Text>
      </View>
    );
  }

  const initLat = currentCoords ? currentCoords.latitude : UIT_GEOFENCE.latitude;
  const initLng = currentCoords ? currentCoords.longitude : UIT_GEOFENCE.longitude;

  // Bản đồ Leaflet + OpenStreetMap miễn phí 100% không cần API Key
  const leafletHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
      <style>
        html, body, #map { height: 100%; width: 100%; margin: 0; padding: 0; }
        .leaflet-control-attribution { display: none; }
      </style>
    </head>
    <body>
      <div id="map"></div>
      <script>
        const map = L.map('map', { zoomControl: false }).setView([${initLat}, ${initLng}], 16);
        L.tileLayer('https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key=TPblRBXZSahfdPew0eTI', {
          maxZoom: 19,
          attribution: '\u003ca href="https://www.maptiler.com/copyright/" target="_blank"\u003e\u0026copy; MapTiler\u003c/a\u003e'
        }).addTo(map);

        // Vòng tròn Geofence UIT
        const geofenceCircle = L.circle([${UIT_GEOFENCE.latitude}, ${UIT_GEOFENCE.longitude}], {
          radius: ${UIT_GEOFENCE.radius},
          color: '#0066CC',
          fillColor: '#0066CC',
          fillOpacity: 0.18,
          weight: 2
        }).addTo(map);

        // Chấm xanh vị trí người dùng
        const userMarker = L.circleMarker([${initLat}, ${initLng}], {
          radius: 8,
          color: '#FFFFFF',
          weight: 3,
          fillColor: '#0066CC',
          fillOpacity: 1
        }).addTo(map);

        // Đường vẽ lộ trình chạy (Polyline)
        const routeLine = L.polyline([], { color: '#0066CC', weight: 5 }).addTo(map);

        window.updateMapData = function(data) {
          if (data.lat && data.lng) {
            userMarker.setLatLng([data.lat, data.lng]);
            map.panTo([data.lat, data.lng]);
          }
          if (data.route) {
            routeLine.setLatLngs(data.route);
          }
          const geoColor = data.inside ? '#28A745' : '#0066CC';
          geofenceCircle.setStyle({ color: geoColor, fillColor: geoColor });
        };
      </script>
    </body>
    </html>
  `;

  return (
    <View style={styles.container}>
      {/* 🗺️ BẢN ĐỒ OPENSTREETMAP MIỄN PHÍ 100% */}
      <WebView
        ref={webViewRef}
        style={styles.map}
        originWhitelist={['*']}
        source={{ html: leafletHtml }}
        javaScriptEnabled={true}
      />

      {/* 🟢 TOP BADGE: TRẠNG THÁI GEOFENCE UIT */}
      <View style={styles.geofenceBadge}>
        <View style={[styles.badgeDot, { backgroundColor: isInGeofence ? '#28A745' : '#6C757D' }]} />
        <Text style={styles.badgeText}>
          {isInGeofence ? '🟢 Đang ở trong khuôn viên UIT' : '⚪ Ngoài khuôn viên UIT'}
          {distanceToUit !== null && ` (${distanceToUit}m)`}
        </Text>
      </View>

      {/* ⚡ BENCHMARK PIN */}
      <View style={styles.benchmarkBar}>
        <TouchableOpacity style={styles.chip} onPress={handleToggleMode}>
          <Text style={styles.chipText}>
            {powerMode === 'HIGH_ACCURACY' ? '🔋 Chính xác cao' : '🍃 Tiết kiệm pin'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.chip} onPress={handleToggleBenchmark}>
          <Text style={styles.chipText}>{benchmarking ? '⏹ Dừng đo pin' : '📈 Đo pin 15p'}</Text>
        </TouchableOpacity>
      </View>

      {/* 📊 BOTTOM DASHBOARD */}
      <View style={styles.dashboardCard}>
        <View style={styles.diagnosticsRow}>
          <Text style={styles.diagnosticsText}>
            🛰️ GPS: <Text style={{ fontWeight: 'bold' }}>{getGpsQualityText()}</Text>
          </Text>
          <Text style={styles.diagnosticsText}>
            📍 Điểm ghi: <Text style={{ fontWeight: 'bold' }}>{routeCoordinates.length}</Text>
          </Text>
        </View>

        <View style={styles.mainMetricRow}>
          <Text style={styles.mainMetricValue}>{(totalDistance / 1000).toFixed(2)}</Text>
          <Text style={styles.mainMetricUnit}>KM ({Math.round(totalDistance)}m)</Text>
        </View>

        <View style={styles.metricsGrid}>
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>THỜI GIAN</Text>
            <Text style={styles.metricValue}>{formatTime(duration)}</Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>PACE</Text>
            <Text style={styles.metricValue}>{getPaceString()}</Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>TỐC ĐỘ</Text>
            <Text style={styles.metricValue}>
              {((currentCoords?.speed || 0) * 3.6).toFixed(1)} km/h
            </Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>CALORIES</Text>
            <Text style={styles.metricValue}>{calculateCalories()} kcal</Text>
          </View>
        </View>

        <View style={styles.controlsRow}>
          {trackingStatus === 'IDLE' && (
            <TouchableOpacity style={[styles.btn, styles.btnStart]} onPress={handleStart}>
              <Text style={styles.btnText}>▶ BẮT ĐẦU CHẠY</Text>
            </TouchableOpacity>
          )}
          {trackingStatus === 'RECORDING' && (
            <View style={styles.actionButtonGroup}>
              <TouchableOpacity style={[styles.btn, styles.btnPause]} onPress={handlePause}>
                <Text style={styles.btnText}>⏸ TẠM DỪNG</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, styles.btnFinish]} onPress={handleFinish}>
                <Text style={styles.btnText}>⏹ KẾT THÚC</Text>
              </TouchableOpacity>
            </View>
          )}
          {trackingStatus === 'PAUSED' && (
            <View style={styles.actionButtonGroup}>
              <TouchableOpacity style={[styles.btn, styles.btnResume]} onPress={handleResume}>
                <Text style={styles.btnText}>▶ TIẾP TỤC</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, styles.btnFinish]} onPress={handleFinish}>
                <Text style={styles.btnText}>⏹ KẾT THÚC</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F8F9FA' },
  map: { flex: 1 },
  geofenceBadge: { position: 'absolute', top: 50, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.95)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, elevation: 4 },
  badgeDot: { width: 10, height: 10, borderRadius: 5, marginRight: 8 },
  badgeText: { fontSize: 13, fontWeight: '600', color: '#333' },
  benchmarkBar: { position: 'absolute', top: 100, alignSelf: 'center', flexDirection: 'row', gap: 8 },
  chip: { backgroundColor: 'rgba(255,255,255,0.95)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, elevation: 3 },
  chipText: { fontSize: 12, fontWeight: '600', color: '#333' },
  dashboardCard: { position: 'absolute', bottom: 25, left: 16, right: 16, backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 20, padding: 16, elevation: 8 },
  diagnosticsRow: { flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 8, borderBottomWidth: 1, borderColor: '#F0F0F0', marginBottom: 8 },
  diagnosticsText: { fontSize: 11, color: '#555' },
  mainMetricRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', marginBottom: 6 },
  mainMetricValue: { fontSize: 44, fontWeight: '900', color: '#0066CC' },
  mainMetricUnit: { fontSize: 14, fontWeight: '700', color: '#666', marginLeft: 6 },
  metricsGrid: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#EFEFEF', marginBottom: 12 },
  metricItem: { alignItems: 'center', flex: 1 },
  metricLabel: { fontSize: 10, fontWeight: '700', color: '#888', marginBottom: 3 },
  metricValue: { fontSize: 15, fontWeight: 'bold', color: '#222' },
  controlsRow: { marginTop: 2 },
  actionButtonGroup: { flexDirection: 'row', justifyContent: 'space-between' },
  btn: { paddingVertical: 13, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#FFF', fontSize: 15, fontWeight: 'bold' },
  btnStart: { backgroundColor: '#0066CC' },
  btnPause: { backgroundColor: '#F0AD4E', flex: 0.48 },
  btnResume: { backgroundColor: '#28A745', flex: 0.48 },
  btnFinish: { backgroundColor: '#D9534F', flex: 0.48 },
});