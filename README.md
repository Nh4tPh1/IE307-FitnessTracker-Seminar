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
| **Platform & Language** | Expo SDK `58` · React Native `0.88.2` · React `19.3.0` · Incremental TypeScript | Giữ lõi Seminar `.js` ổn định (`allowJs: true`), viết module/UI/test mới bằng `.ts/.tsx`. |
| **Navigation** | `@react-navigation/native` v7 (`native-stack`, `bottom-tabs`) · `expo-linking` | `RootNavigator` $\to$ `AuthStack` / `MainTabNavigator` (5 Tab responsive bottom/sidebar, `backBehavior="history"`, Deep Link `fitnesstracker://`). |
| **State & Networking** | `zustand` · `@tanstack/react-query` · `fetchClient.ts` (`AbortController`, `RequestRaceGuard`) | Tách bạch Client State (Auth FSM, Tracking, i18n) và Server State (`AppState` focus refetch), chống race-condition. |
| **Forms, Auth & Security** | `react-hook-form` · `zod` · `expo-secure-store` · `@supabase/supabase-js` | Validation chéo trường, lưu phiên mã hóa trong Android Keystore (`SecureStore`), hỗ trợ Offline Auth Policy, lọc PII (`scrubText`). |
| **Offline-First DB & Map** | `expo-sqlite` · `@react-native-async-storage/async-storage` · `@maplibre/maplibre-react-native` v11 | Lưu cục bộ theo từng `user_id`; bản đồ vector native **OpenFreeMap** (0₫, không cần Google Maps API Key). |
| **Core Seminar & Sensors** | `expo-location` · `expo-task-manager` · `expo-notifications` · `expo-battery` · `expo-sensors` · `expo-haptics` · `geolib` | Tracking foreground/background, Multi-Geofence (`150m+`, Hysteresis `+15m`, `accuracy <= 45m`, DWELL `30s`), Pedometer Context-Aware Pin. |
| **Monitoring & Testing** | `@sentry/react-native` · `ErrorBoundary` · `tests/run_all_tests.js` · `jest` + RNTL v14 · `.maestro` · ESLint | Báo lỗi kèm source map EAS, tự động kiểm thử 113 test cases + 4 Jest/RNTL suites + Maestro E2E + `tsc --noEmit` + `eslint`. |

---

## 📂 2. Cấu trúc thư mục hiện tại

```text
FitnessTrackerandSeminar/
├── assets/                          # Icon, splash, adaptive icons (Android)
├── src/
│   ├── components/
│   │   ├── ErrorBoundary.tsx        # Bắt lỗi render React & khôi phục cây UI (Slide 09)
│   │   ├── FilterBottomSheet.tsx    # BottomSheet lọc lịch sử theo môn & khoảng thời gian
│   │   ├── FitnessMapView.tsx       # Bản đồ MapLibre Native + OpenFreeMap dùng chung
│   │   ├── SkeletonLoader.tsx       # Loading skeleton tôn trọng useReduceMotion()
│   │   ├── SwipeableWorkoutRow.tsx  # Vuốt xóa kèm Undo 5s (Reanimated + Gesture Handler)
│   │   ├── WorkoutCard.tsx          # Card buổi tập tối ưu React.memo + height cố định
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
│   │   ├── linkingConfig.ts         # Deep link schema: fitnesstracker://tracking|home|history|profile|workout/:id
│   │   ├── AuthStack.tsx            # Stack Đăng nhập / Đăng ký
│   │   ├── HistoryStackNavigator.tsx # Stack Lịch sử -> Thống kê & Xu hướng (Analytics)
│   │   ├── HomeStackNavigator.tsx   # Stack Trang chủ -> Đặt mục tiêu tuần & chỉ số cơ thể
│   │   ├── MainTabNavigator.tsx     # Tab chính: Home – Tracking – History – Geofences – Profile
│   │   └── RootNavigator.tsx        # Điều hướng bảo vệ theo Auth FSM + WorkoutDetail + Realtime
│   ├── screens/
│   │   ├── auth/                    # authSchemas.ts (Zod), LoginScreen.tsx, RegisterScreen.tsx
│   │   ├── home/                    # HomeDashboardScreen.tsx, GoalSettingScreen.tsx (usePreventRemove)
│   │   ├── tracking/                # GeofenceManagerScreen.tsx (tạo/sửa/xóa đa vùng Geofence trên Map)
│   │   ├── history/                 # WorkoutHistoryScreen.tsx, WorkoutDetailScreen.tsx, AnalyticsScreen.tsx
│   │   └── profile/                 # ProfileScreen.tsx (Avatar Paths.document, VI/EN, GPS mặc định, Sentry)
│   ├── services/
│   │   ├── analytics/               # analyticsHelper.ts (tổng hợp 7 ngày / 4 tuần & tỷ trọng môn)
│   │   ├── api/
│   │   │   ├── authService.ts       # Auth Supabase + SecureStore + Offline Demo + updateProfileMetrics
│   │   │   ├── cloudSyncService.ts  # Đồng bộ 2 chiều SQLite <-> Supabase + Supabase Realtime + TanStack Query
│   │   │   ├── fetchClient.ts       # Fetch timeout + RequestRaceGuard (AbortController + generation)
│   │   │   ├── queryClient.ts       # TanStack QueryClient + AppState focusManager
│   │   │   └── supabaseClient.ts    # Khởi tạo Supabase client với adapter SecureStore
│   │   ├── database/
│   │   │   ├── localDb.ts           # expo-sqlite (user_profiles, workouts, geofences, geofence_events)
│   │   │   └── schemaContract.ts    # Hợp đồng schema, draft factory & sanitize routeSegmentsJson
│   │   ├── media/
│   │   │   └── mediaStorage.ts      # expo-image-picker + getPendingResultAsync + lưu Paths.document
│   │   ├── monitoring/
│   │   │   └── sentry.ts            # Khởi tạo Sentry + scrubText (ẩn email/token/mật khẩu)
│   │   ├── permissions/
│   │   │   └── permissionHelper.ts  # Xin quyền theo ngữ cảnh + mở Cài đặt hệ thống (openSettings)
│   │   ├── sharing/
│   │   │   └── workoutDetailHelper.ts # Tính chặng Pause/Resume, format report, share/clipboard
│   │   └── fitnessCalculator.ts     # Tính Calo (MET), Pace, Speed, format hiển thị
│   ├── store/
│   │   ├── useAuthStore.ts          # Zustand Auth FSM + updateUserMetrics
│   │   ├── useSettingsStore.ts      # Zustand Settings (VI/EN, defaultGpsMode) + useTranslation()
│   │   └── useTrackingStore.ts      # Zustand trạng thái môn tập, bước chân Pedometer & Context-Aware
│   ├── theme/
│   │   └── tokens.ts                # Bảng màu, spacing, radius, typography, useReduceMotion()
│   └── polyfill.js                  # Polyfill Expo EventEmitter cho Hermes JSI
├── .maestro/
│   └── workout_flow.yaml            # Kịch bản E2E Maestro cho luồng tập luyện chính
├── tests/
│   ├── jest/                        # Bộ kiểm thử Testing Pyramid (Unit + Component + Integration RNTL)
│   └── run_all_tests.js             # Bộ 113 test cases tự động (Seminar + Tuần 1–4)
├── .env.example                     # Mẫu biến môi trường (KHÔNG commit file .env thật)
├── jest.config.js                   # Cấu hình Jest + jest-expo + RNTL v14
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

### Bước 4: Các lệnh kiểm tra bắt buộc trước khi mở Pull Request / Build
```powershell
npm run verify:all    # Chạy lần lượt: tsc --noEmit, expo lint, npm test (113 cases), jest (4 suites)
npx expo-doctor       # Kiểm tra 20/20 tương thích cấu hình & gói Expo SDK 58
```

> ⚠️ **Quy tắc cài thêm thư viện:** Luôn dùng **`npx expo install <tên-gói>`** (không dùng `npm install <tên-gói>` trực tiếp) để tránh lệch phiên bản React Native `0.88.2` / Expo SDK `58`.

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

### ✅ Tuần 2 (Ngày 8–14) — **Đã hoàn thành & hợp nhất vào `main` (`23f452d`)**

| Thành viên (Git handle) | Nhánh Tuần 2 | Nhiệm vụ đã hoàn thành trong Tuần 2 | Trạng thái |
| :--- | :--- | :--- | :---: |
| **TV1 — Nhật Phi** *(`Nh4tPh1` · Lead)* | `feat/week2-tracking-haptics` | Chọn môn (`WALK/RUN/BIKE`), Calo MET, `usePreventRemove`, `expo-haptics`, Context-Aware `expo-sensors` (`Pedometer`), lưu SQLite + Sync nền & Group 9 tests. | ✅ Đã gộp `main` |
| **TV2** *(`FireceSpy` · Multi-Geofence)* | `feat/week2-multigeofence-deeplink` | `MultiGeofenceManager`, `GeofenceManagerScreen.tsx` (chạm giữ map + form Zod), Android Private Channel + Deep Link `fitnesstracker://tracking` & Group 3 tests. | ✅ Đã gộp `main` |
| **TV3** *(`Nam Trung` · Dashboard & Goals)* | `feat/week2-dashboard-goals` | `HomeStackNavigator` + `GoalSettingScreen.tsx` (`usePreventRemove`, đồng bộ SQLite/SecureStore/Supabase), `HomeDashboardScreen.tsx`, `permissionHelper.ts` (`openSettings`) & Group 10 tests. | ✅ Đã gộp `main` |
| **TV4 — Trí Thiện** *(`Tri Thien` · Realtime & UI)* | `feat/week2-realtime-tests` | Supabase Realtime (`applyRealtimeChange`, `useRealtimeSync`), thiết kế lại UI `MapScreen.js` chuẩn `useSafeAreaInsets` + `tabular-nums` + full VI/EN & Group 8 tests. | ✅ Đã gộp `main` |

---

### 🔧 Việc cần làm TRƯỚC KHI thực hiện Tuần 3 (Bắt buộc cho cả nhóm)

1. **Đồng bộ mã nguồn `main` mới nhất (`23f452d`) và kiểm tra mốc xanh trên máy cá nhân:**
   ```powershell
   git checkout main
   git pull origin main
   npm install
   npx tsc --noEmit
   npm test          # Phải ra 99 PASSED, 0 FAILED trước khi bắt đầu code Tuần 3
   ```
2. **Lead cài tập trung các gói native/testing của Tuần 3 lên `main` TRƯỚC khi nhóm tách nhánh:**
   * Tuần 3 cần dùng thêm các module native (`expo-image-picker`, `expo-image`, `expo-clipboard`) và thư viện kiểm thử (`jest-expo`, `@testing-library/react-native`).
   * **Lead (`Nh4tPh1`)** chạy cài **1 lần duy nhất** bằng `npx expo install` rồi push thẳng lên `main`, sau đó **build lại 1 bản Development Build `.apk` mới (`--profile development`)** gửi cho cả nhóm cài:
     ```powershell
     npx expo install expo-image-picker expo-image expo-clipboard jest-expo @testing-library/react-native
     npx tsc --noEmit
     npm test
     npx eas-cli@latest build --platform android --profile development
     ```
   * ⚠️ **Lý do bắt buộc:** Nếu từng thành viên tự chạy `npm install` / `npx expo install` rải rác trên nhánh riêng sẽ bị xung đột `package-lock.json` và lỗi thiếu native module (`ExpoImagePicker` / `ExpoImage`) khi chạy trên `.apk` cũ.
3. **Bật Supabase Realtime cho bảng `workouts` và `geofences` (trên Supabase Dashboard):**
   * Vào **Supabase Dashboard → Database → Publications (`supabase_realtime`)** (hoặc **Table Editor → bật Realtime**), chắc chắn 2 bảng **`workouts`** và **`geofences`** đã bật phát sự kiện `INSERT/UPDATE/DELETE` để tính năng Realtime Sync của TV4 hoạt động thật trên 2 máy.
4. **Test thông suốt luồng Tuần 2 trên máy Android thật trước khi tách nhánh Tuần 3:**
   * Xác nhận luồng *Đăng nhập $\to$ `Đặt mục tiêu` (`GoalSettingScreen`) $\to$ Tạo vùng trên tab `Vùng GPS` $\to$ Chạy/đi bộ ở `Theo dõi` (thấy bước `Pedometer`, rung Haptics, bấm Kết thúc lưu SQLite) $\to$ Xem số liệu cộng vào `Trang chủ` & `Lịch sử`*.
5. **Tạo nhánh Tuần 3 mới sạch sẽ từ `main` (tuyệt đối không code tiếp trên nhánh Tuần 1 / Tuần 2 cũ):**
   ```powershell
   git checkout main
   git pull origin main
   git checkout -b <ten-nhanh-tuan-3-cua-ban>
   ```

---

### ✅ Tuần 3 (Ngày 15–21) — **Đã hoàn thành & hợp nhất vào `main` (`e1917f8`)**

| Thành viên (Git handle) | Nhánh Tuần 3 | Nhiệm vụ đã hoàn thành trong Tuần 3 | Trạng thái |
| :--- | :--- | :--- | :---: |
| **TV1 — Nhật Phi** *(`Nh4tPh1` · Lead)* | `feat/week3-detail-replay-share` | Cài tập trung gói Tuần 3 + `WorkoutDetailScreen.tsx` (replay `fitRoute()`, `LayoutAnimation`, chia sẻ/sao chép, deep link `fitnesstracker://workout/:workoutId`) & Group 11 tests. | ✅ Đã gộp `main` |
| **TV2** *(`FireceSpy` · History UX)* | `feat/week3-history-ux-swipe-undo` | `WorkoutHistoryScreen.tsx` (debounce 300ms, `getItemLayout`, pagination guard), `FilterBottomSheet.tsx`, `SwipeableWorkoutRow.tsx` (vuốt xóa + Hoàn tác 5s). | ✅ Đã gộp `main` |
| **TV3** *(`Nam Trung` · Media & Settings)* | `feat/week3-profile-camera-settings` | `mediaStorage.ts` (`ImagePicker.getPendingResultAsync` + lưu bền vững `Paths.document`), Avatar & ảnh check-in `ProfileScreen.tsx`, chọn ngôn ngữ `VI/EN` & GPS mode mặc định. | ✅ Đã gộp `main` |
| **TV4 — Trí Thiện** *(`Tri Thien` · Analytics & Pyramid)* | `feat/week3-analytics-testing-pyramid` | `AnalyticsScreen.tsx` + `analyticsHelper.ts`, `SkeletonLoader.tsx`, `HistoryStackNavigator.tsx`, Testing Pyramid (`jest-expo` + RNTL v14: Unit/Component/Integration), `.maestro/workout_flow.yaml` & Group 12 tests. | ✅ Đã gộp `main` |

---

### ✅ Tuần 4 (Ngày 22–28) — **Scope Freeze, Release Verification & Chuẩn bị Build/Bảo vệ (`main`)**

> **⚠️ SCOPE FREEZE:** Ngừng thêm tính năng mới; toàn bộ Tuần 4 tập trung tối ưu chất lượng, đồng bộ SDK 58, kiểm thử phát hành và đóng gói `.apk` + `.aab`.

| Hạng mục Tuần 4 | Chi tiết thực hiện & Kiểm chứng | Trạng thái |
| :--- | :--- | :---: |
| **1. Đồng bộ SDK 58 (`expo-doctor`)** | Chạy `npx expo install --fix` đồng bộ `expo`, `react-native`, `react-native-screens`, `react-native-worklets` và các module Expo đạt **20/20 checks passed**. | ✅ Hoàn tất |
| **2. Kiểm tra tĩnh & React Compiler (ESLint)** | Cài chuẩn `eslint` + `eslint-config-expo`, xử lý sạch 100% lỗi React hooks/purity/refs/immutability (`MapScreen.js`, `FilterBottomSheet.tsx`, `SkeletonLoader.tsx`, `SwipeableWorkoutRow.tsx`, `AnalyticsScreen.tsx`, `WorkoutHistoryScreen.tsx`, `ProfileScreen.tsx`) -> `npm run lint` **0 errors**. | ✅ Hoàn tất |
| **3. Khớp Maestro, Multi-Geofence & Bảo vệ artifact** | Đồng bộ `appId: com.uit.ie307.fitnesstrackerseminar` trong `.maestro/workout_flow.yaml`, tích hợp `multiGeofenceManager` + `distanceInterval` cho Foreground `MapScreen.js`, đồng bộ xóa Geofence/Workout hai chiều, nâng tương phản WCAG AA (`>= 4.5:1`), bổ sung **Group 13 Release Readiness** (`113 PASSED, 0 FAILED`) & script `npm run verify:all`. | ✅ Hoàn tất |
| **4. Đóng gói & Kiểm thử thực địa cuối kỳ** | Chạy `npx expo export --platform android` kiểm chứng Hermes bundle; chạy EAS Build xuất `.apk` (`preview`) & `.aab` (`production`), test thực địa trên Android thật & hoàn thiện slide bảo vệ. | 🚀 Sẵn sàng Build |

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
