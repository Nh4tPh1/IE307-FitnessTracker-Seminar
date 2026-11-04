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

  const mapRef = useRef(null);
  const locationSubscription = useRef(null);
  const timerRef = useRef(null);

  // 1. Khởi tạo vị trí ban đầu và bắt đầu lắng nghe GPS
  useEffect(() => {
    let isMounted = true;

    (async () => {
      const coords = await getCurrentLocation();
      if (coords && isMounted) {
        setCurrentCoords(coords);
        updateGeofenceStatus(coords);
      }
      if (isMounted) setLoading(false);

      // Lắng nghe vị trí liên tục từ GPS Service
      const sub = await startWatchingLocation((newCoords) => {
        if (!isMounted) return;
        setCurrentCoords(newCoords);
        updateGeofenceStatus(newCoords);
      }, {
        accuracy: 4, // High Accuracy
        timeInterval: 1000,
        distanceFilter: 2,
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

  // 3. Cập nhật trạng thái Geofence với khuôn viên UIT (Dùng hàm của TV2)
  const updateGeofenceStatus = (coords) => {
    if (!coords) return;
    try {
      const result = checkGeofence(coords, UIT_GEOFENCE);
      setDistanceToUit(Math.round(result.distance));
      setIsInGeofence(result.isInside);
    } catch (err) {
      console.warn('Lỗi kiểm tra Geofence:', err);
    }
  };

  // 4. Xử lý thêm điểm vào Polyline & Lọc nhiễu GPS (Anti-Drift)
  useEffect(() => {
    if (trackingStatus !== 'RECORDING' || !currentCoords) return;

    // Bộ lọc 1: Bỏ qua toạ độ có sai số quá lớn (> 20m)
    if (currentCoords.accuracy && currentCoords.accuracy > 20) {
      return;
    }

    setRouteCoordinates((prevRoute) => {
      if (prevRoute.length === 0) {
        return [{ latitude: currentCoords.latitude, longitude: currentCoords.longitude }];
      }

      const lastPoint = prevRoute[prevRoute.length - 1];
      const deltaMeters = calculateDistance(
        lastPoint.latitude,
        lastPoint.longitude,
        currentCoords.latitude,
        currentCoords.longitude
      );

      // Bộ lọc 2 (Chống GPS Drift):
      // Chỉ nhận điểm mới nếu di chuyển >= 2.5m hoặc vận tốc > 0.5 m/s (tránh đứng yên mà lộ trình bị giật)
      const isMoving = currentCoords.speed != null && currentCoords.speed > 0.5;
      if (deltaMeters >= 2.5 || isMoving) {
        setTotalDistance((prevDist) => prevDist + deltaMeters);
        return [...prevRoute, { latitude: currentCoords.latitude, longitude: currentCoords.longitude }];
      }

      return prevRoute;
    });

    // Camera di chuyển mượt theo người dùng khi đang chạy
    if (mapRef.current && currentCoords) {
      mapRef.current.animateToRegion({
        latitude: currentCoords.latitude,
        longitude: currentCoords.longitude,
        latitudeDelta: 0.003,
        longitudeDelta: 0.003,
      }, 800);
    }
  }, [currentCoords, trackingStatus]);

  // 5. Các hàm điều khiển buổi chạy (Start, Pause, Resume, Finish)
  const handleStart = () => {
    if (!currentCoords) {
      Alert.alert('Chờ tín hiệu GPS', 'Đang xác định toạ độ, vui lòng thử lại sau vài giây.');
      return;
    }
    setRouteCoordinates([{ latitude: currentCoords.latitude, longitude: currentCoords.longitude }]);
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
      'Hoàn thành buổi chạy',
      `Tổng kết:\n- Quãng đường: ${(totalDistance / 1000).toFixed(2)} km\n- Thời gian: ${formatTime(duration)}\n- Pace trung bình: ${getPaceString()}\n- Calo tiêu thụ: ${calculateCalories()} kcal`,
      [
        {
          text: 'Chạy lại từ đầu',
          onPress: () => {
            setTrackingStatus('IDLE');
            setRouteCoordinates([]);
            setTotalDistance(0);
            setDuration(0);
          },
        },
        {
          text: 'Giữ lại lộ trình',
          onPress: () => setTrackingStatus('IDLE'),
        },
      ]
    );
  };

  // 6. Định dạng và tính toán chỉ số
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
    if (distanceKm < 0.03 || duration < 5) return "--'--\"";
    const paceSecondsPerKm = duration / distanceKm;
    if (!isFinite(paceSecondsPerKm) || paceSecondsPerKm > 3600) return "--'--\"";
    const pMins = Math.floor(paceSecondsPerKm / 60);
    const pSecs = Math.floor(paceSecondsPerKm % 60);
    return `${pMins}'${pSecs.toString().padStart(2, '0')}"`;
  };

  const calculateCalories = () => {
    // Ước lượng chuẩn theo trọng lượng người chạy 65kg: kcal = km * 65 * 1.036
    const distanceKm = totalDistance / 1000;
    return Math.round(distanceKm * 65 * 1.036);
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#0066CC" />
        <Text style={{ marginTop: 10, fontSize: 15, color: '#555' }}>
          Đang khởi tạo bản đồ & kết nối GPS...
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
        {/* Hàng 1: Quãng đường chính */}
        <View style={styles.mainMetricRow}>
          <Text style={styles.mainMetricValue}>
            {(totalDistance / 1000).toFixed(2)}
          </Text>
          <Text style={styles.mainMetricUnit}>KM</Text>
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
    padding: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  mainMetricRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    marginBottom: 10,
  },
  mainMetricValue: {
    fontSize: 48,
    fontWeight: '900',
    color: '#0066CC',
    letterSpacing: 1,
  },
  mainMetricUnit: {
    fontSize: 18,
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
    marginBottom: 14,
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
    marginTop: 4,
  },
  actionButtonGroup: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  btn: {
    paddingVertical: 14,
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
