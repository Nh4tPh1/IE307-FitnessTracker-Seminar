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
| **Monitoring & Testing** | `@sentry/react-native` · `ErrorBoundary` · `tests/run_all_tests.js` · ESLint | Báo lỗi kèm source map EAS, tự động kiểm thử 83+ test cases + `tsc --noEmit` + `eslint`. |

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
│   │   │   ├── cloudSyncService.ts  # Đồng bộ 2 chiều SQLite <-> Supabase + TanStack Query hooks
│   │   │   ├── fetchClient.ts       # Fetch timeout + RequestRaceGuard (AbortController + generation)
│   │   │   ├── queryClient.ts       # TanStack QueryClient + AppState focusManager
│   │   │   └── supabaseClient.ts    # Khởi tạo Supabase client với adapter SecureStore
│   │   ├── database/
│   │   │   ├── localDb.ts           # expo-sqlite (user_profiles, workouts, geofences, geofence_events)
│   │   │   └── schemaContract.ts    # Hợp đồng schema, draft factory & sanitize routeSegmentsJson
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
│   └── run_all_tests.js             # Bộ 83 test cases tự động (Seminar + Tuần 1 + SQLite/Sync + i18n)
├── .env.example                     # Mẫu biến môi trường (KHÔNG commit file .env thật)
├── eslint.config.js                 # Cấu hình ESLint flat config chuẩn Expo SDK 58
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
npm test              # Chạy toàn bộ 83+ test cases tự động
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

## 📋 5. Phân công công việc & Nhánh Git

### ✅ Tuần 1 (Ngày 1–7) — **Đã hoàn thành & hợp nhất vào `main` (`c7134f3`)**

| Thành viên (Git handle) | Nhánh Tuần 1 | Nhiệm vụ đã hoàn thành trong Tuần 1 | Trạng thái |
| :--- | :--- | :--- | :---: |
| **TV1 — Nhật Phi** *(`Nh4tPh1` · Lead)* | `feat/sentry-verification` | Khung 4 Tab + MapLibre + Sentry test event + `schemaContract.ts` + merge PR Tuần 1. | ✅ Đã gộp `main` |
| **TV2** *(`FireceSpy` · Auth & Supabase)* | `feat/supabase-auth-schema` | 4 bảng Supabase + RLS + Database Trigger `on_auth_user_created` + `authService.ts` (kiểm tra trùng email). | ✅ Đã gộp `main` |
| **TV3** *(`Nam Trung` · SQLite & Sync)* | `feat/sqlite-cloud-sync` | CRUD `localDb.ts` đầy đủ + `cloudSyncService.ts` + pull-to-refresh sync + 8 test SQLite/Isolation/Sync. | ✅ Đã gộp `main` |
| **TV4 — Trí Thiện** *(`Tri Thien` · UI & i18n)* | `feat/theme-i18n-ui` | Token màu sắc, layout responsive màn hình nhỏ, đủ từ điển `VI/EN` + 2 test kiểm tra key i18n + `eslint.config.js`. | ✅ Đã gộp `main` |

---

### 🚀 Tuần 2 (Ngày 8–14): Nghiệp vụ Fitness, Multi-Geofence, Deep Link & Context-Aware Sensors

> **Cách bắt đầu Tuần 2 (Bắt buộc làm trước khi code):**
> Mỗi thành viên tạo **nhánh Tuần 2 mới từ `main` mới nhất** (không dùng lại nhánh Tuần 1 cũ) để tránh xung đột `package.json`:
> ```powershell
> git checkout main
> git pull origin main
> git checkout -b <ten-nhanh-tuan-2-cua-ban>
> ```
> ⚠️ **Quy tắc tránh xung đột Tuần 2:** Mỗi người chỉ sửa đúng nhóm file được phân công bên dưới; không tự ý sửa `package.json` / `package-lock.json` (nếu cần cài gói mới như `expo-sensors` hoặc `jest-expo`, báo Lead chốt cài tập trung bằng `npx expo install`).

| Thành viên (Git handle) | Nhánh làm việc Tuần 2 | File phụ trách chính | Nhiệm vụ chi tiết trong Tuần 2 | Tiêu chí nghiệm thu (DoD) |
| :--- | :--- | :--- | :--- | :--- |
| **TV1 — Nhật Phi** *(`Nh4tPh1` · Lead)* | **`feat/week2-tracking-haptics`** | `src/modules/gps/MapScreen.js`<br>`src/modules/gps/LocationService.js`<br>`src/modules/benchmark/batteryOptimizer.js`<br>`src/store/useTrackingStore.ts` | - Gắn thanh chọn môn tập (**Đi bộ / Chạy bộ / Đạp xe**) lên `MapScreen.js`, tính Calo real-time qua `fitnessCalculator.ts` (`MET × weightKg × hours` lấy `weightKg` từ `useAuthStore`).<br>- Bổ sung **`usePreventRemove`** cảnh báo xác nhận nếu bấm Back/thoát tab khi đang ghi (`RECORDING`).<br>- Tích hợp **`expo-haptics`** rung phản hồi khi Start / Pause / Resume / Finish / chạm Geofence.<br>- Khi bấm **`⏹ KẾT THÚC`**: gọi `createWorkoutRecordDraft()` $\to$ lưu `insertWorkout()` vào `localDb.ts`, gọi `invalidateUserFitnessQueries(uid)` và kích hoạt `syncUserData(uid)` nền.<br>- *(Mobile-first nâng cao)*: Kết hợp **`expo-sensors` (`Pedometer`)** + tốc độ GPS trong `batteryOptimizer.js` để tự động chuyển `HIGH_ACCURACY ↔ BALANCED_POWER` theo ngữ cảnh di chuyển (*Context-Aware Tracking*). | Chạy GPX `walk_route.gpx` hoặc đi bộ ngoài trời $\to$ bấm Kết thúc $\to$ Workout lưu vào SQLite và hiện ngay ở Home/History; bấm Back lúc đang ghi có hộp thoại chặn mất dữ liệu; tự chuyển mode pin theo chuyển động. |
| **TV2** *(`FireceSpy` · Multi-Geofence & Deep Link)* | **`feat/week2-multigeofence-deeplink`** | `src/modules/geofencing/geofenceEngine.js`<br>`src/modules/background/backgroundTask.js`<br>`src/modules/background/notificationHelper.js`<br>`src/screens/tracking/GeofenceManagerScreen.tsx` | - Nâng cấp `geofenceEngine.js` thành **`MultiGeofenceManager`**: quản lý danh sách nhiều Geofence nạp từ `getGeofencesForUser(uid)` trong `localDb.ts`, giữ nguyên bộ lọc nhiễu (`accuracy <= 45m`), `Confirm Samples = 2`, Hysteresis (`+15m`) và `DWELL >= 30s` độc lập cho từng `geofenceId`.<br>- Xây dựng **`GeofenceManagerScreen.tsx`**: chạm giữ (`onLongPress`) trên `FitnessMapView` để chọn tâm vùng mới, form **React Hook Form + Zod** nhập tên + bán kính (`50–500m`), bật/tắt `enabled`, `notifyOnEnter`, `notifyOnExit` và lưu SQLite (`upsertGeofence`, `toggleGeofenceEnabled`, `deleteGeofence`).<br>- Cập nhật `backgroundTask.js` & `notificationHelper.js`: ghi nhận sự kiện vào `insertGeofenceEvent(...)`, cấu hình Android Channel (không lộ PII ở màn hình khóa) và gắn Deep Link **`fitnesstracker://tracking`** vào payload thông báo. | Tạo/bật/tắt/xóa được nhiều vùng Geofence trên bản đồ; khi đi vào/dừng/ra vùng ở chế độ nền, thông báo nổ đúng tên vùng, lưu log vào SQLite và bấm vào thông báo mở thẳng màn Tracking. |
| **TV3** *(`Nam Trung` · Dashboard, Goals & Permissions)* | **`feat/week2-dashboard-goals`** | `src/screens/home/HomeDashboardScreen.tsx`<br>`src/screens/home/GoalSettingScreen.tsx`<br>`src/services/permissions/permissionHelper.ts`<br>`src/navigation/types.ts` & `MainTabNavigator.tsx` | - Hoàn thiện `HomeDashboardScreen.tsx` nối dữ liệu thật từ `localDb.ts` (`getDashboardSummary`, `getRecentGeofenceEvents`) qua **TanStack Query**: lời chào theo buổi, vòng tiến độ km tuần so với `weeklyGoalKm`, tổng Calo & thời gian hôm nay, nút *Bắt đầu nhanh* chọn sẵn môn sang tab Tracking, 3 sự kiện Geofence gần nhất.<br>- Xây dựng **`GoalSettingScreen.tsx`** dùng **React Hook Form + Zod** + **`usePreventRemove`** (cảnh báo khi `isDirty`) để cập nhật `weeklyGoalKm`, `weightKg`, `heightCm` $\to$ lưu `upsertUserProfile` vào SQLite và đồng bộ lên Supabase `profiles`.<br>- Viết **`permissionHelper.ts`** xin quyền theo ngữ cảnh (chỉ hỏi Location / Background Location / Notification khi người dùng vào tính năng liên quan, kèm hộp thoại giải thích và nút `Linking.openSettings()` nếu bị từ chối vĩnh viễn). | Số liệu Home Dashboard cập nhật khớp 100% ngay sau khi kết thúc buổi tập; sửa mục tiêu tuần đổi vòng tiến độ tức thì; từ chối quyền có nút mở thẳng Cài đặt hệ thống. |
| **TV4 — Trí Thiện** *(`Tri Thien` · Realtime, Testing Pyramid & i18n)* | **`feat/week2-realtime-tests`** | `src/services/api/cloudSyncService.ts`<br>`src/locales/vi.json` & `src/locales/en.json`<br>`tests/run_all_tests.js`<br>`jest.config.js` & `tests/*.test.ts(x)` | - Tích hợp **Supabase Realtime** trong `cloudSyncService.ts` (`supabase.channel(...)` lắng nghe `workouts`/`geofences` theo `user_id`) để tự động đồng bộ & `invalidateUserFitnessQueries(uid)` khi có thay đổi từ cloud.<br>- Cài đặt & cấu hình **`jest-expo` + `@testing-library/react-native`** (chuẩn bị Testing Pyramid cho Slide 09) chạy song song với `tests/run_all_tests.js`.<br>- Bổ sung bộ Unit Test cho toàn bộ logic Tuần 2: `fitnessCalculator.ts`, `MultiGeofenceManager` (đa vùng giao nhau), `authSchemas.ts`, `scrubText`, `RequestRaceGuard` và test dọn cache khi Logout.<br>- Rà soát & bổ sung toàn bộ key dịch `VI / EN` cho các màn Tuần 2 (`GeofenceManagerScreen`, `GoalSettingScreen`, Permission dialogs) bảo đảm 2 test kiểm tra parity i18n tiếp tục pass. | `npm test` đạt **`≥ 90` test cases** xanh toàn bộ + chạy được `npx jest`; thêm/xóa dữ liệu trên Supabase Dashboard tự cập nhật realtime về app; đổi `VI ↔ EN` chuẩn ở tất cả màn mới. |

> **🎯 Mốc Nghiệm thu Cuối Tuần 2 (Cuối Ngày 14):**  
> Chạy khép kín trên điện thoại Android (`.apk` dev): *Đăng nhập $\to$ Đặt mục tiêu ở `GoalSettingScreen` $\to$ Tạo Geofence mới trên `GeofenceManagerScreen` $\to$ Đi bộ/GPX ở `MapScreen` (tự chuyển mode pin + rung Haptics) $\to$ Bấm Kết thúc lưu SQLite + Sync Supabase $\to$ Dashboard & History cập nhật tức thì* — đồng thời **`npx tsc --noEmit` + `npm test` + `npx jest` pass 100%**.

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
