// src/config/geofenceConfig.js
export const UIT_GEOFENCE = {
  id: 'UIT_CAMPUS',
  name: 'Đại học Công nghệ Thông tin - UIT',
  latitude: 10.8700,      // Tọa độ mẫu khu vực UIT
  longitude: 106.8031,
  radius: 150,            // Bán kính vùng 150 mét
  hysteresisMeters: 15,   // Vùng đệm chống rung biên (ra > 165m mới tính EXIT)
  maxAccuracyMeters: 45,  // Loại bỏ mẫu GPS sai số > ±45m trước khi xét Geofence
  confirmSamples: 2,      // Yêu cầu 2 mẫu hợp lệ liên tiếp xác nhận chuyển trạng thái
  dwellTimeMs: 30000,     // 30 giây lưu trú liên tục trong vùng kích hoạt DWELL
};
