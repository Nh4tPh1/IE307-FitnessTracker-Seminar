import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import MapView, { Marker, Circle, Polyline } from 'react-native-maps';
import { getCurrentLocation, startWatchingLocation } from './LocationService';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { calculateDistance } from '../geofencing/geoFenceHelper';
import { checkGeofence } from '../geofencing/geofenceEngine';

export default function MapScreen() {
  const [currentCoords, setCurrentCoords] = useState(null);
  const [loading, setLoading] = useState(true);

  // Trạng thái theo dõi bài tập: 'IDLE' | 'RECORDING' | 'PAUSED'
  const [trackingStatus, setTrackingStatus] = useState('IDLE');

  // Danh sách toạ độ tạo nên lộ trình chạy (Polyline)
  const [routeCoordinates, setRouteCoordinates] = useState([]);

  // Các chỉ số Fitness thời gian thực
  const [totalDistance, setTotalDistance] = useState(0); // Mét
  const [duration, setDuration] = useState(0);           // Giây
  const [distanceToUit, setDistanceToUit] = useState(null);
  const [isInGeofence, setIsInGeofence] = useState(false);

  // Dùng ref để tránh race condition / closure cũ trong hàm callback GPS
  const trackingStatusRef = useRef('IDLE');
  const lastPointRef = useRef(null);
  const totalDistanceRef = useRef(0);
  const mapRef = useRef(null);
  const locationSubscription = useRef(null);
  const timerRef = useRef(null);

  // Đồng bộ ref mỗi khi state trackingStatus thay đổi
  useEffect(() => {
    trackingStatusRef.current = trackingStatus;
  }, [trackingStatus]);

  // 1. Khởi tạo vị trí ban đầu và bắt đầu lắng nghe GPS liên tục
  useEffect(() => {
    let isMounted = true;

    (async () => {
      const coords = await getCurrentLocation();
      if (coords && isMounted) {
        setCurrentCoords(coords);
        updateGeofence(coords);
      }
      if (isMounted) setLoading(false);

      // Bắt đầu lắng nghe vị trí thời gian thực từ GPS
      const sub = await startWatchingLocation((newCoords) => {
        if (!isMounted) return;
        handleIncomingLocation(newCoords);
      }, {
        accuracy: 6, // BestForNavigation: Bắt tín hiệu vệ tinh mạnh nhất
        timeInterval: 1000,
        distanceFilter: 0, // Đảm bảo nhận toạ độ liên tục mỗi giây
      });

      locationSubscription.current = sub;
    })();

    return () => {
      isMounted = false;
      if (locationSubscription.current) {
        locationSubscription.current.remove();
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, []);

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

  // 3. Xử lý toạ độ GPS mới nhận được từ điện thoại
  const handleIncomingLocation = (coords) => {
    setCurrentCoords(coords);
    updateGeofence(coords);

    // Chỉ xử lý vẽ Polyline và tính khoảng cách khi người dùng đã bấm BẮT ĐẦU
    if (trackingStatusRef.current !== 'RECORDING') return;

    // Bộ lọc 1: Bỏ qua toạ độ nếu sai số GPS quá lớn (> 45m).
    // Ở điều kiện thực tế (nhà cửa, cây cối), sai số thường là 15-35m.
    if (coords.accuracy && coords.accuracy > 45) {
      console.log(`[GPS Discard] Độ chính xác quá kém: ±${coords.accuracy.toFixed(1)}m`);
      return;
    }

    const currentLat = coords.latitude;
    const currentLng = coords.longitude;

    if (!lastPointRef.current) {
      // Điểm toạ độ đầu tiên của buổi chạy
      lastPointRef.current = { latitude: currentLat, longitude: currentLng };
      setRouteCoordinates([{ latitude: currentLat, longitude: currentLng }]);
      return;
    }

    // Tính khoảng cách từ điểm gần nhất đến điểm mới
    const deltaMeters = calculateDistance(
      lastPointRef.current.latitude,
      lastPointRef.current.longitude,
      currentLat,
      currentLng
    );

    // Bộ lọc 2 (Chống rung GPS Drift):
    // Chỉ nhận điểm mới nếu người dùng thực sự di chuyển >= 1.5 mét hoặc vận tốc > 0.4 m/s (khoảng 1.5 km/h đi bộ)
    const isMoving = coords.speed != null && coords.speed > 0.4;
    if (deltaMeters >= 1.5 || isMoving) {
      totalDistanceRef.current += deltaMeters;
      setTotalDistance(totalDistanceRef.current);

      const newPoint = { latitude: currentLat, longitude: currentLng };
      lastPointRef.current = newPoint;
      setRouteCoordinates((prev) => [...prev, newPoint]);

      // Di chuyển camera theo người dùng
      if (mapRef.current) {
        mapRef.current.animateToRegion({
          latitude: currentLat,
          longitude: currentLng,
          latitudeDelta: 0.003,
          longitudeDelta: 0.003,
        }, 800);
      }
    }
  };

  // Cập nhật trạng thái Geofence với khuôn viên UIT
  const updateGeofence = (coords) => {
    if (!coords) return;
    try {
      const result = checkGeofence(coords, UIT_GEOFENCE);
      setDistanceToUit(Math.round(result.distance));
      setIsInGeofence(result.isInside);
    } catch (err) {
      console.warn('Lỗi kiểm tra Geofence:', err);
    }
  };

  // 4. Các nút điều khiển buổi chạy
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
  };

  const handlePause = () => {
    setTrackingStatus('PAUSED');
  };

  const handleResume = () => {
    setTrackingStatus('RECORDING');
  };

  const handleFinish = () => {
    Alert.alert(
      'Tổng kết buổi tập',
      `🎉 Bạn đã hoàn thành bài tập!\n- Quãng đường: ${(totalDistance / 1000).toFixed(2)} km (${Math.round(totalDistance)} mét)\n- Thời gian: ${formatTime(duration)}\n- Nhịp độ (Pace): ${getPaceString()}\n- Calo tiêu thụ: ${calculateCalories()} kcal\n- Số điểm GPS đã ghi: ${routeCoordinates.length}`,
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
          },
        },
        {
          text: 'Giữ lại lộ trình trên bản đồ',
          onPress: () => setTrackingStatus('IDLE'),
        },
      ]
    );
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

  // Đánh giá chất lượng GPS
  const getGpsQualityText = () => {
    if (!currentCoords || !currentCoords.accuracy) return 'Đang tìm vệ tinh...';
    const acc = currentCoords.accuracy;
    if (acc <= 15) return `Rất tốt (±${acc.toFixed(0)}m)`;
    if (acc <= 30) return `Tốt (±${acc.toFixed(0)}m)`;
    if (acc <= 45) return `Trung bình (±${acc.toFixed(0)}m)`;
    return `Yếu (±${acc.toFixed(0)}m - Cần ra không gian thoáng)`;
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

  const initialRegion = {
    latitude: currentCoords ? currentCoords.latitude : UIT_GEOFENCE.latitude,
    longitude: currentCoords ? currentCoords.longitude : UIT_GEOFENCE.longitude,
    latitudeDelta: 0.005,
    longitudeDelta: 0.005,
  };

  return (
    <View style={styles.container}>
      {/* 🗺️ BẢN ĐỒ VÀ CÁC LỚP RENDER */}
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={initialRegion}
        showsUserLocation={true}
        showsMyLocationButton={true}
        showsCompass={true}
      >
        {/* Lớp 1: Vẽ lộ trình Polyline */}
        {routeCoordinates.length > 1 && (
          <Polyline
            coordinates={routeCoordinates}
            strokeColor="#0066CC"
            strokeWidth={5}
            lineCap="round"
            lineJoin="round"
          />
        )}

        {/* Lớp 2: Marker điểm xuất phát */}
        {routeCoordinates.length > 0 && (
          <Marker
            coordinate={routeCoordinates[0]}
            title="Điểm xuất phát"
            pinColor="green"
          />
        )}

        {/* Lớp 3: Vùng Geofence UIT */}
        <Circle
          center={{
            latitude: UIT_GEOFENCE.latitude,
            longitude: UIT_GEOFENCE.longitude,
          }}
          radius={UIT_GEOFENCE.radius}
          strokeColor={isInGeofence ? 'rgba(40, 167, 69, 0.9)' : 'rgba(0, 102, 204, 0.7)'}
          fillColor={isInGeofence ? 'rgba(40, 167, 69, 0.25)' : 'rgba(0, 102, 204, 0.15)'}
        />

        <Marker
          coordinate={{
            latitude: UIT_GEOFENCE.latitude,
            longitude: UIT_GEOFENCE.longitude,
          }}
          title={UIT_GEOFENCE.name}
          description={`Bán kính: ${UIT_GEOFENCE.radius}m`}
        />
      </MapView>

      {/* 🟢 TOP BADGE: TRẠNG THÁI GEOFENCE UIT */}
      <View style={styles.geofenceBadge}>
        <View style={[styles.badgeDot, { backgroundColor: isInGeofence ? '#28A745' : '#6C757D' }]} />
        <Text style={styles.badgeText}>
          {isInGeofence ? '🟢 Đang ở trong khuôn viên UIT' : '⚪ Ngoài khuôn viên UIT'}
          {distanceToUit !== null && ` (${distanceToUit}m)`}
        </Text>
      </View>

      {/* 📊 BOTTOM DASHBOARD: THỐNG KÊ FITNESS THỜI GIAN THỰC */}
      <View style={styles.dashboardCard}>
        {/* Dải thông tin chẩn đoán GPS trực tiếp (GPS Diagnostics) */}
        <View style={styles.diagnosticsRow}>
          <Text style={styles.diagnosticsText}>
            🛰️ GPS: <Text style={{ fontWeight: 'bold' }}>{getGpsQualityText()}</Text>
          </Text>
          <Text style={styles.diagnosticsText}>
            📍 Điểm ghi: <Text style={{ fontWeight: 'bold' }}>{routeCoordinates.length}</Text>
          </Text>
        </View>

        {/* Hàng 1: Quãng đường chính */}
        <View style={styles.mainMetricRow}>
          <Text style={styles.mainMetricValue}>
            {(totalDistance / 1000).toFixed(2)}
          </Text>
          <Text style={styles.mainMetricUnit}>KM ({Math.round(totalDistance)}m)</Text>
        </View>

        {/* Hàng 2: Lưới chỉ số phụ */}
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

        {/* Hàng 3: Cụm nút điều khiển */}
        <View style={styles.controlsRow}>
          {trackingStatus === 'IDLE' && (
            <TouchableOpacity
              style={[styles.btn, styles.btnStart]}
              onPress={handleStart}
            >
              <Text style={styles.btnText}>▶ BẮT ĐẦU CHẠY</Text>
            </TouchableOpacity>
          )}

          {trackingStatus === 'RECORDING' && (
            <View style={styles.actionButtonGroup}>
              <TouchableOpacity
                style={[styles.btn, styles.btnPause]}
                onPress={handlePause}
              >
                <Text style={styles.btnText}>⏸ TẠM DỪNG</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, styles.btnFinish]}
                onPress={handleFinish}
              >
                <Text style={styles.btnText}>⏹ KẾT THÚC</Text>
              </TouchableOpacity>
            </View>
          )}

          {trackingStatus === 'PAUSED' && (
            <View style={styles.actionButtonGroup}>
              <TouchableOpacity
                style={[styles.btn, styles.btnResume]}
                onPress={handleResume}
              >
                <Text style={styles.btnText}>▶ TIẾP TỤC</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, styles.btnFinish]}
                onPress={handleFinish}
              >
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
  container: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
  },
  map: {
    flex: 1,
  },
  geofenceBadge: {
    position: 'absolute',
    top: 50,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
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
  dashboardCard: {
    position: 'absolute',
    bottom: 25,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 20,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  diagnosticsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderColor: '#F0F0F0',
    marginBottom: 8,
  },
  diagnosticsText: {
    fontSize: 11,
    color: '#555',
  },
  mainMetricRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    marginBottom: 6,
  },
  mainMetricValue: {
    fontSize: 44,
    fontWeight: '900',
    color: '#0066CC',
    letterSpacing: 1,
  },
  mainMetricUnit: {
    fontSize: 14,
    fontWeight: '700',
    color: '#666',
    marginLeft: 6,
  },
  metricsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#EFEFEF',
    marginBottom: 12,
  },
  metricItem: {
    alignItems: 'center',
    flex: 1,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#888',
    marginBottom: 3,
  },
  metricValue: {
    fontSize: 15,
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
    paddingVertical: 13,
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
    backgroundColor: '#0066CC',
  },
  btnPause: {
    backgroundColor: '#F0AD4E',
    flex: 0.48,
  },
  btnResume: {
    backgroundColor: '#28A745',
    flex: 0.48,
  },
  btnFinish: {
    backgroundColor: '#D9534F',
    flex: 0.48,
  },
});
