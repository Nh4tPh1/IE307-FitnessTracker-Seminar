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
};

function createNativeMocks(mockAppState = { currentState: 'background' }) {
  return {
    'react-native': {
      AppState: mockAppState,
      Platform: { OS: 'android' },
      Alert: { alert: () => {} },
    },
    'expo-location': {
      Accuracy: { Balanced: 3, High: 4, BestForNavigation: 6 },
      GeofencingEventType: { Enter: 1, Exit: 2 },
      requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      requestBackgroundPermissionsAsync: async () => ({ status: 'granted' }),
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
      Paths: { document: 'file:///mock/documents' },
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

  console.log('\n📦 TEST GROUP 3: Background Task Geofencing & Notifications');

  uitGeofenceMonitor.reset();
  const bgLocationFn = mockState.taskCallbacks[bgMod.BACKGROUND_LOCATION_TASK];
  const bgGeofenceFn = mockState.taskCallbacks[bgMod.BACKGROUND_GEOFENCE_TASK];

  assert(typeof bgLocationFn === 'function', 'BACKGROUND_LOCATION_TASK registered via defineTask');
  assert(typeof bgGeofenceFn === 'function', 'BACKGROUND_GEOFENCE_TASK registered via defineTask');

  mockAppState.currentState = 'active';
  await bgLocationFn({ data: { locations: [{ coords: inside, timestamp: 500 }] } });
  assert(
    uitGeofenceMonitor.confirmedInside === null && mockState.scheduledNotifications.length === 0,
    'BACKGROUND_LOCATION_TASK skips evaluation while Foreground AppState is active'
  );

  mockAppState.currentState = 'background';
  await bgLocationFn({ data: { locations: [{ coords: outside, timestamp: 1000 }] } });
  await bgLocationFn({ data: { locations: [{ coords: inside, timestamp: 2000 }] } });
  await bgLocationFn({ data: { locations: [{ coords: inside, timestamp: 3000 }] } });

  assert(
    mockState.scheduledNotifications.length === 1 &&
      mockState.scheduledNotifications[0].content.title.includes('Đã đến khuôn viên UIT'),
    'Background task automatically fires ENTER local notification without MapScreen active'
  );

  await bgGeofenceFn({ data: { eventType: 1, region: { identifier: UIT_GEOFENCE.id } } });
  assert(
    mockState.scheduledNotifications.length === 1,
    'Native Geofence Enter deduplicates notification already fired by background tracker'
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
      mockState.scheduledNotifications[1].content.title.includes('DWELL'),
    'Background task automatically fires DWELL notification after staying 30s inside'
  );

  await bgLocationFn({ data: { locations: [{ coords: outside175m, timestamp: 39000 }] } });
  await bgLocationFn({ data: { locations: [{ coords: outside175m, timestamp: 40000 }] } });
  assert(
    mockState.scheduledNotifications.length === 3 &&
      mockState.scheduledNotifications[2].content.title.includes('Đã rời khuôn viên UIT'),
    'Background task automatically fires EXIT local notification'
  );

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

  console.log('\n====================================================');
  console.log(`📊 TEST SUITE SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('====================================================');

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
