import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import MapView, { Marker, Circle } from 'react-native-maps';
import { getCurrentLocation, startWatchingLocation } from './LocationService';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { calculateDistance } from '../geofencing/geoFenceHelper';
import {
  checkGeofence,
  detectGeofenceEntry,
} from '../geofencing/geofenceEngine';
export default function MapScreen() {
  const [currentCoords, setCurrentCoords] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isTracking, setIsTracking] = useState(false);
  const mapRef = useRef(null);
  const locationSubscription = useRef(null);
  const [geofenceMessage, setGeofenceMessage] = useState(
    'Đang chờ tín hiệu GPS...'
  );
  // Lưu trạng thái Geofence của lần cập nhật GPS trước
  const previousInside = useRef(null);
  // Tính khoảng cách từ vị trí hiện tại đến tâm Geofence
  const distance = currentCoords
    ? calculateDistance(
        currentCoords.latitude,
        currentCoords.longitude,
        UIT_GEOFENCE.latitude,
        UIT_GEOFENCE.longitude
      )
    : null;

  // Xác định người dùng có nằm trong Geofence không
  const isInsideGeofence =
    distance !== null && distance <= UIT_GEOFENCE.radius;
  const handleGeofenceUpdate = (newCoords) => {
    const result = checkGeofence(newCoords, UIT_GEOFENCE);

    // Kiểm tra người dùng vừa đi từ Ngoài vào Trong
    const hasEntered = detectGeofenceEntry(
      previousInside.current,
      result.isInside
    );

    if (hasEntered) {
      console.log('Vừa bước vào Geofence.');
      setGeofenceMessage('Vừa bước vào Geofence.');
    } else {
      setGeofenceMessage(
        result.isInside
          ? 'Bạn đang ở trong Geofence.'
          : 'Bạn đang ở ngoài Geofence.'
      );
    }

    // Lưu trạng thái hiện tại để so sánh ở lần GPS tiếp theo
    previousInside.current = result.isInside;
  };

  useEffect(() => {
    // 1. Khi mở app, lấy ngay toạ độ ban đầu
    (async () => {
      const coords = await getCurrentLocation();
    if (coords) {
      setCurrentCoords(coords);
      handleGeofenceUpdate(coords);
    }
      setLoading(false);
    })();

    // Hủy đăng ký theo dõi khi component unmount
    return () => {
      if (locationSubscription.current) {
        locationSubscription.current.remove();
      }
    };
  }, []);

  // Bật/Tắt chế độ theo dõi vị trí thời gian thực
  const toggleTracking = async () => {
    if (isTracking) {
      if (locationSubscription.current) {
        locationSubscription.current.remove();
        locationSubscription.current = null;
      }
      setIsTracking(false);
    } else {
      setIsTracking(true);
      const sub = await startWatchingLocation((newCoords) => {
        setCurrentCoords(newCoords);

        // Kiểm tra Geofence mỗi khi GPS cập nhật
        handleGeofenceUpdate(newCoords);
        // Tự động di chuyển camera theo người dùng
        if (mapRef.current) {
          mapRef.current.animateToRegion({
            latitude: newCoords.latitude,
            longitude: newCoords.longitude,
            latitudeDelta: 0.005,
            longitudeDelta: 0.005,
          }, 1000);
        }
      });
      locationSubscription.current = sub;
    }
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#0066CC" />
        <Text style={{ marginTop: 10 }}>Đang khởi tạo GPS & Bản đồ...</Text>
      </View>
    );
  }

  // Toạ độ khởi tạo: nếu chưa lấy được GPS thì lấy tạm toạ độ Geofence UIT
  const initialRegion = {
    latitude: currentCoords ? currentCoords.latitude : UIT_GEOFENCE.latitude,
    longitude: currentCoords ? currentCoords.longitude : UIT_GEOFENCE.longitude,
    latitudeDelta: 0.01,
    longitudeDelta: 0.01,
  };

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={initialRegion}
        showsUserLocation={true}       // Chấm xanh mặc định của hệ thống
        showsMyLocationButton={true}   // Nút bấm căn giữa vị trí người dùng
      >
        {/* 1. Marker vị trí hiện tại (custom) */}
        {currentCoords && (
          <Marker
            coordinate={{
              latitude: currentCoords.latitude,
              longitude: currentCoords.longitude,
            }}
            title="Vị trí của bạn"
            description={`Tốc độ: ${(currentCoords.speed || 0).toFixed(1)} m/s`}
            pinColor="blue"
          />
        )}

        {/* 2. Vẽ vùng ảo Geofence UIT */}
        <Circle
          center={{
            latitude: UIT_GEOFENCE.latitude,
            longitude: UIT_GEOFENCE.longitude,
          }}
          radius={UIT_GEOFENCE.radius}
          strokeColor="rgba(0, 102, 204, 0.8)"
          fillColor="rgba(0, 102, 204, 0.2)"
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

      {/* Bảng điều khiển và hiển thị toạ độ nổi trên bản đồ */}
      <View style={styles.dashboardCard}>
        <Text style={styles.dashboardTitle}>📍 Thông số GPS Thời gian thực</Text>
        <Text style={styles.infoText}>{geofenceMessage}</Text>
        {currentCoords ? (
          <View>
            <Text style={styles.infoText}>Vĩ độ (Lat): {currentCoords.latitude.toFixed(6)}</Text>
            <Text style={styles.infoText}>Kinh độ (Lng): {currentCoords.longitude.toFixed(6)}</Text>
            <Text style={styles.infoText}>Độ chính xác: ±{currentCoords.accuracy?.toFixed(1) || 0}m</Text>
            <Text style={styles.infoText}>Tốc độ: {((currentCoords.speed || 0) * 3.6).toFixed(1)} km/h</Text>
          </View>
        ) : (
          <Text style={{ color: 'red' }}>Chưa nhận được tín hiệu GPS.</Text>
        )}

        <TouchableOpacity
          style={[styles.button, isTracking ? styles.buttonStop : styles.buttonStart]}
          onPress={toggleTracking}
        >
          <Text style={styles.buttonText}>
            {isTracking ? '⏹ Dừng theo dõi (Stop Tracking)' : '▶ Bắt đầu theo dõi (Live GPS)'}
          </Text>
        </TouchableOpacity>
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
  },
  map: {
    flex: 1,
  },
  dashboardCard: {
    position: 'absolute',
    bottom: 30,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 6,
  },
  dashboardTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0066CC',
    marginBottom: 8,
  },
  infoText: {
    fontSize: 13,
    color: '#333',
    marginBottom: 2,
  },
  button: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonStart: {
    backgroundColor: '#0066CC',
  },
  buttonStop: {
    backgroundColor: '#D9534F',
  },
  buttonText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
});