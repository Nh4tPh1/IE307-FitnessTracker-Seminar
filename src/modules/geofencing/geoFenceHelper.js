
/**
 * Tính khoảng cách giữa hai tọa độ GPS
 * bằng công thức Haversine.
 *

 * Kết quả trả về tính bằng mét.
 */
export function calculateDistance(lat1, lon1, lat2, lon2) {
  const EARTH_RADIUS = 6371000;

  // Kiểm tra dữ liệu đầu vào

 * @param {number} lat1 - Vĩ độ điểm thứ nhất (độ)
 * @param {number} lon1 - Kinh độ điểm thứ nhất (độ)
 * @param {number} lat2 - Vĩ độ điểm thứ hai (độ)
 * @param {number} lon2 - Kinh độ điểm thứ hai (độ)
 * @returns {number} Khoảng cách tính bằng mét
 */
export function calculateDistance(lat1, lon1, lat2, lon2) {
  const EARTH_RADIUS = 6371000; // Bán kính Trái Đất (mét)

  // Kiểm tra tọa độ đầu vào

  const coordinates = [lat1, lon1, lat2, lon2];

  if (!coordinates.every(
    value => typeof value === 'number' && Number.isFinite(value)
  )) {

    throw new Error('Tọa độ không hợp lệ.');

    throw new Error('Tọa độ phải là các số hợp lệ.');

  }

  if (
    lat1 < -90 || lat1 > 90 ||
    lat2 < -90 || lat2 > 90 ||
    lon1 < -180 || lon1 > 180 ||
    lon2 < -180 || lon2 > 180
  ) {

    throw new Error('Tọa độ nằm ngoài phạm vi hợp lệ.');

    throw new Error('Vĩ độ hoặc kinh độ nằm ngoài phạm vi hợp lệ.');

  }

  // Chuyển độ sang radian
  const toRadians = degree => degree * Math.PI / 180;

  const latitude1 = toRadians(lat1);
  const latitude2 = toRadians(lat2);




  const deltaLatitude = toRadians(lat2 - lat1);
  const deltaLongitude = toRadians(lon2 - lon1);

  // Công thức Haversine
  const a =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(latitude1) *
    Math.cos(latitude2) *
    Math.sin(deltaLongitude / 2) ** 2;



  // Giới hạn a trong [0, 1] để tránh sai số số thực

  const safeA = Math.max(0, Math.min(1, a));

  const c = 2 * Math.atan2(
    Math.sqrt(safeA),
    Math.sqrt(1 - safeA)
  );

  return EARTH_RADIUS * c;
}

/**

 * Kiểm tra tọa độ có nằm trong vùng Geofence không.

 * Kiểm tra một tọa độ có nằm trong vùng địa lý
 * được xác định bởi tâm và bán kính hay không.
 *
 * @param {{latitude: number, longitude: number}} current
 * @param {{latitude: number, longitude: number}} center
 * @param {number} radius - Bán kính vùng (mét)
 * @returns {boolean}

 */
export function isInsideGeofence(current, center, radius) {
  if (
    !current ||
    !center ||
    !Number.isFinite(radius) ||
    radius < 0
  ) {

    throw new Error('Thông tin Geofence không hợp lệ.');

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
