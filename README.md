# 📍 Fitness Tracker - Seminar: GPS & Geofencing in Mobile Apps

> **Môn học:** IE307 – Công nghệ lập trình đa nền tảng cho ứng dụng di động  
> **Lớp:** IE307.R11  
> **Giảng viên hướng dẫn:** ThS. Phạm Nhật Duy (`duypn@uit.edu.vn`)  
> **Chủ đề Seminar:** Ngữ cảnh và cảm biến trên thiết bị di động (Tập trung: **GPS & Geofencing**)  
> **Định hướng Đồ án cuối kỳ:** Ứng dụng theo dõi tập luyện thể thao (Fitness Tracking)

---

## 🎯 1. Mục tiêu dự án

Dự án này là sản phẩm thực nghiệm phục vụ cho **bài báo cáo Seminar**, đồng thời là **module cốt lõi (Core Engine)** cho đồ án cuối kỳ môn IE307:
1. **GPS Tracking:** Lấy tọa độ thời gian thực (Foreground & Background), vẽ lộ trình di chuyển (Polyline) trên bản đồ.
2. **Geofencing Engine:** Thiết lập các vùng ảo (Circular Geofencing - ví dụ: khuôn viên trường UIT) và phát hiện sự kiện `ENTER`, `EXIT`, `DWELL` kèm bộ lọc nhiễu `accuracy`, vùng đệm `Hysteresis`, và đối chiếu độc lập với `geolib`.
3. **Background & Notifications:** Tự động kích hoạt thông báo cục bộ (Local Push Notification) qua `expo-task-manager` (`startLocationUpdatesAsync` + `startGeofencingAsync`) ngay cả khi ứng dụng đang chạy ngầm hoặc tắt màn hình.
4. **Battery Optimization & Benchmark:** Xử lý bài toán tiêu thụ năng lượng của cảm biến GPS (Distance Filter, Dynamic Polling), đo đạc bằng `metricsLogger` và so sánh số liệu thực nghiệm.

---

## 👥 2. Phân công công việc (Ma trận trách nhiệm 4 thành viên)

Dự án được phân chia theo **Module chức năng dọc**. Mỗi thành viên phụ trách trọn vẹn: **Code + Soạn Báo cáo + Làm Slide thuyết trình + Chuẩn bị Vấn đáp** cho phần việc của mình.

| Thành viên | Module đảm nhiệm | Nhiệm vụ Code chính | Nhánh Git (`branch`) |
| :--- | :--- | :--- | :--- |
| **Thành viên 1** | **GPS Core & Map Rendering** | Cấu hình quyền Location Native, hiển thị Map, vẽ lộ trình Polyline | `feature/gps-map` |
| **Thành viên 2** | **Geofencing Engine** | Công thức toán Haversine, logic kích hoạt Enter/Exit/Dwell, Hysteresis, chống nhiễu GPS Drift & `geolib` | `feature/geofence-engine` |
| **Thành viên 3** | **Background & Notifications** | Tích hợp TaskManager (`startLocationUpdatesAsync` & `startGeofencingAsync`) chạy ngầm, bắn thông báo khi khóa màn hình | `feature/background-notif` |
| **Thành viên 4** | **Battery Benchmark & Testing** | Bộ lọc tọa độ tiết kiệm pin, tạo file GPX giả lập, đo đạc thông số pin (`metricsLogger`) và biểu đồ benchmark | `feature/battery-benchmark` |

---

## 📂 3. Cấu trúc thư mục mã nguồn

```text
FitnessTrackerSeminar/
├── assets/                 # Hình ảnh, icons, splash screen (android-icon-foreground, ...)
├── src/
│   ├── config/             # Cấu hình toạ độ vùng Geofence dùng chung
│   │   └── geofenceConfig.js
│   ├── modules/
│   │   ├── gps/            # [TV1] Quản lý GPS & Hiển thị bản đồ + Diagnostics modal
│   │   │   ├── LocationService.js
│   │   │   └── MapScreen.js
│   │   ├── geofencing/     # [TV2] Giải thuật tính khoảng cách, Hysteresis, DWELL & kiểm thử
│   │   │   ├── geoFenceHelper.js
│   │   │   ├── geofenceEngine.js
│   │   │   └── geofenceDiagnostics.js
│   │   ├── background/     # [TV3] Tác vụ ngầm & Thông báo đẩy
│   │   │   ├── backgroundTask.js
│   │   │   └── notificationHelper.js
│   │   └── benchmark/      # [TV4] Tối ưu hóa năng lượng & Đo đạc hiệu năng
│   │       ├── batteryOptimizer.js
│   │       ├── metricsLogger.js
│   │       └── gpx/        # Dữ liệu tuyến đường GPX và biểu đồ Benchmark
│   └── polyfill.js         # Polyfill Hermes JSI Expo EventEmitter
├── App.js                  # Giao diện gốc ứng dụng
├── index.js                # Entry point nạp polyfill & global background tasks
├── tests/
│   └── run_all_tests.js    # Bộ 53 kịch bản kiểm thử tự động (chạy qua `npm test`)
├── app.json                # Cấu hình quyền truy cập (Permissions) & Config Plugins
├── package.json
└── README.md
```
