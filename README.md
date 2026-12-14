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
| **Core Seminar & Sensors** | `expo-location` · `expo-task-manager` · `expo-notifications` · `expo-battery` · `expo-sensors` · `expo-haptics` · `geolib` | Tracking foreground/background, Multi-Geofence (`150m+`, Hysteresis `+15m`, `accuracy <= 45m`, DWELL `30s`), Pedometer Context-Aware Pin. |
| **Monitoring & Testing** | `@sentry/react-native` · `ErrorBoundary` · `tests/run_all_tests.js` · ESLint | Báo lỗi kèm source map EAS, tự động kiểm thử 99+ test cases + `tsc --noEmit` + `eslint`. |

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
│   │   ├── HomeStackNavigator.tsx   # Stack Trang chủ -> Đặt mục tiêu tuần & chỉ số cơ thể
│   │   ├── MainTabNavigator.tsx     # Tab chính: Home – Tracking – History – Geofences – Profile
│   │   └── RootNavigator.tsx        # Điều hướng bảo vệ theo Auth FSM + kênh Supabase Realtime
│   ├── screens/
│   │   ├── auth/                    # authSchemas.ts (Zod), LoginScreen.tsx, RegisterScreen.tsx
│   │   ├── home/                    # HomeDashboardScreen.tsx, GoalSettingScreen.tsx (usePreventRemove)
│   │   ├── tracking/                # GeofenceManagerScreen.tsx (tạo/sửa/xóa đa vùng Geofence trên Map)
│   │   ├── history/                 # WorkoutHistoryScreen.tsx (FlatList, Pull-to-Refresh)
│   │   └── profile/                 # ProfileScreen.tsx (chỉ số cơ thể, đổi ngôn ngữ VI/EN, Sentry test)
│   ├── services/
│   │   ├── api/
│   │   │   ├── authService.ts       # Auth Supabase + SecureStore + Offline Demo + updateProfileMetrics
│   │   │   ├── cloudSyncService.ts  # Đồng bộ 2 chiều SQLite <-> Supabase + Supabase Realtime + TanStack Query
│   │   │   ├── fetchClient.ts       # Fetch timeout + RequestRaceGuard (AbortController + generation)
│   │   │   ├── queryClient.ts       # TanStack QueryClient + AppState focusManager
│   │   │   └── supabaseClient.ts    # Khởi tạo Supabase client với adapter SecureStore
│   │   ├── database/
│   │   │   ├── localDb.ts           # expo-sqlite (user_profiles, workouts, geofences, geofence_events)
│   │   │   └── schemaContract.ts    # Hợp đồng schema, draft factory & sanitize routeSegmentsJson
│   │   ├── monitoring/
│   │   │   └── sentry.ts            # Khởi tạo Sentry + scrubText (ẩn email/token/mật khẩu)
│   │   ├── permissions/
│   │   │   └── permissionHelper.ts  # Xin quyền theo ngữ cảnh + mở Cài đặt hệ thống (openSettings)
│   │   └── fitnessCalculator.ts     # Tính Calo (MET), Pace, Speed, format hiển thị
│   ├── store/
│   │   ├── useAuthStore.ts          # Zustand Auth FSM + updateUserMetrics
│   │   ├── useSettingsStore.ts      # Zustand Settings (VI/EN, defaultGpsMode) + useTranslation()
│   │   └── useTrackingStore.ts      # Zustand trạng thái môn tập, bước chân Pedometer & Context-Aware
│   ├── theme/
│   │   └── tokens.ts                # Bảng màu, spacing, radius, typography, useReduceMotion()
│   └── polyfill.js                  # Polyfill Expo EventEmitter cho Hermes JSI
├── tests/
│   └── run_all_tests.js             # Bộ 99 test cases tự động (Seminar + Tuần 1 + Tuần 2)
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
npm test              # Chạy toàn bộ 99+ test cases tự động
npx expo-doctor       # Kiểm tra tương thích cấu hình & gói Expo SDK 58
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

### 🏁 Tuần 3 (Ngày 15–21): Lịch sử UX (Swipe 5s Undo), Detail Replay, Camera/`Paths.document`, Analytics & Testing Pyramid

> ⚠️ **Quy tắc tránh conflict Tuần 3:** Giữ đúng danh sách file phụ trách bên dưới; mọi chuỗi chữ hiển thị mới bắt buộc phải có mặt đồng thời trong `src/locales/vi.json` và `src/locales/en.json` để test i18n tiếp tục pass `100%`.

| Thành viên (Git handle) | Nhánh làm việc Tuần 3 | File phụ trách chính | Nhiệm vụ chi tiết trong Tuần 3 | Tiêu chí nghiệm thu (DoD) |
| :--- | :--- | :--- | :--- | :--- |
| **TV1 — Nhật Phi** *(`Nh4tPh1` · Lead)* | **`feat/week3-detail-replay-share`** | `src/screens/history/WorkoutDetailScreen.tsx`<br>`src/navigation/HistoryStackNavigator.tsx`<br>`src/navigation/RootNavigator.tsx`<br>`src/navigation/linkingConfig.ts` & `types.ts` | - Cài tập trung gói Tuần 3 (`expo-image-picker`, `expo-image`, `expo-clipboard`, `jest-expo`, `@testing-library/react-native`) lên `main` + build lại Dev Client `.apk`.<br>- Xây dựng **`WorkoutDetailScreen.tsx`** (đặt ngoài Tabs ở `RootNavigator` để ẩn Bottom Tab Bar khi xem chi tiết, nhận `workoutId`): vẽ lại toàn bộ `routeSegments` trên `FitnessMapView` với `fitRoute()`.<br>- Dùng **`LayoutAnimation.configureNext`** đóng/mở danh sách chi tiết từng chặng Pause/Resume.<br>- Hiển thị ảnh check-in (`expo-image`), nút **Chia sẻ (`expo-sharing`)** & **Sao chép tóm tắt (`expo-clipboard`)**.<br>- Bổ sung Deep Link **`fitnesstracker://workout/:id`** trong `linkingConfig.ts` (fallback an toàn nếu ID không tồn tại). | Chạm vào 1 buổi tập từ Lịch sử hoặc mở deep link `fitnesstracker://workout/<id>` xem lại đúng lộ trình trên bản đồ; đóng/mở danh sách chặng mượt; bấm Chia sẻ & Sao chép hoạt động chuẩn. |
| **TV2** *(`FireceSpy` · History UX & Swipe Undo)* | **`feat/week3-history-ux-swipe-undo`** | `src/screens/history/WorkoutHistoryScreen.tsx`<br>`src/components/WorkoutCard.tsx`<br>`src/components/SwipeableWorkoutRow.tsx`<br>`src/components/FilterBottomSheet.tsx` | - Tối ưu danh sách Lịch sử (`FlatList` có **`getItemLayout`** / **`React.memo(WorkoutCard)`** + `onEndReached` pagination có guard).<br>- Thêm thanh tìm kiếm **debounce 300ms** + **`FilterBottomSheet`** lọc theo môn (`ALL/WALK/RUN/BIKE`) và mốc thời gian (giữ nguyên filter cũ nếu user bấm Cancel/Back).<br>- Hiện thực **Swipe-to-Delete kèm thanh Undo 5 giây** (`react-native-gesture-handler` + `react-native-reanimated`): vuốt để gọi `softDeleteWorkout` ngay trên UI, hiện snackbar đếm 5s cho phép bấm *Hoàn tác* (`restoreWorkout`), hết 5s mới đồng bộ xóa mềm lên Supabase qua `cloudSyncService.ts`. | Cuộn mượt với $> 100$ bản ghi; lọc & tìm kiếm không giật; vuốt xóa hiện thanh Hoàn tác 5 giây hoạt động đúng cả khi bấm Undo lẫn khi để tự xác nhận sync. |
| **TV3** *(`Nam Trung` · Media, Camera & Settings)* | **`feat/week3-profile-camera-settings`** | `src/services/media/mediaStorage.ts`<br>`src/screens/profile/ProfileScreen.tsx`<br>`src/screens/profile/SettingsScreen.tsx` (hoặc tích hợp stack Profile)<br>`src/modules/gps/MapScreen.js` *(chỉ gắn nút đính kèm ảnh Check-in sau khi kết thúc)* | - Xây dựng **`mediaStorage.ts`** dùng `expo-image-picker` + **`ImagePicker.getPendingResultAsync()`** (khôi phục nếu Android kill activity khi mở Camera) và copy ảnh từ `cache` sang **`Paths.document`** (`expo-file-system` SDK 58) để lưu bền vững.<br>- Gắn tính năng đổi **Avatar** ở `ProfileScreen.tsx` (chụp Camera hoặc chọn Thư viện, hiển thị bằng `expo-image`) và gắn tùy chọn đính kèm **ảnh Check-in buổi tập** (`photoLocalUri`) khi lưu Workout.<br>- Bổ sung phần **Cài đặt nâng cao**: Bottom Sheet chọn ngôn ngữ `VI/EN`, GPS mode mặc định (`HIGH_ACCURACY`/`BALANCED_POWER`), nút mở `Battery Benchmark` / `Diagnostics`. | Chụp/chọn Avatar và ảnh Check-in buổi tập xong, tắt hẳn app / xóa cache hệ thống mở lại ảnh vẫn còn nguyên; đổi GPS mặc định & ngôn ngữ cập nhật tức thì. |
| **TV4 — Trí Thiện** *(`Tri Thien` · Analytics, Skeleton & Testing Pyramid)* | **`feat/week3-analytics-testing-pyramid`** | `src/screens/history/AnalyticsScreen.tsx`<br>`src/components/SkeletonLoader.tsx`<br>`jest.config.js` & `tests/jest/*.test.tsx`<br>`.maestro/workout_flow.yaml`<br>`src/locales/vi.json` & `en.json` | - Xây dựng **`AnalyticsScreen.tsx`** (gắn nút mở từ History hoặc Home): thống kê 7 ngày / 4 tuần (tổng Km, Calo, Thời gian) + tỷ trọng `WALK / RUN / BIKE` đọc từ `localDb.ts`, có **`SkeletonLoader`** (timeout $\to$ Error + Retry) và Empty State.<br>- Hoàn thiện **Testing Pyramid (Slide 09)**: cấu hình `jest-expo` + `@testing-library/react-native` v14, viết **Component Test** (`getByRole`, `accessibilityState`) cho `LoginScreen`/`GoalSettingScreen`/`WorkoutCard` + **Integration Test** (mock repository test Loading / Empty / Error+Retry / Stale race).<br>- Tạo sẵn kịch bản E2E **Maestro** (`.maestro/workout_flow.yaml`) + cập nhật đầy đủ key `VI/EN` phát sinh ở Tuần 3. | Biểu đồ Analytics khớp 100% SQLite, không tràn chữ trên màn nhỏ; `npm test` + `npx jest` pass 100%; có sẵn file `.maestro/workout_flow.yaml` và test i18n parity vẫn xanh. |

> **⚠️ SCOPE FREEZE (Cuối Ngày 21 — Kết thúc Tuần 3):**  
> Sau khi merge đủ 4 nhánh Tuần 3 vào `main`, **ngừng thêm tính năng mới**. Toàn bộ Tuần 4 dành cho: **Build kép `.apk` (`preview`) + `.aab` (`production`), kiểm thử `.aab` bằng `bundletool`, Profiling React DevTools & Heap Snapshot (Slide 09), chạy Maestro + test thực địa, hoàn thiện Báo cáo & Slide bảo vệ**.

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
