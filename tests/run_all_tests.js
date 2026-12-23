const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PROJECT_DIR = path.resolve(__dirname, '..');
const ts = require(path.join(PROJECT_DIR, 'node_modules/typescript'));
const babel = require(path.join(PROJECT_DIR, 'node_modules/@babel/core'));
const transformModulesCommonJs = require(path.join(
  PROJECT_DIR,
  'node_modules/@babel/plugin-transform-modules-commonjs'
));

let passed = 0;
let failed = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`  ✅ PASS: ${testName}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${testName}`);
    failed++;
  }
}

const mockState = {
  scheduledNotifications: [],
  taskCallbacks: {},
  startedLocationUpdates: [],
  startedGeofencing: [],
  stoppedTasks: [],
  writtenFiles: [],
  sharedFiles: [],
  secureStore: {},
};

function createNativeMocks(mockAppState = { currentState: 'background' }) {
  return {
    'react-native': {
      AppState: Object.assign(mockAppState, {
        addEventListener: () => ({ remove: () => {} }),
      }),
      Platform: { OS: 'android' },
      Alert: { alert: () => {} },
      Linking: { openSettings: async () => {} },
      Share: { share: async () => ({ action: 'sharedAction' }) },
    },
    'expo-location': {
      Accuracy: { Balanced: 3, High: 4, BestForNavigation: 6 },
      GeofencingEventType: { Enter: 1, Exit: 2 },
      getForegroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
      getBackgroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
      requestForegroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
      requestBackgroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
      startLocationUpdatesAsync: async (name, opts) => {
        mockState.startedLocationUpdates.push({ name, opts });
      },
      stopLocationUpdatesAsync: async (name) => {
        mockState.stoppedTasks.push(name);
      },
      startGeofencingAsync: async (name, regions) => {
        mockState.startedGeofencing.push({ name, regions });
      },
      stopGeofencingAsync: async (name) => {
        mockState.stoppedTasks.push(name);
      },
    },
    'expo-task-manager': {
      defineTask: (name, fn) => {
        mockState.taskCallbacks[name] = fn;
      },
      isTaskRegisteredAsync: async (name) => Boolean(mockState.taskCallbacks[name]),
    },
    'expo-notifications': {
      AndroidImportance: { HIGH: 5 },
      AndroidNotificationVisibility: { PRIVATE: 0, PUBLIC: 1, SECRET: -1 },
      setNotificationHandler: () => {},
      setNotificationChannelAsync: async () => {},
      getPermissionsAsync: async () => ({ status: 'granted' }),
      requestPermissionsAsync: async () => ({ status: 'granted' }),
      scheduleNotificationAsync: async (payload) => {
        mockState.scheduledNotifications.push(payload);
      },
    },
    'expo-battery': {
      getBatteryLevelAsync: async () => 0.85,
    },
    'expo-file-system': {
      Paths: { document: 'file:///mock/documents', cache: 'file:///mock/cache' },
      File: class MockFile {
        constructor(dir, name) {
          this.uri = `${dir}/${name}`;
        }
        create() {}
        async write(data) {
          mockState.writtenFiles.push({ uri: this.uri, data });
        }
      },
    },
    'expo-sharing': {
      isAvailableAsync: async () => true,
      shareAsync: async (uri) => {
        mockState.sharedFiles.push(uri);
      },
    },
    'expo-clipboard': {
      setStringAsync: async (text) => {
        mockState.copiedText = text;
        return true;
      },
    },
    'expo-linking': {
      createURL: (p = '') => `fitnesstracker://${String(p).replace(/^\//, '')}`,
    },
    'expo-image': {
      Image: () => null,
    },
    'expo-secure-store': {
      getItemAsync: async (key) => mockState.secureStore[key] ?? null,
      setItemAsync: async (key, val) => {
        mockState.secureStore[key] = val;
      },
      deleteItemAsync: async (key) => {
        delete mockState.secureStore[key];
      },
    },
    'expo-sqlite': {
      openDatabaseAsync: async () => {
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(':memory:');
        return {
          execAsync: async (sql) => db.exec(sql),
          runAsync: async (sql, ...params) => db.prepare(sql).run(...params),
          getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...params) ?? null,
          getAllAsync: async (sql, ...params) => db.prepare(sql).all(...params),
        };
      },
    },
    'expo-haptics': {
      impactAsync: async () => {},
      notificationAsync: async () => {},
      ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
      NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
    },
    'expo-sensors': {
      Pedometer: {
        isAvailableAsync: async () => true,
        requestPermissionsAsync: async () => ({ status: 'granted' }),
        watchStepCount: (cb) => {
          mockState.pedometerCallback = cb;
          return { remove: () => { mockState.pedometerRemoved = true; } };
        },
      },
    },
    '@react-native-async-storage/async-storage': {
      getItem: async () => null,
      setItem: async () => {},
      removeItem: async () => {},
    },
    '@tanstack/react-query': {
      QueryClient: class MockQueryClient {
        invalidateQueries() {
          return Promise.resolve();
        }
      },
      focusManager: { setFocused: () => {} },
      useQuery: () => ({ data: undefined, isLoading: false, refetch: async () => {} }),
      useMutation: () => ({ mutateAsync: async () => {}, isPending: false }),
    },
  };
}

function createModuleLoader() {
  const cache = new Map();
  const mockAppState = { currentState: 'background' };
  const mocks = createNativeMocks(mockAppState);

  function loadModule(filePath) {
    const candidates = [filePath, `${filePath}.ts`, `${filePath}.tsx`, `${filePath}.js`, `${filePath}.json`];
    const resolved = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) ?? null;

    if (!resolved) {
      throw new Error(`Cannot resolve module: ${filePath}`);
    }
    const norm = path.resolve(resolved);
    if (cache.has(norm)) return cache.get(norm).exports;

    const src = fs.readFileSync(norm, 'utf8');
    if (norm.endsWith('.json')) {
      const parsed = JSON.parse(src);
      cache.set(norm, { exports: parsed });
      return parsed;
    }

    const mod = { exports: {} };
    cache.set(norm, mod);

    const code =
      norm.endsWith('.ts') || norm.endsWith('.tsx')
        ? ts.transpileModule(src, {
            fileName: norm,
            compilerOptions: {
              module: ts.ModuleKind.CommonJS,
              target: ts.ScriptTarget.ES2020,
              esModuleInterop: true,
              resolveJsonModule: true,
            },
          }).outputText
        : babel.transformSync(src, {
            filename: norm,
            plugins: [transformModulesCommonJs],
          }).code;

    const localRequire = (req) => {
      if (mocks[req]) return mocks[req];
      if (req.startsWith('.')) {
        return loadModule(path.resolve(path.dirname(norm), req));
      }
      return require(path.join(PROJECT_DIR, 'node_modules', req));
    };

    const fn = new vm.Script(
      `(function(exports, require, module, __filename, __dirname) {\n${code}\n})`
    );
    fn.runInThisContext()(mod.exports, localRequire, mod, norm, path.dirname(norm));
    return mod.exports;
  }

  return { loadModule, mockAppState };
}

async function runTests() {
  console.log('====================================================');
  console.log('🧪 RUNNING COMPREHENSIVE AUTOMATED SELF-TEST SUITE');
  console.log('   Fitness Tracker & Seminar Project (IE307.R11)   ');
  console.log('====================================================\n');

  const { loadModule: load, mockAppState } = createModuleLoader();
  const { calculateDistance, isInsideGeofence } = load(
    path.join(PROJECT_DIR, 'src/modules/geofencing/geoFenceHelper.js')
  );
  const { UIT_GEOFENCE } = load(
    path.join(PROJECT_DIR, 'src/config/geofenceConfig.js')
  );
  const {
    checkGeofence,
    detectGeofenceEntry,
    detectGeofenceExit,
    GeofenceMonitor,
    uitGeofenceMonitor,
  } = load(path.join(PROJECT_DIR, 'src/modules/geofencing/geofenceEngine.js'));
  const { batteryOptimizer } = load(
    path.join(PROJECT_DIR, 'src/modules/benchmark/batteryOptimizer.js')
  );
  const { metricsLogger } = load(
    path.join(PROJECT_DIR, 'src/modules/benchmark/metricsLogger.js')
  );
  const bgMod = load(
    path.join(PROJECT_DIR, 'src/modules/background/backgroundTask.js')
  );
  const geolib = require(path.join(PROJECT_DIR, 'node_modules/geolib'));

  console.log('📦 TEST GROUP 1: Haversine Math & Geolib Cross-Check');
  const KTX = { latitude: 10.8783, longitude: 106.8061 };

  const distSame = calculateDistance(
    UIT_GEOFENCE.latitude,
    UIT_GEOFENCE.longitude,
    UIT_GEOFENCE.latitude,
    UIT_GEOFENCE.longitude
  );
  assert(distSame === 0, 'Distance between identical points is 0m');

  const distKtxToUit = calculateDistance(
    KTX.latitude,
    KTX.longitude,
    UIT_GEOFENCE.latitude,
    UIT_GEOFENCE.longitude
  );
  const geolibKtxToUit = geolib.getDistance(KTX, {
    latitude: UIT_GEOFENCE.latitude,
    longitude: UIT_GEOFENCE.longitude,
  });
  assert(
    distKtxToUit > 900 && distKtxToUit < 1100,
    `Distance KTX to UIT is ~980m (${Math.round(distKtxToUit)}m)`
  );
  assert(
    Math.abs(distKtxToUit - geolibKtxToUit) < 5,
    `Haversine matches geolib within 5m (diff=${Math.abs(distKtxToUit - geolibKtxToUit).toFixed(2)}m)`
  );
  assert(
    isInsideGeofence(
      { latitude: 10.87005, longitude: 106.80315 },
      UIT_GEOFENCE,
      UIT_GEOFENCE.radius
    ) === true,
    'isInsideGeofence inside point = true'
  );

  console.log('\n📦 TEST GROUP 2: Noise Filter, Hysteresis, Confirm Samples & DWELL');

  const noisyPoint = {
    latitude: UIT_GEOFENCE.latitude,
    longitude: UIT_GEOFENCE.longitude,
    accuracy: 60,
  };
  const noisyCheck = checkGeofence(noisyPoint, UIT_GEOFENCE, { previousInside: false });
  assert(
    noisyCheck.ignored === true && noisyCheck.reason === 'LOW_ACCURACY',
    'checkGeofence rejects samples with accuracy > 45m BEFORE Geofence check'
  );
  assert(
    noisyCheck.isInside === false,
    'Rejected noisy inside sample keeps previous OUTSIDE state'
  );

  const monitor = new GeofenceMonitor(UIT_GEOFENCE, {
    hysteresisMeters: 15,
    confirmSamples: 2,
    dwellTimeMs: 30000,
    maxAccuracyMeters: 45,
  });
  const outside = { latitude: 10.8783, longitude: 106.8061, accuracy: 10 };
  const inside = { latitude: 10.87005, longitude: 106.80315, accuracy: 10 };
  const buffer158m = { latitude: 10.87142, longitude: 106.8031, accuracy: 10 };
  const outside175m = { latitude: 10.87158, longitude: 106.8031, accuracy: 10 };

  let ev = monitor.evaluate(outside, 1000);
  assert(
    ev.confirmedInside === false && ev.event === null,
    'First outside sample initializes OUTSIDE with no spurious event'
  );

  ev = monitor.evaluate({ ...inside, accuracy: 60 }, 2000);
  assert(
    ev.ignored === true && ev.confirmedInside === false && ev.event === null,
    'High-error GPS spike ignored cleanly before Geofence state change'
  );

  ev = monitor.evaluate(inside, 3000);
  assert(
    ev.confirmedInside === false && ev.pendingTransition === true && ev.event === null,
    '1st valid inside sample awaits 2nd consecutive confirmation'
  );

  ev = monitor.evaluate(inside, 4000);
  assert(
    ev.confirmedInside === true && ev.event === 'ENTER',
    '2nd consecutive inside sample triggers ENTER event'
  );

  ev = monitor.evaluate(buffer158m, 10000);
  assert(
    ev.confirmedInside === true && ev.inBufferZone === true && ev.event === null,
    'Hysteresis band (150m-165m) holds INSIDE state without Boundary Bouncing'
  );

  ev = monitor.evaluate(inside, 35000);
  assert(
    ev.event === 'DWELL' && ev.dwellTriggered === true,
    'Staying >= 30s inside triggers DWELL event'
  );

  ev = monitor.evaluate(inside, 40000);
  assert(ev.event === null, 'Subsequent inside sample does NOT re-trigger DWELL');

  ev = monitor.evaluate(outside175m, 41000);
  assert(ev.confirmedInside === true && ev.event === null, '1st exit sample awaits confirmation');

  ev = monitor.evaluate(outside175m, 42000);
  assert(
    ev.confirmedInside === false && ev.event === 'EXIT',
    '2nd consecutive outside sample (>165m) triggers EXIT event'
  );

  assert(detectGeofenceEntry(false, true) === true, 'detectGeofenceEntry works');
  assert(detectGeofenceExit(true, false) === true, 'detectGeofenceExit works');

  console.log('\n📦 TEST GROUP 3: Background Task Multi-Geofencing, SQLite Events & Deep Link');

  const { multiGeofenceManager } = load(
    path.join(PROJECT_DIR, 'src/modules/geofencing/geofenceEngine.js')
  );
  const bgLocalDb = load(path.join(PROJECT_DIR, 'src/services/database/localDb.ts'));
  multiGeofenceManager.clear();

  // Seed active cached session so backgroundTask restores MultiGeofenceManager + UIT default zone
  mockState.secureStore.fitnesstracker_session_v1 = JSON.stringify({
    uid: 'test_w2_user',
    email: 'tv2@uit.edu.vn',
    displayName: 'TV2 Runner',
    weightKg: 65,
    heightCm: 170,
    weeklyGoalKm: 20,
    isOfflineMode: true,
  });

  const bgLocationFn = mockState.taskCallbacks[bgMod.BACKGROUND_LOCATION_TASK];
  const bgGeofenceFn = mockState.taskCallbacks[bgMod.BACKGROUND_GEOFENCE_TASK];

  assert(typeof bgLocationFn === 'function', 'BACKGROUND_LOCATION_TASK registered via defineTask');
  assert(typeof bgGeofenceFn === 'function', 'BACKGROUND_GEOFENCE_TASK registered via defineTask');

  mockAppState.currentState = 'active';
  await bgLocationFn({ data: { locations: [{ coords: inside, timestamp: 500 }] } });
  assert(
    mockState.scheduledNotifications.length === 0,
    'BACKGROUND_LOCATION_TASK skips evaluation while Foreground AppState is active'
  );

  mockAppState.currentState = 'background';
  await bgLocationFn({ data: { locations: [{ coords: outside, timestamp: 1000 }] } });
  await bgLocationFn({ data: { locations: [{ coords: inside, timestamp: 2000 }] } });
  await bgLocationFn({ data: { locations: [{ coords: inside, timestamp: 3000 }] } });

  assert(
    mockState.scheduledNotifications.length === 1 &&
      mockState.scheduledNotifications[0].content.title.includes('Đã vào vùng địa lý') &&
      mockState.scheduledNotifications[0].content.data?.url === 'fitnesstracker://tracking' &&
      mockState.scheduledNotifications[0].content.data?.eventType === 'ENTER',
    'Background task automatically fires privacy-safe ENTER notification with tracking deep link'
  );

  const seededZoneId = `test_w2_user_${UIT_GEOFENCE.id}`;
  await bgGeofenceFn({ data: { eventType: 1, region: { identifier: seededZoneId } } });
  assert(
    mockState.scheduledNotifications.length === 1,
    'Native Geofence Enter deduplicates notification already fired by MultiGeofenceManager'
  );

  const freshMonitor = new GeofenceMonitor(UIT_GEOFENCE);
  freshMonitor.evaluate(outside, 1000);
  const nativeEnter = freshMonitor.applyNativeGeofenceEvent('ENTER', 15000);
  assert(
    nativeEnter.event === 'ENTER' && nativeEnter.distance === null,
    'applyNativeGeofenceEvent nulls stale out-of-range distance instead of showing >150m on ENTER'
  );

  await bgLocationFn({ data: { locations: [{ coords: inside, timestamp: 38000 }] } });
  assert(
    mockState.scheduledNotifications.length === 2 &&
      mockState.scheduledNotifications[1].content.title.includes('Đang ở trong vùng địa lý') &&
      mockState.scheduledNotifications[1].content.data?.eventType === 'DWELL',
    'Background task automatically fires DWELL notification after staying 30s inside'
  );

  await bgLocationFn({ data: { locations: [{ coords: outside175m, timestamp: 39000 }] } });
  await bgLocationFn({ data: { locations: [{ coords: outside175m, timestamp: 40000 }] } });
  assert(
    mockState.scheduledNotifications.length === 3 &&
      mockState.scheduledNotifications[2].content.title.includes('Đã rời vùng địa lý') &&
      mockState.scheduledNotifications[2].content.data?.eventType === 'EXIT',
    'Background task automatically fires EXIT local notification'
  );

  const persistedBgEvents = await bgLocalDb.getRecentGeofenceEvents('test_w2_user', 10);
  assert(
    persistedBgEvents.length === 3 &&
      persistedBgEvents.some((e) => e.eventType === 'ENTER') &&
      persistedBgEvents.some((e) => e.eventType === 'DWELL') &&
      persistedBgEvents.some((e) => e.eventType === 'EXIT'),
    'Background MultiGeofence task persists ENTER, DWELL and EXIT events into SQLite'
  );

  await bgMod.stopBackgroundTask();
  delete mockState.secureStore.fitnesstracker_session_v1;

  console.log('\n📦 TEST GROUP 4: Battery Optimizer & MetricsLogger (SDK 58)');

  assert(batteryOptimizer.getCurrentConfig().name === 'HIGH_ACCURACY', 'Initial GPS mode is HIGH_ACCURACY');
  const nextCfg = batteryOptimizer.toggleMode();
  assert(nextCfg.name === 'BALANCED_POWER', 'Toggles cleanly to BALANCED_POWER');

  await metricsLogger.startBenchmark('HIGH_ACCURACY');
  metricsLogger.recordGpsCall();
  metricsLogger.recordGpsCall();
  metricsLogger.recordPlottedPoint();
  const snapRes = await metricsLogger.captureLiveSnapshot({ showAlert: false, exportFile: true });
  assert(
    metricsLogger.isLogging === true && snapRes.totalCalls === 2 && snapRes.totalPlotted === 1,
    'captureLiveSnapshot exports metrics without stopping or resetting active session'
  );
  metricsLogger.recordGpsCall();
  const logRes = await metricsLogger.stopBenchmark({ showAlert: false, exportFile: true });
  assert(
    logRes && logRes.totalCalls === 3 && logRes.totalPlotted === 1,
    'MetricsLogger retains cumulative GPS calls & plotted points through stopBenchmark'
  );
  assert(
    mockState.writtenFiles.length === 2 && mockState.sharedFiles.length === 2,
    'MetricsLogger writes JSON via expo-file-system SDK 58 File/Paths and shares via expo-sharing'
  );

  console.log('\n📦 TEST GROUP 5: app.json Assets, Plugins, Dependencies & Dead File Cleanup');

  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'package.json'), 'utf8'));
  for (const dep of [
    'expo-battery',
    'expo-file-system',
    'expo-sharing',
    'expo-location',
    'expo-task-manager',
    'expo-notifications',
    'geolib',
  ]) {
    assert(Boolean(pkg.dependencies[dep]), `package.json has dependency: ${dep}`);
    assert(fs.existsSync(path.join(PROJECT_DIR, 'node_modules', dep)), `node_modules has ${dep}`);
  }

  const appJson = JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'app.json'), 'utf8'));
  const fgIconAbs = path.join(PROJECT_DIR, appJson.expo.android.adaptiveIcon.foregroundImage);
  assert(fs.existsSync(fgIconAbs), `app.json adaptiveIcon.foregroundImage exists (${appJson.expo.android.adaptiveIcon.foregroundImage})`);
  assert(
    Array.isArray(appJson.expo.plugins) &&
      appJson.expo.plugins.some((p) => (Array.isArray(p) ? p[0] : p) === 'expo-location') &&
      appJson.expo.plugins.some((p) => (Array.isArray(p) ? p[0] : p) === 'expo-notifications'),
    'app.json configures expo-location and expo-notifications plugins'
  );
  assert(Boolean(appJson.expo.android.package), 'app.json defines android.package for native build');

  const indexContent = fs.readFileSync(path.join(PROJECT_DIR, 'index.js'), 'utf8');
  assert(indexContent.includes("import './src/polyfill';"), 'index.js imports polyfill first');
  assert(
    indexContent.includes("import './src/modules/background/backgroundTask';"),
    'index.js imports backgroundTask at global entry level'
  );

  const diagContent = fs.readFileSync(
    path.join(PROJECT_DIR, 'src/modules/geofencing/geofenceDiagnostics.js'),
    'utf8'
  );
  assert(
    diagContent.includes('timeInterval: 1000') && diagContent.includes("from 'geolib'"),
    'geofenceDiagnostics.js fixes options object arg and uses geolib cross-check'
  );

  assert(!fs.existsSync(path.join(PROJECT_DIR, 'src/App.js')), 'Removed 0-byte leftover src/App.js');
  assert(
    !fs.existsSync(path.join(PROJECT_DIR, 'src/modules/geofencing/GeofenceCircle.js')),
    'Removed 0-byte leftover GeofenceCircle.js'
  );

  assert(
    fs.existsSync(path.join(PROJECT_DIR, 'src/modules/benchmark/gpx/bieu_do.png')),
    'Regenerated bieu_do.png exists in benchmark/gpx'
  );

  console.log('\n🏃 TEST GROUP 6: Final Project Week 1 Foundation (MET, i18n, Security, Schemas, Build Config)');

  const {
    calculateCalories,
    calculatePaceSecPerKm,
    calculateSpeedKmh,
    formatDurationClock,
    formatPace,
  } = load(path.join(PROJECT_DIR, 'src/services/fitnessCalculator.ts'));

  assert(
    calculateCalories({ activityType: 'RUN', weightKg: 70, durationSec: 1800 }) === 343,
    'MET calorie calculation: RUN 9.8 * 70kg * 0.5h = 343 kcal'
  );
  assert(
    calculateCalories({ activityType: 'WALK', weightKg: 60, durationSec: 3600 }) === 210,
    'MET calorie calculation: WALK 3.5 * 60kg * 1h = 210 kcal'
  );
  assert(calculatePaceSecPerKm(5000, 1500) === 300, 'Average pace 5km in 25min = 300s/km');
  assert(calculatePaceSecPerKm(5, 30) === null, 'Pace returns null for < 10m distance');
  assert(calculateSpeedKmh(10000, 3600) === 10, 'Average speed 10km in 1h = 10 km/h');
  assert(formatDurationClock(3665) === '1:01:05', 'formatDurationClock formats H:MM:SS cleanly');
  assert(formatPace(300) === "5'00\"/km", 'formatPace formats M\'SS"/km');

  const { scrubText } = load(path.join(PROJECT_DIR, 'src/services/monitoring/sentry.ts'));
  const scrubbed = scrubText(
    'User phi@uit.edu.vn failed with Bearer abc.def-123 and password=mySecretValue'
  );
  assert(
    !scrubbed.includes('phi@uit.edu.vn') &&
      !scrubbed.includes('abc.def-123') &&
      !scrubbed.includes('mySecretValue') &&
      scrubbed.includes('[email]') &&
      scrubbed.includes('[redacted]'),
    'scrubText redacts emails, Bearer tokens, and secrets before logging/Sentry'
  );

  const { RequestRaceGuard } = load(path.join(PROJECT_DIR, 'src/services/api/fetchClient.ts'));
  const guard = new RequestRaceGuard();
  const req1 = guard.start();
  const req2 = guard.start();
  assert(
    req1.signal.aborted === true &&
      !guard.isCurrent(req1.generation) &&
      req2.signal.aborted === false &&
      guard.isCurrent(req2.generation),
    'RequestRaceGuard aborts older in-flight signal and invalidates stale generation'
  );

  const { translate } = load(path.join(PROJECT_DIR, 'src/locales/i18n.ts'));
  assert(
    translate('vi', 'tabs.home') === 'Trang chủ' && translate('en', 'tabs.home') === 'Home',
    'i18n translate resolves VI and EN keys properly'
  );

  const { loginSchema, registerSchema } = load(
    path.join(PROJECT_DIR, 'src/screens/auth/authSchemas.ts')
  );
  assert(
    loginSchema.safeParse({ email: 'bad-email', password: '123' }).success === false &&
      loginSchema.safeParse({ email: 'user@uit.edu.vn', password: 'secret123' }).success === true,
    'Zod loginSchema validates email format and >= 6 char password'
  );
  assert(
    registerSchema.safeParse({
      displayName: 'Nhat Phi',
      email: 'phi@uit.edu.vn',
      password: 'password1',
      confirmPassword: 'password2',
      weightKg: '65',
      heightCm: '170',
      weeklyGoalKm: '20',
    }).success === false,
    'Zod registerSchema cross-field validation rejects mismatched passwords'
  );

  const easJson = JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'eas.json'), 'utf8'));
  assert(
    appJson.expo.scheme === 'fitnesstracker' &&
      easJson.build.preview.android.buildType === 'apk' &&
      easJson.build.production.android.buildType === 'app-bundle',
    'app.json sets deep link scheme & eas.json configures both .apk (preview) and .aab (production)'
  );

  const {
    buildCircleFeatureCollection,
    buildRouteFeatureCollection,
    calculateBoundsFromSegments,
  } = load(path.join(PROJECT_DIR, 'src/components/mapGeoJson.ts'));

  const circleFc = buildCircleFeatureCollection(10.87, 106.8031, 150, 'UIT', 32);
  assert(
    circleFc.features.length === 1 &&
      circleFc.features[0].geometry.type === 'Polygon' &&
      circleFc.features[0].geometry.coordinates[0].length === 33 &&
      circleFc.features[0].geometry.coordinates[0][0][0] ===
        circleFc.features[0].geometry.coordinates[0][32][0],
    'mapGeoJson builds closed GeoJSON circle Polygon for Geofence rendering'
  );

  const routeFc = buildRouteFeatureCollection([
    [{ latitude: 10.87, longitude: 106.803 }],
    [
      { latitude: 10.87, longitude: 106.803 },
      { latitude: 10.871, longitude: 106.804 },
    ],
  ]);
  assert(
    routeFc.features.length === 1 &&
      routeFc.features[0].geometry.coordinates[0][0] === 106.803 &&
      routeFc.features[0].geometry.coordinates[0][1] === 10.87,
    'mapGeoJson converts routeSegments to [lng, lat] LineStrings and skips 1-point segments'
  );

  const bounds = calculateBoundsFromSegments([
    [
      { latitude: 10.87, longitude: 106.803 },
      { latitude: 10.872, longitude: 106.806 },
    ],
  ]);
  assert(
    Array.isArray(bounds) &&
      bounds[0] === 106.803 &&
      bounds[1] === 10.87 &&
      bounds[2] === 106.806 &&
      bounds[3] === 10.872,
    'mapGeoJson computes [west, south, east, north] bounds for camera fitRoute'
  );

  assert(
    Boolean(pkg.dependencies['@maplibre/maplibre-react-native']) &&
      Boolean(pkg.dependencies['expo-dev-client']) &&
      !pkg.dependencies['react-native-maps'] &&
      appJson.expo.plugins.some((p) => (Array.isArray(p) ? p[0] : p) === '@maplibre/maplibre-react-native'),
    'MapLibre + expo-dev-client installed and registered in app.json (no Google Maps billing dependency)'
  );

  const {
    createWorkoutRecordDraft,
    createGeofenceRecordDraft,
    createGeofenceEventDraft,
    parseRouteSegments,
    LOCAL_DB_SCHEMA_VERSION,
  } = load(path.join(PROJECT_DIR, 'src/services/database/schemaContract.ts'));

  const workoutDraft = createWorkoutRecordDraft({
    userId: 'user_123',
    activityType: 'RUN',
    weightKg: 70,
    startTime: 1000,
    endTime: 1801000,
    durationSec: 1800,
    distanceMeters: 5000,
    gpsMode: 'HIGH_ACCURACY',
    routeSegments: [[{ latitude: 10.87, longitude: 106.803 }, { latitude: 10.871, longitude: 106.804 }]],
  });
  assert(
    LOCAL_DB_SCHEMA_VERSION === 1 &&
      workoutDraft.userId === 'user_123' &&
      workoutDraft.calories === 343 &&
      workoutDraft.avgPaceSecPerKm === 360 &&
      workoutDraft.avgSpeedKmh === 10 &&
      workoutDraft.synced === 0 &&
      workoutDraft.deletedAt === null &&
      parseRouteSegments(workoutDraft.routeSegmentsJson)[0].length === 2,
    'schemaContract createWorkoutRecordDraft computes MET calories/pace/speed and serializes route safely'
  );

  const gfDraft = createGeofenceRecordDraft({
    userId: 'user_123',
    name: '  Cong Vien  ',
    latitude: 10.87,
    longitude: 106.803,
    radius: 10,
  });
  const gfEvent = createGeofenceEventDraft({
    userId: 'user_123',
    geofenceId: gfDraft.id,
    geofenceName: gfDraft.name,
    eventType: 'ENTER',
    distanceMeters: 42,
  });
  assert(
    gfDraft.name === 'Cong Vien' &&
      gfDraft.radius === 50 &&
      gfDraft.hysteresisMeters === 15 &&
      gfEvent.eventType === 'ENTER' &&
      parseRouteSegments('{broken-json').length === 0,
    'schemaContract clamps custom geofence radius, initializes defaults and safely handles bad route JSON'
  );

  const { reportControlledTestError } = load(
    path.join(PROJECT_DIR, 'src/services/monitoring/sentry.ts')
  );
  const controlledRes = reportControlledTestError();
  assert(
    controlledRes.sentToRemote === false &&
      controlledRes.eventId === null &&
      controlledRes.message.includes('Sentry verification error'),
    'reportControlledTestError returns safe local-only status when DSN is not initialized'
  );

  const flattenKeys = (obj, prefix = '') =>
    Object.entries(obj).flatMap(([k, v]) =>
      v && typeof v === 'object' ? flattenKeys(v, `${prefix}${k}.`) : [`${prefix}${k}`]
    );
  const viKeys = flattenKeys(require(path.join(PROJECT_DIR, 'src/locales/vi.json'))).sort();
  const enKeys = flattenKeys(require(path.join(PROJECT_DIR, 'src/locales/en.json'))).sort();
  assert(
    viKeys.join('|') === enKeys.join('|'),
    'i18n: vi.json and en.json define exactly the same translation keys'
  );

  // Every literal t('a.b') key used in src must exist in the dictionary
  const srcFiles = [];
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).forEach((d) => {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) walk(p);
      else if (/\.(tsx?|js)$/.test(d.name)) srcFiles.push(p);
    });
  walk(path.join(PROJECT_DIR, 'src'));
  const missingKeys = srcFiles
    .flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/\bt\('([a-zA-Z]+\.[\w.]+)'/g)].map((m) => m[1]))
    .filter((k) => !viKeys.includes(k));
  assert(
    missingKeys.length === 0,
    `i18n: every t('...') key used in src exists in the dictionaries ${missingKeys.length ? JSON.stringify(missingKeys) : ''}`
  );

  // =========================================================================
  // TEST GROUP 7: TV3 SQLite Offline-First CRUD, User Isolation & Cloud Sync
  // =========================================================================
  console.log('\n[7] Testing SQLite Offline-First CRUD, Isolation & Cloud Sync...');

  const { DatabaseSync } = require('node:sqlite');
  const memDb = new DatabaseSync(':memory:');
  const sqliteExecutor = {
    async execAsync(sql) {
      memDb.exec(sql);
    },
    async runAsync(sql, ...params) {
      return memDb.prepare(sql).run(...params);
    },
    async getFirstAsync(sql, ...params) {
      return memDb.prepare(sql).get(...params) ?? null;
    },
    async getAllAsync(sql, ...params) {
      return memDb.prepare(sql).all(...params);
    },
  };

  const { createLocalRepository } = load(
    path.join(PROJECT_DIR, 'src/services/database/localDb.ts')
  );
  const {
    toSupabaseWorkoutRow,
    fromSupabaseWorkoutRow,
    syncUserData,
    abortPendingCloudSync,
  } = load(path.join(PROJECT_DIR, 'src/services/api/cloudSyncService.ts'));

  const repo = createLocalRepository(async () => sqliteExecutor);
  await repo.init();

  // 7a. Profile & idempotent default geofence seed
  await repo.upsertUserProfile({
    uid: 'user_A',
    email: 'a@uit.edu.vn',
    displayName: 'User A',
    weightKg: 68,
    heightCm: 172,
    weeklyGoalKm: 25,
    avatarLocalUri: null,
    updatedAt: Date.now(),
  });
  const profileA = await repo.getUserProfile('user_A');
  assert(
    profileA && profileA.displayName === 'User A' && profileA.weeklyGoalKm === 25,
    'localDb persists and reads user_profiles cleanly'
  );

  await repo.seedDefaultGeofenceForUser('user_A');
  await repo.seedDefaultGeofenceForUser('user_A');
  const seededGeofences = await repo.getGeofencesForUser('user_A');
  assert(
    seededGeofences.length === 1 &&
      seededGeofences[0].userId === 'user_A' &&
      seededGeofences[0].id.startsWith('user_A_'),
    'seedDefaultGeofenceForUser seeds exactly one default zone per user (idempotent)'
  );

  // 7b. User Isolation & Workouts CRUD
  const nowTs = Date.now();
  const workoutA1 = createWorkoutRecordDraft({
    id: 'wrk_A1',
    userId: 'user_A',
    activityType: 'RUN',
    startTime: nowTs - 120_000,
    endTime: nowTs - 60_000,
    durationSec: 60,
    distanceMeters: 1200,
    avgPaceSecPerKm: 50,
    avgSpeedKmh: 12,
    calories: 95,
    gpsMode: 'Balanced',
    routeSegments: [[{ latitude: 10.87, longitude: 106.803 }]],
    photoLocalUri: 'file:///local/secret_photo_A.jpg',
  });
  const workoutB1 = createWorkoutRecordDraft({
    id: 'wrk_B1',
    userId: 'user_B',
    activityType: 'WALK',
    startTime: nowTs - 90_000,
    endTime: nowTs - 30_000,
    durationSec: 60,
    distanceMeters: 600,
    avgPaceSecPerKm: 100,
    avgSpeedKmh: 6,
    calories: 40,
    gpsMode: 'Balanced',
    routeSegments: [[{ latitude: 10.88, longitude: 106.81 }]],
  });

  await repo.insertWorkout(workoutA1);
  await repo.insertWorkout(workoutB1);

  const userAWorkouts = await repo.getWorkoutsForUser('user_A');
  const crossUserLookup = await repo.getWorkoutById('user_A', 'wrk_B1');
  const summaryA = await repo.getDashboardSummary('user_A');
  assert(
    userAWorkouts.length === 1 &&
      userAWorkouts[0].id === 'wrk_A1' &&
      crossUserLookup === null &&
      summaryA.todaySessions === 1 &&
      summaryA.todayDistanceMeters === 1200,
    'localDb strictly isolates workouts and dashboard summaries by userId'
  );

  // 7c. Soft-delete & Undo restore
  await repo.softDeleteWorkout('user_A', 'wrk_A1');
  const afterSoftDelete = await repo.getWorkoutsForUser('user_A');
  await repo.restoreWorkout('user_A', 'wrk_A1');
  const afterRestore = await repo.getWorkoutsForUser('user_A');
  assert(
    afterSoftDelete.length === 0 &&
      afterRestore.length === 1 &&
      afterRestore[0].deletedAt === null &&
      afterRestore[0].synced === 0,
    'softDeleteWorkout hides row and restoreWorkout recovers it with synced=0'
  );

  // 7d. Geofence CRUD + Geofence Event insert/read
  const customGf = createGeofenceRecordDraft({
    id: 'gf_A_park',
    userId: 'user_A',
    name: 'Cong vien Gia Dinh',
    latitude: 10.813,
    longitude: 106.678,
    radius: 150,
  });
  await repo.upsertGeofence(customGf);
  await repo.toggleGeofenceEnabled('user_A', 'gf_A_park', false);
  const gfsAfterToggle = await repo.getGeofencesForUser('user_A');
  const toggledGf = gfsAfterToggle.find((g) => g.id === 'gf_A_park');

  const evA = createGeofenceEventDraft({
    id: 'ev_A_1',
    userId: 'user_A',
    geofenceId: 'gf_A_park',
    geofenceName: 'Cong vien Gia Dinh',
    eventType: 'ENTER',
    distanceMeters: 22,
  });
  await repo.insertGeofenceEvent(evA);
  const recentEvA = await repo.getRecentGeofenceEvents('user_A', 5);
  const recentEvB = await repo.getRecentGeofenceEvents('user_B', 5);

  await repo.deleteGeofence('user_A', 'gf_A_park');
  const gfsAfterDelete = await repo.getGeofencesForUser('user_A');

  assert(
    toggledGf?.enabled === false &&
      recentEvA.length === 1 &&
      recentEvB.length === 0 &&
      gfsAfterDelete.every((g) => g.id !== 'gf_A_park'),
    'geofence CRUD (upsert/toggle/delete) and geofence_events persistence respect user isolation'
  );

  // 7e. Cloud Sync mappers & bidirectional push/pull with mock Supabase
  const mappedWorkout = toSupabaseWorkoutRow(workoutA1);
  assert(
    !('photo_local_uri' in mappedWorkout) &&
      !('photoLocalUri' in mappedWorkout) &&
      fromSupabaseWorkoutRow(mappedWorkout).photoLocalUri === null,
    'toSupabaseWorkoutRow strips local photoLocalUri before cloud upsert'
  );

  const pushedWorkoutsBatch = [];
  const pushedGeofencesBatch = [];
  const deletedGeofencesBatch = [];
  const remoteWorkoutFromOtherDevice = toSupabaseWorkoutRow(
    createWorkoutRecordDraft({
      id: 'wrk_A_cloud',
      userId: 'user_A',
      activityType: 'CYCLE',
      startTime: nowTs - 300_000,
      endTime: nowTs - 180_000,
      durationSec: 120,
      distanceMeters: 3500,
      avgPaceSecPerKm: null,
      avgSpeedKmh: 21,
      calories: 140,
      gpsMode: 'Balanced',
      routeSegments: [[{ latitude: 10.86, longitude: 106.79 }]],
    })
  );
  const remoteDeletedWorkoutFromOtherDevice = {
    ...remoteWorkoutFromOtherDevice,
    id: 'wrk_A_cloud_deleted',
    deleted_at: nowTs - 60_000,
  };
  await repo.insertWorkout(fromSupabaseWorkoutRow(remoteWorkoutFromOtherDevice));
  await repo.insertWorkout({
    ...fromSupabaseWorkoutRow(remoteDeletedWorkoutFromOtherDevice),
    deletedAt: null,
    synced: 1,
  });

  // Stale cloud version of wrk_A_pending must NOT overwrite local unsynced edit
  await repo.insertWorkout(
    createWorkoutRecordDraft({
      id: 'wrk_A_pending',
      userId: 'user_A',
      activityType: 'RUN',
      startTime: nowTs - 50_000,
      endTime: nowTs - 10_000,
      durationSec: 40,
      distanceMeters: 999,
      avgPaceSecPerKm: 40,
      avgSpeedKmh: 15,
      calories: 77,
      gpsMode: 'HighAccuracy',
      routeSegments: [[]],
    })
  );

  let mockRemoteGeofences = [];
  const createMockSupabase = (options = {}) => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'user_A' } } } }),
    },
    from: (table) => ({
      upsert: async (rows) => {
        if (options.onUpsert) await options.onUpsert(table, rows);
        if (table === 'workouts') pushedWorkoutsBatch.push(...rows);
        if (table === 'geofences') {
          pushedGeofencesBatch.push(...rows);
          mockRemoteGeofences = rows;
        }
        return { error: null };
      },
      delete: () => ({
        eq: () => ({
          in: async (_col, ids) => {
            if (table === 'geofences') {
              deletedGeofencesBatch.push(...ids);
              mockRemoteGeofences = mockRemoteGeofences.filter((g) => !ids.includes(g.id));
            }
            return { error: null };
          },
        }),
      }),
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data:
                table === 'workouts'
                  ? [
                      remoteWorkoutFromOtherDevice,
                      remoteDeletedWorkoutFromOtherDevice,
                      { ...remoteWorkoutFromOtherDevice, id: 'wrk_A_pending', distance_meters: 111 },
                    ]
                  : [],
              error: null,
            }),
          }),
          then: (resolve) =>
            Promise.resolve({
              data: table === 'geofences' ? mockRemoteGeofences : [],
              error: null,
            }).then(resolve),
        }),
      }),
    }),
  });

  // Normal push/pull sync (including pulling soft-deleted workout from cloud)
  const syncRes = await syncUserData('user_A', {
    repo,
    supabase: createMockSupabase(),
  });
  const unsyncedAfter = await repo.getUnsyncedWorkouts('user_A');
  const pulledWorkoutRow = await repo.getWorkoutById('user_A', 'wrk_A_cloud');
  const pulledDeletedRow = await repo.getWorkoutById('user_A', 'wrk_A_cloud_deleted');
  assert(
    syncRes.status === 'synced' &&
      syncRes.pushedWorkouts === 2 &&
      syncRes.pulledWorkouts === 3 &&
      syncRes.pushedGeofences === 1 &&
      unsyncedAfter.length === 0 &&
      pulledWorkoutRow !== null &&
      pulledWorkoutRow.distanceMeters === 3500 &&
      pulledDeletedRow?.deletedAt !== null,
    'syncUserData pushes unsynced rows (synced 0->1) and pulls remote workouts including cloud soft-deletes'
  );

  // Offline geofence deletion queues tombstone, resists stale cloud pull, then pushes delete cleanly
  const tempGf = createGeofenceRecordDraft({
    id: 'gf_A_temp_del',
    userId: 'user_A',
    name: 'Temp Zone',
    latitude: 10.87,
    longitude: 106.803,
    radius: 120,
    synced: 1,
  });
  await repo.upsertGeofence(tempGf);
  await repo.deleteGeofence('user_A', 'gf_A_temp_del');
  const pendingDelIds = await repo.getPendingGeofenceDeletes('user_A');
  // Even if remote still lists gf_A_temp_del before delete finishes, upsertCloudGeofences keeps it deleted
  await repo.upsertCloudGeofences('user_A', [tempGf]);
  const blockedResurrect = (await repo.getGeofencesForUser('user_A')).some(
    (g) => g.id === 'gf_A_temp_del'
  );
  mockRemoteGeofences = [
    ...mockRemoteGeofences,
    {
      id: tempGf.id,
      user_id: tempGf.userId,
      name: tempGf.name,
      latitude: tempGf.latitude,
      longitude: tempGf.longitude,
      radius: tempGf.radius,
      hysteresis_meters: tempGf.hysteresisMeters,
      dwell_time_ms: tempGf.dwellTimeMs,
      enabled: tempGf.enabled,
      notify_on_enter: tempGf.notifyOnEnter,
      notify_on_exit: tempGf.notifyOnExit,
    },
  ];
  await syncUserData('user_A', { repo, supabase: createMockSupabase() });
  const remainingPendingDel = await repo.getPendingGeofenceDeletes('user_A');
  assert(
    pendingDelIds.includes('gf_A_temp_del') &&
      !blockedResurrect &&
      deletedGeofencesBatch.includes('gf_A_temp_del') &&
      remainingPendingDel.length === 0,
    'Offline geofence deletion queues tombstone, blocks resurrection and pushes delete to Supabase'
  );

  // Stale local edit (synced=0) protection during pull + race abort
  await repo.insertWorkout(
    createWorkoutRecordDraft({
      id: 'wrk_A_pending',
      userId: 'user_A',
      activityType: 'RUN',
      startTime: nowTs - 50_000,
      endTime: nowTs - 10_000,
      durationSec: 40,
      distanceMeters: 999,
      avgPaceSecPerKm: 40,
      avgSpeedKmh: 15,
      calories: 77,
      gpsMode: 'HighAccuracy',
      routeSegments: [[]],
    })
  );
  // Upsert cloud payload directly via repo: must keep distanceMeters=999 while synced=0
  await repo.upsertCloudWorkouts('user_A', [
    fromSupabaseWorkoutRow({
      ...remoteWorkoutFromOtherDevice,
      id: 'wrk_A_pending',
      distance_meters: 111,
    }),
  ]);
  const preservedPending = await repo.getWorkoutById('user_A', 'wrk_A_pending');
  const abortedSyncRes = await syncUserData('user_A', {
    repo,
    supabase: createMockSupabase({
      onUpsert: async () => {
        abortPendingCloudSync();
      },
    }),
  });
  assert(
    preservedPending?.distanceMeters === 999 &&
      preservedPending?.synced === 0 &&
      abortedSyncRes.status === 'stale_aborted',
    'upsertCloudWorkouts preserves local synced=0 edits and syncUserData aborts stale races'
  );

  // =========================================================================
  // TEST GROUP 8: TV4 Supabase Realtime -> SQLite
  // =========================================================================
  console.log('\n📡 TEST GROUP 8: Supabase Realtime -> SQLite');
  const { applyRealtimeChange, subscribeToUserRealtime } = load(
    path.join(PROJECT_DIR, 'src/services/api/cloudSyncService.ts')
  );
  const rtRepo = {
    upsertCloudWorkouts: repo.upsertCloudWorkouts,
    upsertCloudGeofences: repo.upsertCloudGeofences,
    deleteGeofence: repo.deleteGeofence,
  };
  const cloudWorkoutRow = (overrides) => ({
    id: 'wrk_A_rt',
    user_id: 'user_A',
    activity_type: 'BIKE',
    start_time: nowTs - 30_000,
    end_time: nowTs - 10_000,
    duration_sec: 20,
    distance_meters: 300,
    avg_pace_sec_per_km: null,
    avg_speed_kmh: 54,
    calories: 10,
    gps_mode: 'Balanced',
    route_segments_json: '[]',
    deleted_at: null,
    ...overrides,
  });

  // 8a. INSERT from cloud lands in SQLite; other users' rows are ignored
  const rtInserted = await applyRealtimeChange(
    'user_A',
    'workouts',
    { eventType: 'INSERT', new: cloudWorkoutRow({}), old: {} },
    rtRepo
  );
  const rtForeign = await applyRealtimeChange(
    'user_A',
    'workouts',
    { eventType: 'INSERT', new: cloudWorkoutRow({ id: 'wrk_B_rt', user_id: 'user_B' }), old: {} },
    rtRepo
  );
  const rtRow = await repo.getWorkoutById('user_A', 'wrk_A_rt');
  const rtLeak = await repo.getWorkoutById('user_B', 'wrk_B_rt');
  assert(
    rtInserted === true && rtRow?.synced === 1 && rtForeign === false && rtLeak === null,
    'Realtime INSERT upserts the user\'s workout and ignores rows of other users'
  );

  // 8b. Soft-delete UPDATE hides the row; local unsynced edits are never overwritten
  await applyRealtimeChange(
    'user_A',
    'workouts',
    { eventType: 'UPDATE', new: cloudWorkoutRow({ deleted_at: nowTs }), old: {} },
    rtRepo
  );
  await applyRealtimeChange(
    'user_A',
    'workouts',
    { eventType: 'UPDATE', new: cloudWorkoutRow({ id: 'wrk_A_pending', distance_meters: 1 }), old: {} },
    rtRepo
  );
  const visibleAfterRt = await repo.getWorkoutsForUser('user_A');
  const pendingAfterRt = await repo.getWorkoutById('user_A', 'wrk_A_pending');
  assert(
    !visibleAfterRt.some((w) => w.id === 'wrk_A_rt') && pendingAfterRt?.distanceMeters === 999,
    'Realtime UPDATE applies cloud soft-delete but keeps local synced=0 edits'
  );

  // 8c. Geofence UPDATE then DELETE (payload only carries the primary key)
  const gfRow = {
    id: 'gf_A_rt',
    user_id: 'user_A',
    name: 'Realtime zone',
    latitude: 10.87,
    longitude: 106.8,
    radius: 120,
    hysteresis_meters: 15,
    dwell_time_ms: 30000,
    enabled: true,
    notify_on_enter: true,
    notify_on_exit: false,
  };
  await applyRealtimeChange('user_A', 'geofences', { eventType: 'INSERT', new: gfRow, old: {} }, rtRepo);
  const gfAfterInsert = (await repo.getGeofencesForUser('user_A')).some((g) => g.id === 'gf_A_rt');
  const gfDeleted = await applyRealtimeChange(
    'user_A',
    'geofences',
    { eventType: 'DELETE', new: {}, old: { id: 'gf_A_rt' } },
    rtRepo
  );
  const wrkHardDelete = await applyRealtimeChange(
    'user_A',
    'workouts',
    { eventType: 'DELETE', new: {}, old: { id: 'wrk_A_pending' } },
    rtRepo
  );
  const gfAfterDelete = (await repo.getGeofencesForUser('user_A')).some((g) => g.id === 'gf_A_rt');
  assert(
    gfAfterInsert && gfDeleted && !gfAfterDelete && wrkHardDelete === false,
    'Realtime geofence INSERT/DELETE sync to SQLite; workout hard DELETE is ignored'
  );

  // 8d. Channel wiring: per-user filter, invalidation callback, cleanup on unsubscribe
  const bindings = [];
  let removedChannel = null;
  const appliedFor = [];
  const fakeChannel = {
    on(type, filter, cb) {
      bindings.push({ type, filter, cb });
      return fakeChannel;
    },
    subscribe() {
      return fakeChannel;
    },
  };
  const unsubscribe = subscribeToUserRealtime('user_A', {
    supabase: {
      channel: () => fakeChannel,
      removeChannel: async (ch) => {
        removedChannel = ch;
      },
    },
    repo: rtRepo,
    onApplied: (uid) => appliedFor.push(uid),
  });
  const workoutBinding = bindings.find((b) => b.filter.table === 'workouts');
  workoutBinding.cb({ eventType: 'INSERT', new: cloudWorkoutRow({ id: 'wrk_A_rt2' }), old: {} });
  await new Promise((r) => setTimeout(r, 20));
  unsubscribe();
  const noopUnsub = subscribeToUserRealtime('user_A', { supabase: null });
  assert(
    bindings.length === 2 &&
      bindings.every((b) => b.type === 'postgres_changes' && b.filter.filter === 'user_id=eq.user_A') &&
      appliedFor.length === 1 &&
      appliedFor[0] === 'user_A' &&
      removedChannel === fakeChannel &&
      typeof noopUnsub === 'function',
    'subscribeToUserRealtime filters by user_id, invalidates on change and removes channel on unsubscribe'
  );

  memDb.close();

  // =========================================================================
  // TEST GROUP 9: Week 2 TV1 Context-Aware Battery, Pedometer & Tracking Store
  // =========================================================================
  console.log('\n🏃 TEST GROUP 9: Week 2 TV1 Context-Aware Battery, Pedometer & Tracking...');

  const { subscribePedometerSafely } = load(
    path.join(PROJECT_DIR, 'src/modules/benchmark/batteryOptimizer.js')
  );
  const { isSignificantMovement } = load(
    path.join(PROJECT_DIR, 'src/modules/gps/LocationService.js')
  );
  const { useTrackingStore } = load(
    path.join(PROJECT_DIR, 'src/store/useTrackingStore.ts')
  );

  assert(
    isSignificantMovement(0.8, 0.2) === false &&
      isSignificantMovement(2.0, 0) === true &&
      isSignificantMovement(0.5, 0.9) === true,
    'isSignificantMovement filters sub-1.5m GPS drift while keeping real movement'
  );

  batteryOptimizer.setMode('HIGH_ACCURACY');
  batteryOptimizer.resetContextState();
  batteryOptimizer.setAutoContextEnabled(true);

  const ctx0 = batteryOptimizer.applyContextSignal({ speedMs: 0.1, stepDelta: 0, nowMs: 1000 });
  const ctx10s = batteryOptimizer.applyContextSignal({ speedMs: 0.1, stepDelta: 0, nowMs: 11000 });
  const ctx16s = batteryOptimizer.applyContextSignal({ speedMs: 0.1, stepDelta: 0, nowMs: 17000 });
  assert(
    ctx0.switched === false &&
      ctx10s.switched === false &&
      ctx16s.switched === true &&
      ctx16s.mode === 'BALANCED_POWER' &&
      ctx16s.context === 'STATIONARY',
    'Context-Aware Battery downshifts to BALANCED_POWER after 15s continuous stationary'
  );

  const ctxWakeup = batteryOptimizer.applyContextSignal({ speedMs: 0.2, stepDelta: 4, nowMs: 18500 });
  assert(
    ctxWakeup.switched === true &&
      ctxWakeup.mode === 'HIGH_ACCURACY' &&
      ctxWakeup.context === 'MOVING',
    'Pedometer cadence immediately ramps GPS back up to HIGH_ACCURACY'
  );

  batteryOptimizer.setAutoContextEnabled(false);
  batteryOptimizer.applyContextSignal({ speedMs: 0, stepDelta: 0, nowMs: 50000 });
  const manualStay = batteryOptimizer.applyContextSignal({ speedMs: 0, stepDelta: 0, nowMs: 70000 });
  assert(
    manualStay.switched === false && batteryOptimizer.getCurrentConfig().name === 'HIGH_ACCURACY',
    'Disabling autoContextBattery prevents automatic mode overrides'
  );
  batteryOptimizer.setAutoContextEnabled(true);
  batteryOptimizer.resetContextState();

  let observedSteps = 0;
  const pedSub = await subscribePedometerSafely((s) => {
    observedSteps = s;
  });
  mockState.pedometerCallback?.({ steps: 18 });
  pedSub.remove();
  assert(
    pedSub.available === true && observedSteps === 18 && mockState.pedometerRemoved === true,
    'subscribePedometerSafely streams step counts and removes listener cleanly'
  );

  useTrackingStore.getState().setActivityType('BIKE');
  useTrackingStore.getState().setSessionState('RECORDING');
  useTrackingStore.getState().setSessionSteps(42);
  const storeAfterUpdate = useTrackingStore.getState();
  useTrackingStore.getState().resetSessionTelemetry();
  const storeAfterReset = useTrackingStore.getState();
  assert(
    storeAfterUpdate.activityType === 'BIKE' &&
      storeAfterUpdate.sessionState === 'RECORDING' &&
      storeAfterUpdate.sessionSteps === 42 &&
      storeAfterReset.sessionState === 'IDLE' &&
      storeAfterReset.sessionSteps === 0,
    'useTrackingStore manages activityType, recording state, steps and telemetry reset'
  );

  // =========================================================================
  // TEST GROUP 10: Week 2 TV3 Dashboard, Goals & Contextual Permissions
  // =========================================================================
  console.log('\n🏠 TEST GROUP 10: Week 2 TV3 Dashboard, Goals & Contextual Permissions...');

  const { goalSettingSchema } = load(
    path.join(PROJECT_DIR, 'src/screens/auth/authSchemas.ts')
  );
  const { requestPermissionWithContext } = load(
    path.join(PROJECT_DIR, 'src/services/permissions/permissionHelper.ts')
  );
  const { updateProfileMetrics } = load(
    path.join(PROJECT_DIR, 'src/services/api/authService.ts')
  );
  const tv3Db = load(path.join(PROJECT_DIR, 'src/services/database/localDb.ts'));

  assert(
    goalSettingSchema.safeParse({
      displayName: 'Nam Trung',
      weightKg: '68',
      heightCm: '172',
      weeklyGoalKm: '35',
    }).success === true &&
      goalSettingSchema.safeParse({
        displayName: 'A',
        weightKg: 10,
        heightCm: 170,
        weeklyGoalKm: 500,
      }).success === false,
    'goalSettingSchema coerces valid numeric strings and rejects out-of-range metrics'
  );

  // Already granted -> zero dialogs
  let alertCount = 0;
  const alreadyGranted = await requestPermissionWithContext(
    'location_foreground',
    { showRationale: true },
    {
      locationApi: {
        getForegroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
        requestForegroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
        getBackgroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
        requestBackgroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
      },
      alertFn: () => {
        alertCount += 1;
      },
    }
  );
  assert(
    alreadyGranted.granted === true && alertCount === 0,
    'Contextual permission returns immediately when already granted without extra prompts'
  );

  // Rationale -> OS request -> granted
  let osAsked = false;
  const rationaleGranted = await requestPermissionWithContext(
    'location_foreground',
    { showRationale: true },
    {
      locationApi: {
        getForegroundPermissionsAsync: async () => ({ status: 'undetermined', canAskAgain: true }),
        requestForegroundPermissionsAsync: async () => {
          osAsked = true;
          return { status: 'granted', canAskAgain: true };
        },
        getBackgroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
        requestBackgroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
      },
      alertFn: (_title, _msg, buttons) => {
        buttons?.[1]?.onPress?.();
      },
    }
  );
  assert(
    rationaleGranted.granted === true && osAsked === true,
    'Contextual permission shows rationale before requesting OS permission'
  );

  // Permanently denied -> opens Settings dialog
  let openedSettings = false;
  const blockedRes = await requestPermissionWithContext(
    'location_foreground',
    { promptSettingsOnBlocked: true },
    {
      locationApi: {
        getForegroundPermissionsAsync: async () => ({ status: 'denied', canAskAgain: false }),
        requestForegroundPermissionsAsync: async () => ({ status: 'denied', canAskAgain: false }),
        getBackgroundPermissionsAsync: async () => ({ status: 'denied', canAskAgain: false }),
        requestBackgroundPermissionsAsync: async () => ({ status: 'denied', canAskAgain: false }),
      },
      alertFn: (_title, _msg, buttons) => {
        buttons?.[1]?.onPress?.();
      },
      openSettingsFn: async () => {
        openedSettings = true;
      },
    }
  );
  assert(
    blockedRes.granted === false && blockedRes.openedSettings === true && openedSettings === true,
    'Permanently denied permission prompts user and triggers Linking.openSettings'
  );

  const updatedSession = await updateProfileMetrics(
    {
      uid: 'tv3_goal_user',
      email: 'tv3@uit.edu.vn',
      displayName: 'Nam Trung',
      weightKg: 65,
      heightCm: 170,
      weeklyGoalKm: 20,
      isOfflineMode: true,
    },
    {
      displayName: 'Nam Trung',
      weightKg: 70,
      heightCm: 175,
      weeklyGoalKm: 42,
    }
  );
  const storedTv3Profile = await tv3Db.getUserProfile('tv3_goal_user');
  assert(
    updatedSession.weeklyGoalKm === 42 &&
      updatedSession.weightKg === 70 &&
      storedTv3Profile?.weeklyGoalKm === 42 &&
      storedTv3Profile?.heightCm === 175 &&
      Boolean(mockState.secureStore.fitnesstracker_session_v1),
    'updateProfileMetrics updates SQLite user_profiles, SecureStore session and returns updated metrics'
  );
  delete mockState.secureStore.fitnesstracker_session_v1;

  // =========================================================================
  // TEST GROUP 11: Week 3 TV1 Workout Detail Replay, Deep Link & Share/Copy
  // =========================================================================
  console.log('\n🗺️ TEST GROUP 11: Week 3 TV1 Workout Detail, Segment Splits, Deep Link & Share...');

  const {
    isValidWorkoutId,
    computeSegmentBreakdowns,
    formatWorkoutShareSummary,
    copyWorkoutSummaryToClipboard,
    shareWorkoutReport,
  } = load(path.join(PROJECT_DIR, 'src/services/sharing/workoutDetailHelper.ts'));
  const { linkingConfig } = load(
    path.join(PROJECT_DIR, 'src/navigation/linkingConfig.ts')
  );

  assert(
    isValidWorkoutId('wrk_12345_abc-1') === true &&
      isValidWorkoutId('') === false &&
      isValidWorkoutId('  ') === false &&
      isValidWorkoutId('../bad_path') === false,
    'isValidWorkoutId accepts canonical workout IDs and rejects empty or malformed deep link params'
  );

  const splits = computeSegmentBreakdowns([
    [
      { latitude: 10.87, longitude: 106.803 },
      { latitude: 10.872, longitude: 106.803 },
    ],
    [
      { latitude: 10.875, longitude: 106.806 },
      { latitude: 10.877, longitude: 106.806 },
    ],
  ]);
  assert(
    splits.length === 2 &&
      splits[0].index === 1 &&
      splits[0].pointCount === 2 &&
      splits[0].distanceMeters > 200 &&
      splits[1].index === 2 &&
      splits[1].distanceMeters > 200,
    'computeSegmentBreakdowns splits Pause/Resume segments and measures each segment distance'
  );

  const detailSampleWorkout = createWorkoutRecordDraft({
    id: 'wrk_detail_99',
    userId: 'tv1_w3_user',
    activityType: 'RUN',
    weightKg: 70,
    startTime: 1700000000000,
    endTime: 1700001800000,
    durationSec: 1800,
    distanceMeters: 5000,
    gpsMode: 'HIGH_ACCURACY',
    routeSegments: [
      [
        { latitude: 10.87, longitude: 106.803 },
        { latitude: 10.872, longitude: 106.803 },
      ],
    ],
  });
  const viSummary = formatWorkoutShareSummary(detailSampleWorkout, {
    activityLabel: 'Chạy bộ',
    language: 'vi',
    segmentCount: 1,
  });
  const enSummary = formatWorkoutShareSummary(detailSampleWorkout, {
    activityLabel: 'Running',
    language: 'en',
    segmentCount: 1,
  });
  assert(
    viSummary.includes('5.00 km') &&
      viSummary.includes('fitnesstracker://workout/wrk_detail_99') &&
      enSummary.includes('Running') &&
      enSummary.includes('30:00'),
    'formatWorkoutShareSummary formats localized VI/EN workout reports with deep link'
  );

  await copyWorkoutSummaryToClipboard(viSummary);
  const shareOutcome = await shareWorkoutReport({
    workoutId: detailSampleWorkout.id,
    summaryText: viSummary,
    dialogTitle: 'Share workout',
  });
  assert(
    mockState.copiedText === viSummary &&
      shareOutcome === 'shared_file' &&
      mockState.writtenFiles.some((f) => f.uri === 'file:///mock/cache/workout_wrk_detail_99.txt') &&
      mockState.sharedFiles.includes('file:///mock/cache/workout_wrk_detail_99.txt'),
    'copyWorkoutSummaryToClipboard & shareWorkoutReport write summary via SDK 58 File/Paths and invoke Sharing'
  );

  assert(
    linkingConfig.prefixes.includes('fitnesstracker://') &&
      linkingConfig.config?.screens?.WorkoutDetail === 'workout/:workoutId' &&
      linkingConfig.config?.screens?.Main?.screens?.Tracking === 'tracking',
    'linkingConfig maps fitnesstracker://workout/:workoutId outside MainTabNavigator while keeping tracking deep link'
  );

  // =========================================================================
  // TEST GROUP 12: Week 3 TV4 Analytics Helper, Testing Pyramid & Maestro E2E
  // =========================================================================
  console.log('\n📈 TEST GROUP 12: Week 3 TV4 Analytics Trends, Jest Pyramid & Maestro E2E...');

  const {
    summarizeWorkouts,
    buildDailySeries,
    buildWeeklySeries,
    computeActivityBreakdown,
    getBucketMetricValue,
  } = load(path.join(PROJECT_DIR, 'src/services/analytics/analyticsHelper.ts'));

  const anchorMs = new Date('2026-12-20T12:00:00.000Z').getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const analyticsSamples = [
    createWorkoutRecordDraft({
      id: 'ana_1',
      userId: 'tv4_user',
      activityType: 'RUN',
      weightKg: 70,
      startTime: anchorMs - 1800000,
      endTime: anchorMs,
      durationSec: 1800,
      distanceMeters: 5000,
    }),
    createWorkoutRecordDraft({
      id: 'ana_2',
      userId: 'tv4_user',
      activityType: 'WALK',
      weightKg: 70,
      startTime: anchorMs - 2 * dayMs - 1200000,
      endTime: anchorMs - 2 * dayMs,
      durationSec: 1200,
      distanceMeters: 3000,
    }),
    {
      ...createWorkoutRecordDraft({
        id: 'ana_deleted',
        userId: 'tv4_user',
        activityType: 'BIKE',
        weightKg: 70,
        startTime: anchorMs - 900000,
        endTime: anchorMs,
        durationSec: 900,
        distanceMeters: 9000,
      }),
      deletedAt: anchorMs,
    },
  ];

  const anaTotals = summarizeWorkouts(analyticsSamples);
  assert(
    anaTotals.totalSessions === 2 &&
      Math.abs(anaTotals.totalDistanceKm - 8.0) < 0.01 &&
      anaTotals.totalDurationSec === 3000 &&
      anaTotals.totalCalories > 0,
    'summarizeWorkouts totals distance/duration/calories and ignores soft-deleted rows'
  );

  const dailyBuckets = buildDailySeries(analyticsSamples, anchorMs, 'vi');
  const weeklyBuckets = buildWeeklySeries(analyticsSamples, anchorMs, 'en');
  const anaBreakdown = computeActivityBreakdown(analyticsSamples);
  const runBreakdown = anaBreakdown.find((b) => b.type === 'RUN');
  const walkBreakdown = anaBreakdown.find((b) => b.type === 'WALK');
  assert(
    dailyBuckets.length === 7 &&
      Math.abs(getBucketMetricValue(dailyBuckets[6], 'distance') - 5) < 0.01 &&
      Math.abs(getBucketMetricValue(dailyBuckets[4], 'duration') - 20) < 0.01 &&
      weeklyBuckets.length === 4 &&
      runBreakdown?.sessions === 1 &&
      runBreakdown?.percent === 50 &&
      walkBreakdown?.distanceKm === 3 &&
      walkBreakdown?.percent === 50,
    'buildDailySeries, buildWeeklySeries & computeActivityBreakdown bucket 7d/4w trends accurately'
  );

  assert(
    fs.existsSync(path.join(PROJECT_DIR, 'jest.config.js')) &&
      fs.existsSync(path.join(PROJECT_DIR, 'tests/jest/jest.setup.js')) &&
      fs.existsSync(path.join(PROJECT_DIR, 'tests/jest/AnalyticsIntegration.test.tsx')) &&
      fs.existsSync(path.join(PROJECT_DIR, '.maestro/workout_flow.yaml')) &&
      fs.existsSync(path.join(PROJECT_DIR, 'src/components/SkeletonLoader.tsx')) &&
      fs.existsSync(path.join(PROJECT_DIR, 'src/screens/history/AnalyticsScreen.tsx')),
    'TV4 Week 3 deliverables (Jest pyramid, RNTL tests, Maestro E2E, SkeletonLoader & AnalyticsScreen) exist'
  );

  // =========================================================================
  // TEST GROUP 13: Week 4 Release Readiness, Security & Build Configuration
  // =========================================================================
  console.log('\n🚀 TEST GROUP 13: Week 4 Release Readiness, Security & Build Config...');

  const w4AppJson = JSON.parse(
    fs.readFileSync(path.join(PROJECT_DIR, 'app.json'), 'utf8')
  );
  const w4EasJson = JSON.parse(
    fs.readFileSync(path.join(PROJECT_DIR, 'eas.json'), 'utf8')
  );
  const w4PkgJson = JSON.parse(
    fs.readFileSync(path.join(PROJECT_DIR, 'package.json'), 'utf8')
  );
  const w4GitignoreText = fs.readFileSync(
    path.join(PROJECT_DIR, '.gitignore'),
    'utf8'
  );
  const w4MaestroFlowText = fs.readFileSync(
    path.join(PROJECT_DIR, '.maestro/workout_flow.yaml'),
    'utf8'
  );

  assert(
    w4AppJson.expo?.android?.package === 'com.uit.ie307.fitnesstrackerseminar' &&
      w4AppJson.expo?.ios?.bundleIdentifier === w4AppJson.expo?.android?.package &&
      w4MaestroFlowText.includes(`appId: ${w4AppJson.expo?.android?.package}`),
    'app.json Android/iOS IDs match and .maestro/workout_flow.yaml targets exact appId'
  );

  assert(
    w4EasJson.build?.development?.developmentClient === true &&
      w4EasJson.build?.preview?.android?.buildType === 'apk' &&
      w4EasJson.build?.production?.android?.buildType === 'app-bundle' &&
      w4EasJson.build?.production?.autoIncrement === true,
    'eas.json configures development, preview (.apk) and production (.aab autoIncrement) cleanly'
  );

  assert(
    w4GitignoreText.includes('.env') &&
      w4GitignoreText.includes('*.apk') &&
      w4GitignoreText.includes('*.aab') &&
      Boolean(w4PkgJson.scripts?.lint) &&
      Boolean(w4PkgJson.scripts?.['test:jest']) &&
      Boolean(w4PkgJson.scripts?.['verify:all']),
    '.gitignore protects .env/.apk/.aab artifacts and package.json exposes verify:all pipeline'
  );

  const locServiceSrc = fs.readFileSync(
    path.join(PROJECT_DIR, 'src/modules/gps/LocationService.js'),
    'utf8'
  );
  const mapScreenSrc = fs.readFileSync(
    path.join(PROJECT_DIR, 'src/modules/gps/MapScreen.js'),
    'utf8'
  );
  const bgTaskSrc = fs.readFileSync(
    path.join(PROJECT_DIR, 'src/modules/background/backgroundTask.js'),
    'utf8'
  );
  assert(
    locServiceSrc.includes('distanceInterval,') &&
      diagContent.includes('distanceInterval: 0'),
    'LocationService & geofenceDiagnostics pass distanceInterval (Android expo-location compliant)'
  );
  assert(
    mapScreenSrc.includes('multiGeofenceManager') &&
      mapScreenSrc.includes('recordGeofenceEvent') &&
      mapScreenSrc.includes('watcherRequestIdRef') &&
      bgTaskSrc.includes("notifications.foregroundTitle"),
    'MapScreen integrates MultiGeofenceManager, recordGeofenceEvent, watcher race guard & i18n background notice'
  );

  console.log('\n====================================================');
  console.log(`📊 TEST SUITE SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('====================================================');

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
