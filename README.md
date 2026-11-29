# 🏃 Fitness Tracker — Đồ án Cuối kỳ IE307

> **Môn học:** IE307.R11 – Công nghệ lập trình đa nền tảng cho ứng dụng di động (UIT – ĐHQG TP.HCM)  
> **Giảng viên hướng dẫn:** ThS. Phạm Nhật Duy (`duypn@uit.edu.vn`)  
> **Nhánh đóng băng phần Seminar:** `seminar` (commit `54aacd7`)  
> **Nhánh phát triển Đồ án Cuối kỳ:** `main`  

---

## 🎯 1. Tổng quan & Kiến trúc hệ thống

Ứng dụng **Fitness Tracker** kế thừa trọn vẹn lõi **GPS Tracking, Geofencing (Hysteresis + Confirm Samples + DWELL), Background TaskManager, Local Notification và Battery Benchmark** từ giai đoạn Seminar, mở rộng thành ứng dụng theo dõi tập luyện hoàn chỉnh bám sát giáo trình **IE307 (Slide 01–09)**:

| Lớp kiến trúc | Công nghệ / Thư viện sử dụng | Vai trò chính |
| :--- | :--- | :--- |
| **Platform & Language** | Expo SDK `58` · React Native `0.88.1` · React `19.3.0` · Incremental TypeScript | Giữ lõi Seminar `.js` ổn định (`allowJs: true`), viết module/UI/test mới bằng `.ts/.tsx`. |
| **Navigation** | `@react-navigation/native` v7 (`native-stack`, `bottom-tabs`) · `expo-linking` | `RootNavigator` $\to$ `AuthStack` / `MainTabNavigator` (4 Tab responsive bottom/sidebar, `backBehavior="history"`, Deep Link `fitnesstracker://`). |
| **State & Networking** | `zustand` · `@tanstack/react-query` · `fetchClient.ts` (`AbortController`, `RequestRaceGuard`) | Tách bạch Client State (Auth FSM, Tracking, i18n) và Server State (`AppState` focus refetch), chống race-condition. |
| **Forms, Auth & Security** | `react-hook-form` · `zod` · `expo-secure-store` · `@supabase/supabase-js` | Validation chéo trường, lưu phiên mã hóa trong Android Keystore (`SecureStore`), hỗ trợ Offline Auth Policy, lọc PII (`scrubText`). |
| **Offline-First DB & Map** | `expo-sqlite` · `@react-native-async-storage/async-storage` · `@maplibre/maplibre-react-native` v11 | Lưu cục bộ theo từng `user_id`; bản đồ vector native **OpenFreeMap** (0₫, không cần Google Maps API Key). |
| **Core Seminar & Sensors** | `expo-location` · `expo-task-manager` · `expo-notifications` · `expo-battery` · `expo-haptics` · `geolib` | Tracking foreground/background, Geofence UIT (`150m`, Hysteresis `+15m`, `accuracy <= 45m`, DWELL `30s`), Benchmark pin. |
| **Monitoring & Testing** | `@sentry/react-native` · `ErrorBoundary` · `tests/run_all_tests.js` · `npx expo-doctor` | Báo lỗi kèm source map EAS, tự động kiểm thử 70+ test cases + typecheck `tsc --noEmit`. |

---

## 📂 2. Cấu trúc thư mục hiện tại

```text
FitnessTrackerandSeminar/
├── assets/                          # Icon, splash, adaptive icons (Android)
├── src/
│   ├── components/
│   │   ├── ErrorBoundary.tsx        # Bắt lỗi render React & khôi phục cây UI (Slide 09)
│   │   ├── FitnessMapView.tsx       # Bản đồ MapLibre Native + OpenFreeMap dùng chung
│   │   └── mapGeoJson.ts            # Sinh GeoJSON Polygon (Geofence) & LineString lộ trình
│   ├── config/
│   │   ├── activityTypes.ts         # Hệ số MET: WALK (3.5), RUN (9.8), BIKE (7.5)
│   │   ├── env.ts                   # Đọc biến EXPO_PUBLIC_* (Supabase, Sentry, Map style)
│   │   └── geofenceConfig.js        # Cấu hình vùng mẫu UIT (150m, Hysteresis, DWELL)
│   ├── locales/
│   │   ├── vi.json                  # Từ điển Tiếng Việt
│   │   ├── en.json                  # Từ điển Tiếng Anh
│   │   └── i18n.ts                  # Hàm translate() có nội suy tham số
│   ├── modules/                     # [KẾ THỪA SEMINAR]
│   │   ├── background/              # backgroundTask.js, notificationHelper.js
│   │   ├── benchmark/               # batteryOptimizer.js, metricsLogger.js, gpx/*
│   │   ├── geofencing/              # geoFenceHelper.js, geofenceEngine.js, geofenceDiagnostics.js
│   │   └── gps/                     # LocationService.js, MapScreen.js (gắn FitnessMapView)
│   ├── navigation/
│   │   ├── types.ts                 # Khai báo route params an toàn kiểu (serializable)
│   │   ├── linkingConfig.ts         # Deep link schema: fitnesstracker://tracking|home|history|profile
│   │   ├── AuthStack.tsx            # Stack Đăng nhập / Đăng ký
│   │   ├── MainTabNavigator.tsx     # 4 Tab: Home – Tracking – History – Profile
│   │   └── RootNavigator.tsx        # Điều hướng bảo vệ theo Auth State Machine
│   ├── screens/
│   │   ├── auth/                    # authSchemas.ts (Zod), LoginScreen.tsx, RegisterScreen.tsx
│   │   ├── home/                    # HomeDashboardScreen.tsx (tiến độ tuần, thống kê ngày, Geofence)
│   │   ├── history/                 # WorkoutHistoryScreen.tsx (FlatList, Pull-to-Refresh)
│   │   └── profile/                 # ProfileScreen.tsx (chỉ số cơ thể, đổi ngôn ngữ VI/EN, Đăng xuất)
│   ├── services/
│   │   ├── api/
│   │   │   ├── authService.ts       # Auth Supabase + SecureStore + Offline Demo + Single-flight refresh
│   │   │   ├── fetchClient.ts       # Fetch timeout + RequestRaceGuard (AbortController + generation)
│   │   │   ├── queryClient.ts       # TanStack QueryClient + AppState focusManager
│   │   │   └── supabaseClient.ts    # Khởi tạo Supabase client với adapter SecureStore
│   │   ├── database/
│   │   │   └── localDb.ts           # expo-sqlite (user_profiles, workouts, geofences, geofence_events)
│   │   ├── monitoring/
│   │   │   └── sentry.ts            # Khởi tạo Sentry + scrubText (ẩn email/token/mật khẩu)
│   │   └── fitnessCalculator.ts     # Tính Calo (MET), Pace, Speed, format hiển thị
│   ├── store/
│   │   ├── useAuthStore.ts          # Zustand Auth FSM (RESTORING_SESSION / AUTHENTICATED / ...)
│   │   ├── useSettingsStore.ts      # Zustand Settings (VI/EN, defaultGpsMode) + useTranslation()
│   │   └── useTrackingStore.ts      # Zustand trạng thái môn tập & phiên ghi GPS
│   ├── theme/
│   │   └── tokens.ts                # Bảng màu, spacing, radius, typography, useReduceMotion()
│   └── polyfill.js                  # Polyfill Expo EventEmitter cho Hermes JSI
├── tests/
│   └── run_all_tests.js             # Bộ 70 test cases tự động (Seminar + Tuần 1 + MapLibre GeoJSON)
├── .env.example                     # Mẫu biến môi trường (KHÔNG commit file .env thật)
├── App.js                           # Entry bọc GestureHandler, SafeArea, QueryClient, ErrorBoundary
├── index.js                         # Nạp polyfill & backgroundTask ở mức gốc ứng dụng
├── app.json                         # Quyền Android/iOS, scheme fitnesstracker & Expo config plugins
├── eas.json                         # Profile build: development (.apk), preview (.apk), production (.aab)
├── tsconfig.json                    # Cấu hình TypeScript strict + allowJs
└── package.json
```

---

## ⚙️ 3. Hướng dẫn Cài đặt & Chạy thử cho Thành viên

> **Lưu ý quan trọng:** Ứng dụng sử dụng `@maplibre/maplibre-react-native` và Background Location nên **chạy bằng Expo Development Build (`.apk` dev)**, **KHÔNG dùng Expo Go**.

### Bước 1: Kéo mã nguồn & Cài thư viện
```powershell
git clone https://github.com/Nh4tPh1/IE307-FitnessTracker-Seminar.git
cd IE307-FitnessTracker-Seminar
git checkout main
git pull origin main
npm install
```

### Bước 2: Cấu hình biến môi trường `.env`
1. Tạo file `.env` từ mẫu (file `.env` đã nằm trong `.gitignore`, không đẩy lên GitHub):
   ```powershell
   Copy-Item .env.example .env
   ```
2. Xin Lead bộ giá trị `.env` của nhóm (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_SENTRY_DSN`) dán vào `.env`.  
   *(Nếu chưa điền Supabase trong `.env`, bạn vẫn test cục bộ ngay được bằng nút **"Dùng nhanh tài khoản Offline (Demo)"** trên màn hình Đăng nhập).*

### Bước 3: Cài Development Build `.apk` (chỉ làm 1 lần)
* Tải file `.apk` bản **Development** do Lead gửi (hoặc tự chạy `npx eas-cli@latest build --platform android --profile development`) và cài vào điện thoại Android thật / Android Emulator.
* Từ đó về sau, mỗi lần code chỉ cần chạy Metro kết nối vào app đã cài:
  ```powershell
  npm run dev
  ```
  *(Tương đương `npx expo start --dev-client`)*.

### Bước 4: Các lệnh kiểm tra bắt buộc trước khi mở Pull Request
```powershell
npx tsc --noEmit      # Kiểm tra kiểu TypeScript (phải ra 0 lỗi)
npm test              # Chạy toàn bộ 70 test cases tự động
npx expo-doctor       # Kiểm tra tương thích cấu hình & gói Expo SDK 58 (20/20 passed)
```

> ⚠️ **Quy tắc cài thêm thư viện:** Luôn dùng **`npx expo install <tên-gói>`** (không dùng `npm install <tên-gói>` trực tiếp) để tránh lệch phiên bản React Native `0.88.1` / Expo SDK `58`.

---

## 🌿 4. Cấu trúc GitHub & Quy trình làm việc nhóm

* **`seminar`** (`54aacd7`): Nhánh đóng băng code Seminar — **tuyệt đối không commit thêm**.
* **`main`**: Nhánh tích hợp chính của Đồ án cuối kỳ — luôn giữ xanh `tsc --noEmit` + `npm test`.
* **5 nhánh `feature/*` cũ của Seminar**: Giữ nguyên làm lịch sử đóng góp Seminar (không code đồ án mới lên các nhánh này).
* **4 nhánh Đồ án Tuần 1 (đã được Lead tạo sẵn từ `main` trên GitHub):** Mỗi thành viên chỉ việc kéo về và chuyển sang nhánh được phân công, làm xong mở **Pull Request (PR)** về `main` để Lead review và merge. Không bao giờ commit file `.env`, `.apk`, `.aab` lên git.

```powershell
# Lệnh dành cho từng thành viên sau khi clone / pull main:
git fetch origin
git checkout <ten-nhanh-duoc-phan-cong>
```

---

## 📋 5. Phân công công việc & Nhánh Git Tuần 1 (Ngày 1–7)

| Thành viên (Git handle) | Nhánh làm việc cố định | Nhiệm vụ cụ thể trong Tuần 1 | Kết quả nghiệm thu |
| :--- | :--- | :--- | :--- |
| **TV1 — Nhật Phi** *(`Nh4tPh1` · Lead)* | **`feat/sentry-verification`** | - Đẩy bộ khung Tuần 1 lên `main`, tạo sẵn 4 nhánh Tuần 1 và khóa nhánh `seminar` trên GitHub.<br>- Tạo event lỗi thử có kiểm soát để xác nhận dashboard Sentry nhận đúng report.<br>- Review/merge PR cuối Tuần 1; chốt schema `WorkoutRecord` & `GeofenceRecord` trong `src/services/database/localDb.ts` chuẩn bị cho Tuần 2 ghép vào `MapScreen.js`. | Cả nhóm `checkout` nhánh chạy mượt Development Build; Sentry hiển thị event test; `main` sạch và xanh 100%. |
| **TV2** *(`FireceSpy` · Auth & Supabase)* | **`feat/supabase-auth-schema`** | - Xác nhận 4 bảng (`profiles`, `workouts`, `geofences`, `geofence_events`) + Row Level Security (RLS) trên Supabase.<br>- Hoàn thiện lưu/cập nhật bảng `profiles` trên Supabase ngay khi đăng ký (`authService.ts`).<br>- Kiểm thử đầy đủ luồng Đăng ký $\to$ Tắt Wi-Fi mở lại app (Offline Auth) $\to$ Đăng xuất $\to$ Đăng nhập lại. | Đăng ký/đăng nhập lưu thật lên Supabase `profiles`; giữ phiên tốt khi mất mạng; đăng xuất dọn sạch cache. |
| **TV3** *(`Nam Trung` · SQLite & Sync)* | **`feat/sqlite-cloud-sync`** | - Mở rộng `src/services/database/localDb.ts`: bổ sung CRUD cho `geofences` (thêm/sửa/bật-tắt/xóa), `insertGeofenceEvent`, `softDeleteWorkout` / `restoreWorkout` (phục vụ Tuần 2–3).<br>- Xây dựng `src/services/api/cloudSyncService.ts` dùng **TanStack Query** + `fetchClient.ts` đồng bộ bản ghi `synced = 0 → 1` lên Supabase.<br>- Bổ sung test kiểm tra cách ly dữ liệu giữa các `user_id`. | Đọc/ghi/xóa dữ liệu SQLite ổn định kể cả khi tắt mạng; 2 tài khoản khác nhau không thấy dữ liệu của nhau. |
| **TV4 — Trí Thiện** *(`Tri Thien` · UI & i18n)* | **`feat/theme-i18n-ui`** | - Rà soát và hoàn thiện giao diện `LoginScreen.tsx`, `RegisterScreen.tsx`, `HomeDashboardScreen.tsx`, `WorkoutHistoryScreen.tsx`, `ProfileScreen.tsx` theo `src/theme/tokens.ts`.<br>- Bổ sung đầy đủ key dịch trong `src/locales/vi.json` và `src/locales/en.json`.<br>- Kiểm tra responsive trên các kích thước màn hình Android khác nhau + chạy `npx expo lint` / `npx expo-doctor`. | Đổi `VI ↔ EN` chuẩn mọi text hiển thị; giao diện gọn đẹp không tràn chữ trên màn hình nhỏ. |

---

## 📦 6. Lệnh Build Sản phẩm nộp cuối kỳ (`.apk` & `.aab`)

Cấu hình trong `eas.json` đã thiết lập sẵn 3 profile dùng chung Keystore Android (`Build Credentials xrbuA9ZwR_`):

* **Build Development Client (cài dev test nội bộ):**
  ```powershell
  npx eas-cli@latest build --platform android --profile development
  ```
* **Build file `.apk` cài trực tiếp để test thực địa & nộp bài:**
  ```powershell
  npx eas-cli@latest build --platform android --profile preview
  ```
* **Build file `.aab` (Android App Bundle) nộp theo yêu cầu giảng viên:**
  ```powershell
  npx eas-cli@latest build --platform android --profile production
  ```
