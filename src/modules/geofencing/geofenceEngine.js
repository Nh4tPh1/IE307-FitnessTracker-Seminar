
import { calculateDistance } from './geoFenceHelper';

// Kiểm tra vị trí hiện tại so với vùng Geofence
export function checkGeofence(currentLocation, geofence) {
  if (!currentLocation || !geofence) {
    throw new Error('Thiếu thông tin tọa độ Geofence.');
  }

  const distance = calculateDistance(
    currentLocation.latitude,
    currentLocation.longitude,
    geofence.latitude,
    geofence.longitude
  );

  const isInside = distance <= geofence.radius;

  return {
    distance,
    isInside,
    status: isInside ? 'INSIDE' : 'OUTSIDE',
  };
}

// Phát hiện người dùng chuyển từ Ngoài vào Trong Geofence
export function detectGeofenceEntry(previousInside, currentInside) {
  return previousInside === false && currentInside === true;
}
