const EARTH_RADIUS = 6371000; // Bán kính Trái Đất (mét)

const toRadians = (degree) => (degree * Math.PI) / 180;

/**
 * Tính khoảng cách giữa hai tọa độ GPS bằng công thức Haversine.
 * @returns {number} Khoảng cách tính bằng mét
 */
export function calculateDistance(lat1, lon1, lat2, lon2) {
  const coordinates = [lat1, lon1, lat2, lon2];

  if (!coordinates.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    throw new Error('Tọa độ phải là các số hợp lệ.');
  }

  if (
    lat1 < -90 || lat1 > 90 ||
    lat2 < -90 || lat2 > 90 ||
    lon1 < -180 || lon1 > 180 ||
    lon2 < -180 || lon2 > 180
  ) {
    throw new Error('Vĩ độ hoặc kinh độ nằm ngoài phạm vi hợp lệ.');
  }

  const latitude1 = toRadians(lat1);
  const latitude2 = toRadians(lat2);
  const deltaLatitude = toRadians(lat2 - lat1);
  const deltaLongitude = toRadians(lon2 - lon1);

  const a =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(latitude1) *
      Math.cos(latitude2) *
      Math.sin(deltaLongitude / 2) ** 2;

  // Giới hạn a trong [0, 1] để tránh sai số số thực
  const safeA = Math.max(0, Math.min(1, a));
  const c = 2 * Math.atan2(Math.sqrt(safeA), Math.sqrt(1 - safeA));

  return EARTH_RADIUS * c;
}

/**
 * Kiểm tra một tọa độ có nằm trong vùng địa lý (tâm + bán kính) hay không.
 * @returns {boolean}
 */
export function isInsideGeofence(current, center, radius) {
  if (!current || !center || !Number.isFinite(radius) || radius < 0) {
    throw new Error('Tọa độ hoặc bán kính geofence không hợp lệ.');
  }

  const distance = calculateDistance(
    current.latitude,
    current.longitude,
    center.latitude,
    center.longitude
  );

  return distance <= radius;
}
