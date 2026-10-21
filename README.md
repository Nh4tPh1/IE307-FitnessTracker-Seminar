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
2. **Geofencing Engine:** Thiết lập các vùng ảo (Circular Geofencing - ví dụ: khuôn viên trường UIT, công viên thể thao) và phát hiện sự kiện `ENTER`, `EXIT`, `DWELL`.
3. **Background & Notifications:** Tự động kích hoạt thông báo cục bộ (Local Push Notification) ngay cả khi ứng dụng đang chạy ngầm hoặc tắt màn hình.
4. **Battery Optimization & Benchmark:** Xử lý bài toán tiêu thụ năng lượng của cảm biến GPS (Distance Filter, Dynamic Polling), đo đạc và so sánh số liệu thực nghiệm.

---

## 👥 2. Phân công công việc (Ma trận trách nhiệm 4 thành viên)

Dự án được phân chia theo **Module chức năng dọc**. Mỗi thành viên phụ trách trọn vẹn: **Code + Soạn Báo cáo LaTeX + Làm Slide thuyết trình + Chuẩn bị Vấn đáp** cho phần việc của mình.

| Thành viên | Module đảm nhiệm | Nhiệm vụ Code chính | Nhánh Git (`branch`) |
| :--- | :--- | :--- | :--- |
| **Thành viên 1** | **GPS Core & Map Rendering** | Cấu hình quyền Location Native, hiển thị Map, vẽ lộ trình Polyline | `feature/gps-map` |
| **Thành viên 2** | **Geofencing Engine** | Công thức toán Haversine, logic kích hoạt Enter/Exit, xử lý chống nhiễu (GPS Drift) | `feature/geofence-engine` |
| **Thành viên 3** | **Background & Notifications** | Tích hợp TaskManager chạy ngầm, bắn thông báo khi thiết bị khóa màn hình | `feature/background-notif` |
| **Thành viên 4** | **Battery Benchmark & Testing** | Bộ lọc tọa độ tiết kiệm pin, tạo file GPX giả lập, đo đạc thông số pin và quay video demo | `feature/battery-benchmark` |

---

## 📂 3. Cấu trúc thư mục mã nguồn

```text
FitnessTrackerSeminar/
├── assets/                 # Hình ảnh, icons, splash screen
├── src/
│   ├── config/             # Cấu hình toạ độ vùng Geofence dùng chung
│   │   └── geofenceConfig.js
│   ├── modules/
│   │   ├── gps/            # [TV1] Quản lý GPS & Hiển thị bản đồ
│   │   │   ├── LocationService.js
│   │   │   └── MapScreen.js
│   │   ├── geofencing/     # [TV2] Giải thuật tính khoảng cách & trạng thái vùng
│   │   │   ├── geofenceEngine.js
│   │   │   └── GeofenceCircle.js
│   │   ├── background/     # [TV3] Tác vụ ngầm & Thông báo đẩy
│   │   │   ├── backgroundTask.js
│   │   │   └── notificationHelper.js
│   │   └── benchmark/      # [TV4] Tối ưu hóa năng lượng & Đo đạc hiệu năng
│   │       ├── batteryOptimizer.js
│   │       └── metricsLogger.js
│   └── App.js              # Giao diện chính tích hợp tất cả các module
├── app.json                # Cấu hình quyền truy cập (Permissions)
├── package.json
└── README.md