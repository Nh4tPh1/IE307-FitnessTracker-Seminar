import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityType } from '../../config/activityTypes';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { SupportedLanguage } from '../../locales/i18n';
import {
  GeofenceEventRecord,
  GeofenceRecord,
  UserProfileRecord,
  WorkoutRecord,
} from './schemaContract';
export const WORKOUT_DELETE_UNDO_WINDOW_MS = 5000;
export type WorkoutActivityFilter =
  | 'ALL'
  | 'WALK'
  | 'RUN'
  | 'BIKE';

export type WorkoutDateRangeFilter =
  | 'ALL'
  | 'LAST_7_DAYS'
  | 'LAST_30_DAYS'
  | 'LAST_90_DAYS';

export interface WorkoutHistoryFilters {
  activityType: WorkoutActivityFilter;
  dateRange: WorkoutDateRangeFilter;
}

export interface WorkoutHistoryQueryOptions
  extends WorkoutHistoryFilters {
  search?: string;
}

export type {
  GeofenceEventRecord,
  GeofenceRecord,
  UserProfileRecord,
  WorkoutRecord,
};

export interface SqlExecutor {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: (string | number | null)[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T[]>;
}

const PREF_KEYS = {
  LANGUAGE: 'pref_language_v1',
  DEFAULT_GPS_MODE: 'pref_default_gps_mode_v1',
} as const;

const SCHEMA_SQL = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS user_profiles (
    uid TEXT PRIMARY KEY NOT NULL,
    email TEXT NOT NULL,
    display_name TEXT NOT NULL,
    weight_kg REAL NOT NULL DEFAULT 65,
    height_cm REAL NOT NULL DEFAULT 170,
    weekly_goal_km REAL NOT NULL DEFAULT 20,
    avatar_local_uri TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workouts (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    activity_type TEXT NOT NULL,
    start_time INTEGER NOT NULL,
    end_time INTEGER NOT NULL,
    duration_sec INTEGER NOT NULL,
    distance_meters REAL NOT NULL,
    avg_pace_sec_per_km REAL,
    avg_speed_kmh REAL NOT NULL,
    calories REAL NOT NULL,
    gps_mode TEXT NOT NULL,
    route_segments_json TEXT NOT NULL,
    photo_local_uri TEXT,
    synced INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_workouts_user_time ON workouts(user_id, start_time DESC);
  CREATE TABLE IF NOT EXISTS geofences (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    radius REAL NOT NULL,
    hysteresis_meters REAL NOT NULL DEFAULT 15,
    dwell_time_ms INTEGER NOT NULL DEFAULT 30000,
    enabled INTEGER NOT NULL DEFAULT 1,
    notify_on_enter INTEGER NOT NULL DEFAULT 1,
    notify_on_exit INTEGER NOT NULL DEFAULT 1,
    synced INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_geofences_user ON geofences(user_id);
  CREATE TABLE IF NOT EXISTS geofence_events (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    geofence_id TEXT NOT NULL,
    geofence_name TEXT NOT NULL,
    event_type TEXT NOT NULL,
    distance_meters REAL,
    timestamp INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_geofence_events_user_time ON geofence_events(user_id, timestamp DESC);
  CREATE TABLE IF NOT EXISTS pending_geofence_deletes (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    PRIMARY KEY (user_id, id)
  );
`;

interface RawWorkoutRow {
  id: string;
  user_id: string;
  activity_type: ActivityType;
  start_time: number;
  end_time: number;
  duration_sec: number;
  distance_meters: number;
  avg_pace_sec_per_km: number | null;
  avg_speed_kmh: number;
  calories: number;
  gps_mode: string;
  route_segments_json: string;
  photo_local_uri: string | null;
  synced: number;
  deleted_at: number | null;
}

interface RawGeofenceRow {
  id: string;
  user_id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  hysteresis_meters: number;
  dwell_time_ms: number;
  enabled: number;
  notify_on_enter: number;
  notify_on_exit: number;
  synced: number;
}

interface RawGeofenceEventRow {
  id: string;
  user_id: string;
  geofence_id: string;
  geofence_name: string;
  event_type: 'ENTER' | 'DWELL' | 'EXIT';
  distance_meters: number | null;
  timestamp: number;
}

function mapWorkoutRow(r: RawWorkoutRow): WorkoutRecord {
  return {
    id: r.id,
    userId: r.user_id,
    activityType: r.activity_type,
    startTime: r.start_time,
    endTime: r.end_time,
    durationSec: r.duration_sec,
    distanceMeters: r.distance_meters,
    avgPaceSecPerKm: r.avg_pace_sec_per_km,
    avgSpeedKmh: r.avg_speed_kmh,
    calories: r.calories,
    gpsMode: r.gps_mode,
    routeSegmentsJson: r.route_segments_json,
    photoLocalUri: r.photo_local_uri,
    synced: r.synced === 1 ? 1 : 0,
    deletedAt: r.deleted_at,
  };
}

function mapGeofenceRow(r: RawGeofenceRow): GeofenceRecord {
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    latitude: r.latitude,
    longitude: r.longitude,
    radius: r.radius,
    hysteresisMeters: r.hysteresis_meters,
    dwellTimeMs: r.dwell_time_ms,
    enabled: Boolean(r.enabled),
    notifyOnEnter: Boolean(r.notify_on_enter),
    notifyOnExit: Boolean(r.notify_on_exit),
    synced: r.synced === 1 ? 1 : 0,
  };
}

function mapGeofenceEventRow(r: RawGeofenceEventRow): GeofenceEventRecord {
  return {
    id: r.id,
    userId: r.user_id,
    geofenceId: r.geofence_id,
    geofenceName: r.geofence_name,
    eventType: r.event_type,
    distanceMeters: r.distance_meters,
    timestamp: r.timestamp,
  };
}

/**
 * Creates a user-scoped SQLite repository over any compatible SqlExecutor
 * (used by expo-sqlite in runtime and node:sqlite in automated tests).
 */
export function createLocalRepository(getExecutor: () => Promise<SqlExecutor>) {
  async function init(): Promise<void> {
    const db = await getExecutor();
    await db.execAsync(SCHEMA_SQL);
  }

  async function upsertUserProfile(profile: UserProfileRecord): Promise<void> {
    const db = await getExecutor();
    await db.runAsync(
      `INSERT INTO user_profiles (uid, email, display_name, weight_kg, height_cm, weekly_goal_km, avatar_local_uri, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         email = excluded.email,
         display_name = excluded.display_name,
         weight_kg = excluded.weight_kg,
         height_cm = excluded.height_cm,
         weekly_goal_km = excluded.weekly_goal_km,
         avatar_local_uri = excluded.avatar_local_uri,
         updated_at = excluded.updated_at`,
      profile.uid,
      profile.email,
      profile.displayName,
      profile.weightKg,
      profile.heightCm,
      profile.weeklyGoalKm,
      profile.avatarLocalUri ?? null,
      profile.updatedAt
    );
  }

  async function getUserProfile(uid: string): Promise<UserProfileRecord | null> {
    const db = await getExecutor();
    const row = await db.getFirstAsync<{
      uid: string;
      email: string;
      display_name: string;
      weight_kg: number;
      height_cm: number;
      weekly_goal_km: number;
      avatar_local_uri: string | null;
      updated_at: number;
    }>('SELECT * FROM user_profiles WHERE uid = ?', uid);

    if (!row) return null;
    return {
      uid: row.uid,
      email: row.email,
      displayName: row.display_name,
      weightKg: row.weight_kg,
      heightCm: row.height_cm,
      weeklyGoalKm: row.weekly_goal_km,
      avatarLocalUri: row.avatar_local_uri,
      updatedAt: row.updated_at,
    };
  }

  async function seedDefaultGeofenceForUser(userId: string): Promise<void> {
    const db = await getExecutor();
    const existing = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM geofences WHERE user_id = ?',
      userId
    );
    if ((existing?.count ?? 0) > 0) return;

    await db.runAsync(
      `INSERT INTO geofences (id, user_id, name, latitude, longitude, radius, hysteresis_meters, dwell_time_ms, enabled, notify_on_enter, notify_on_exit, synced)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 0)`,
      `${userId}_${UIT_GEOFENCE.id}`,
      userId,
      UIT_GEOFENCE.name,
      UIT_GEOFENCE.latitude,
      UIT_GEOFENCE.longitude,
      UIT_GEOFENCE.radius,
      UIT_GEOFENCE.hysteresisMeters,
      UIT_GEOFENCE.dwellTimeMs
    );
  }

  async function insertWorkout(workout: WorkoutRecord): Promise<void> {
    const db = await getExecutor();
    await db.runAsync(
      `INSERT OR REPLACE INTO workouts (
         id, user_id, activity_type, start_time, end_time, duration_sec,
         distance_meters, avg_pace_sec_per_km, avg_speed_kmh, calories,
         gps_mode, route_segments_json, photo_local_uri, synced, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      workout.id,
      workout.userId,
      workout.activityType,
      workout.startTime,
      workout.endTime,
      workout.durationSec,
      workout.distanceMeters,
      workout.avgPaceSecPerKm ?? null,
      workout.avgSpeedKmh,
      workout.calories,
      workout.gpsMode,
      workout.routeSegmentsJson,
      workout.photoLocalUri ?? null,
      workout.synced,
      workout.deletedAt ?? null
    );
  }

  async function getWorkoutsForUser(
    userId: string,
    limit = 100,
    offset = 0,
    options: WorkoutHistoryQueryOptions = {
      activityType: 'ALL',
      dateRange: 'ALL',
    }
  ): Promise<WorkoutRecord[]> {
    const db = await getExecutor();

    const safeLimit = Math.max(1, Math.floor(limit));
    const safeOffset = Math.max(0, Math.floor(offset));

    const whereClauses: string[] = [
      'user_id = ?',
      'deleted_at IS NULL',
    ];

    const params: (string | number | null)[] = [userId];

    // 1. Lọc theo môn tập.
    if (options.activityType !== 'ALL') {
      whereClauses.push('UPPER(activity_type) = ?');
      params.push(options.activityType);
    }

    // 2. Lọc theo khoảng thời gian.
    const now = Date.now();

    let startTimeFrom: number | null = null;

    switch (options.dateRange) {
      case 'LAST_7_DAYS':
        startTimeFrom = now - 7 * 24 * 60 * 60 * 1000;
        break;

      case 'LAST_30_DAYS':
        startTimeFrom = now - 30 * 24 * 60 * 60 * 1000;
        break;

      case 'LAST_90_DAYS':
        startTimeFrom = now - 90 * 24 * 60 * 60 * 1000;
        break;

      default:
        break;
    }

    if (startTimeFrom !== null) {
      whereClauses.push('start_time >= ?');
      params.push(startTimeFrom);
    }

    // 3. Tìm kiếm theo môn tập hoặc ngày tập.
    const search = options.search?.trim().toLowerCase();

    if (search) {
      const searchPattern = `%${search}%`;

      whereClauses.push(`
        (
          UPPER(activity_type) LIKE UPPER(?)

          OR LOWER(
            CASE UPPER(activity_type)
              WHEN 'WALK' THEN 'walk walking di bo đi bộ'
              WHEN 'RUN' THEN 'run running chay chạy chạy bộ'
              WHEN 'BIKE' THEN 'bike cycling bicycle ride dap xe đạp xe'
              ELSE activity_type
            END
          ) LIKE ?

          OR strftime(
            '%Y-%m-%d',
            start_time / 1000,
            'unixepoch',
            'localtime'
          ) LIKE ?

          OR strftime(
            '%d/%m/%Y',
            start_time / 1000,
            'unixepoch',
            'localtime'
          ) LIKE ?

          OR strftime(
            '%d-%m-%Y',
            start_time / 1000,
            'unixepoch',
            'localtime'
          ) LIKE ?
        )
      `);

      params.push(
        searchPattern,
        searchPattern,
        searchPattern,
        searchPattern,
        searchPattern
      );
    }

    // 4. Phân trang.
    const sql = `
      SELECT *
      FROM workouts
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY start_time DESC, id DESC
      LIMIT ? OFFSET ?
    `;

    params.push(safeLimit, safeOffset);

    const rows = await db.getAllAsync<RawWorkoutRow>(
      sql,
      ...params
    );

    return rows.map(mapWorkoutRow);
  }

  async function getWorkoutById(userId: string, workoutId: string): Promise<WorkoutRecord | null> {
    const db = await getExecutor();
    const row = await db.getFirstAsync<RawWorkoutRow>(
      'SELECT * FROM workouts WHERE user_id = ? AND id = ? AND deleted_at IS NULL',
      userId,
      workoutId
    );
    return row ? mapWorkoutRow(row) : null;
  }

  async function softDeleteWorkout(
    userId: string,
    workoutId: string,
    deletedAt = Date.now()
  ): Promise<void> {
    const db = await getExecutor();
    await db.runAsync(
      'UPDATE workouts SET deleted_at = ?, synced = 0 WHERE user_id = ? AND id = ?',
      deletedAt,
      userId,
      workoutId
    );
  }

  async function restoreWorkout(userId: string, workoutId: string): Promise<void> {
    const db = await getExecutor();
    await db.runAsync(
      'UPDATE workouts SET deleted_at = NULL, synced = 0 WHERE user_id = ? AND id = ?',
      userId,
      workoutId
    );
  }

  async function getUnsyncedWorkouts(
    userId: string
  ): Promise<WorkoutRecord[]> {
    const db = await getExecutor();

    const syncCutoff =
      Date.now() - WORKOUT_DELETE_UNDO_WINDOW_MS;

    const rows = await db.getAllAsync<RawWorkoutRow>(
      `SELECT *
      FROM workouts
      WHERE user_id = ?
        AND synced = 0
        AND (
          deleted_at IS NULL
          OR deleted_at <= ?
        )
      ORDER BY start_time ASC`,
      userId,
      syncCutoff
    );

    return rows.map(mapWorkoutRow);
  }

  async function markWorkoutsSynced(
    userId: string,
    ids: string[],
    expectedStates?: {
      id: string;
      deletedAt: number | null;
    }[]
  ): Promise<void> {
    if (ids.length === 0) return;

    const db = await getExecutor();

    // Nếu không truyền trạng thái đối chiếu,
    // giữ lại hành vi cũ để tương thích.
    if (!expectedStates) {
      const placeholders = ids.map(() => '?').join(',');

      await db.runAsync(
        `UPDATE workouts
        SET synced = 1
        WHERE user_id = ?
          AND id IN (${placeholders})`,
        userId,
        ...ids
      );

      return;
    }

    // Chỉ đánh dấu synced khi trạng thái deleted_at
    // vẫn giống với trạng thái lúc bắt đầu đồng bộ.
    for (const expected of expectedStates) {
      await db.runAsync(
        `UPDATE workouts
        SET synced = 1
        WHERE user_id = ?
          AND id = ?
          AND synced = 0
          AND deleted_at IS ?`,
        userId,
        expected.id,
        expected.deletedAt
      );
    }
  }

  async function upsertCloudWorkouts(userId: string, remoteWorkouts: WorkoutRecord[]): Promise<void> {
    const db = await getExecutor();
    for (const w of remoteWorkouts) {
      if (w.userId !== userId) continue;
      const localExisting = await db.getFirstAsync<{
        synced: number;
        photo_local_uri: string | null;
      }>('SELECT synced, photo_local_uri FROM workouts WHERE id = ? AND user_id = ?', w.id, userId);

      // Never overwrite local unsynced mutations (such as pending soft-delete or new recording)
      if (localExisting && localExisting.synced === 0) continue;

      await insertWorkout({
        ...w,
        photoLocalUri: w.photoLocalUri ?? localExisting?.photo_local_uri ?? null,
        synced: 1,
      });
    }
  }

  async function getGeofencesForUser(userId: string): Promise<GeofenceRecord[]> {
    const db = await getExecutor();
    const rows = await db.getAllAsync<RawGeofenceRow>(
      'SELECT * FROM geofences WHERE user_id = ? ORDER BY name ASC',
      userId
    );
    return rows.map(mapGeofenceRow);
  }

  async function upsertGeofence(geofence: GeofenceRecord): Promise<void> {
    const db = await getExecutor();
    await db.runAsync(
      `INSERT OR REPLACE INTO geofences (
         id, user_id, name, latitude, longitude, radius,
         hysteresis_meters, dwell_time_ms, enabled, notify_on_enter, notify_on_exit, synced
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      geofence.id,
      geofence.userId,
      geofence.name,
      geofence.latitude,
      geofence.longitude,
      geofence.radius,
      geofence.hysteresisMeters,
      geofence.dwellTimeMs,
      geofence.enabled ? 1 : 0,
      geofence.notifyOnEnter ? 1 : 0,
      geofence.notifyOnExit ? 1 : 0,
      geofence.synced
    );
    await db.runAsync(
      'DELETE FROM pending_geofence_deletes WHERE user_id = ? AND id = ?',
      geofence.userId,
      geofence.id
    );
  }

  async function toggleGeofenceEnabled(
    userId: string,
    geofenceId: string,
    enabled: boolean
  ): Promise<void> {
    const db = await getExecutor();
    await db.runAsync(
      'UPDATE geofences SET enabled = ?, synced = 0 WHERE user_id = ? AND id = ?',
      enabled ? 1 : 0,
      userId,
      geofenceId
    );
  }

  async function deleteGeofence(
    userId: string,
    geofenceId: string,
    options?: { recordPending?: boolean }
  ): Promise<void> {
    const db = await getExecutor();
    await db.runAsync('DELETE FROM geofences WHERE user_id = ? AND id = ?', userId, geofenceId);
    if (options?.recordPending === false) {
      await db.runAsync(
        'DELETE FROM pending_geofence_deletes WHERE user_id = ? AND id = ?',
        userId,
        geofenceId
      );
    } else {
      await db.runAsync(
        'INSERT OR REPLACE INTO pending_geofence_deletes (id, user_id) VALUES (?, ?)',
        geofenceId,
        userId
      );
    }
  }

  async function getPendingGeofenceDeletes(userId: string): Promise<string[]> {
    const db = await getExecutor();
    const rows = await db.getAllAsync<{ id: string }>(
      'SELECT id FROM pending_geofence_deletes WHERE user_id = ?',
      userId
    );
    return rows.map((r) => r.id);
  }

  async function clearPendingGeofenceDeletes(userId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await getExecutor();
    const placeholders = ids.map(() => '?').join(',');
    await db.runAsync(
      `DELETE FROM pending_geofence_deletes WHERE user_id = ? AND id IN (${placeholders})`,
      userId,
      ...ids
    );
  }

  async function getUnsyncedGeofences(userId: string): Promise<GeofenceRecord[]> {
    const db = await getExecutor();
    const rows = await db.getAllAsync<RawGeofenceRow>(
      'SELECT * FROM geofences WHERE user_id = ? AND synced = 0',
      userId
    );
    return rows.map(mapGeofenceRow);
  }

  async function markGeofencesSynced(userId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await getExecutor();
    const placeholders = ids.map(() => '?').join(',');
    await db.runAsync(
      `UPDATE geofences SET synced = 1 WHERE user_id = ? AND id IN (${placeholders})`,
      userId,
      ...ids
    );
  }

  async function upsertCloudGeofences(
    userId: string,
    remoteGeofences: GeofenceRecord[]
  ): Promise<void> {
    const db = await getExecutor();
    const pendingDeletes = new Set(await getPendingGeofenceDeletes(userId));
    for (const gf of remoteGeofences) {
      if (gf.userId !== userId) continue;
      if (pendingDeletes.has(gf.id)) continue;
      const localExisting = await db.getFirstAsync<{ synced: number }>(
        'SELECT synced FROM geofences WHERE id = ? AND user_id = ?',
        gf.id,
        userId
      );
      if (localExisting && localExisting.synced === 0) continue;

      await upsertGeofence({ ...gf, synced: 1 });
    }
  }

  async function pruneDeletedCloudGeofences(
    userId: string,
    remoteIds: string[]
  ): Promise<void> {
    const db = await getExecutor();
    if (remoteIds.length === 0) {
      await db.runAsync('DELETE FROM geofences WHERE user_id = ? AND synced = 1', userId);
      return;
    }
    const placeholders = remoteIds.map(() => '?').join(',');
    await db.runAsync(
      `DELETE FROM geofences WHERE user_id = ? AND synced = 1 AND id NOT IN (${placeholders})`,
      userId,
      ...remoteIds
    );
  }

  async function insertGeofenceEvent(event: GeofenceEventRecord): Promise<void> {
    const db = await getExecutor();
    await db.runAsync(
      `INSERT OR REPLACE INTO geofence_events (
         id, user_id, geofence_id, geofence_name, event_type, distance_meters, timestamp
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      event.id,
      event.userId,
      event.geofenceId,
      event.geofenceName,
      event.eventType,
      event.distanceMeters ?? null,
      event.timestamp
    );
  }

  async function getRecentGeofenceEvents(
    userId: string,
    limit = 5
  ): Promise<GeofenceEventRecord[]> {
    const db = await getExecutor();
    const rows = await db.getAllAsync<RawGeofenceEventRow>(
      'SELECT * FROM geofence_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT ?',
      userId,
      limit
    );
    return rows.map(mapGeofenceEventRow);
  }

  async function getDashboardSummary(userId: string): Promise<{
    todayDistanceMeters: number;
    todayCalories: number;
    todayDurationSec: number;
    todaySessions: number;
    weeklyDistanceMeters: number;
  }> {
    const db = await getExecutor();
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayOfWeek = now.getDay() === 0 ? 6 : now.getDay() - 1;
    const startOfWeek = startOfToday - dayOfWeek * 86400000;

    const todayRow = await db.getFirstAsync<{
      dist: number | null;
      kcal: number | null;
      dur: number | null;
      cnt: number | null;
    }>(
      `SELECT SUM(distance_meters) as dist, SUM(calories) as kcal, SUM(duration_sec) as dur, COUNT(*) as cnt
       FROM workouts WHERE user_id = ? AND deleted_at IS NULL AND start_time >= ?`,
      userId,
      startOfToday
    );

    const weekRow = await db.getFirstAsync<{ dist: number | null }>(
      `SELECT SUM(distance_meters) as dist
       FROM workouts WHERE user_id = ? AND deleted_at IS NULL AND start_time >= ?`,
      userId,
      startOfWeek
    );

    return {
      todayDistanceMeters: todayRow?.dist ?? 0,
      todayCalories: Math.round((todayRow?.kcal ?? 0) * 10) / 10,
      todayDurationSec: todayRow?.dur ?? 0,
      todaySessions: todayRow?.cnt ?? 0,
      weeklyDistanceMeters: weekRow?.dist ?? 0,
    };
  }

  async function clearSensitiveUserCache(userId?: string): Promise<void> {
    if (!userId) return;
    const db = await getExecutor();
    await db.runAsync('DELETE FROM user_profiles WHERE uid = ?', userId);
  }

  return {
    init,
    upsertUserProfile,
    getUserProfile,
    seedDefaultGeofenceForUser,
    insertWorkout,
    getWorkoutsForUser,
    getWorkoutById,
    softDeleteWorkout,
    restoreWorkout,
    getUnsyncedWorkouts,
    markWorkoutsSynced,
    upsertCloudWorkouts,
    getGeofencesForUser,
    upsertGeofence,
    toggleGeofenceEnabled,
    deleteGeofence,
    getPendingGeofenceDeletes,
    clearPendingGeofenceDeletes,
    getUnsyncedGeofences,
    markGeofencesSynced,
    upsertCloudGeofences,
    pruneDeletedCloudGeofences,
    insertGeofenceEvent,
    getRecentGeofenceEvents,
    getDashboardSummary,
    clearSensitiveUserCache,
  };
}

let dbPromise: Promise<SqlExecutor> | null = null;

async function getDefaultExecutor(): Promise<SqlExecutor> {
  if (!dbPromise) {
    dbPromise = (async () => {
      // Dynamic require keeps pure-Node unit tests independent of expo-sqlite native runtime
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const SQLite = require('expo-sqlite') as typeof import('expo-sqlite');
      const db = await SQLite.openDatabaseAsync('fitness_tracker.db');
      await db.execAsync(SCHEMA_SQL);
      return db as unknown as SqlExecutor;
    })();
  }
  return dbPromise;
}

const defaultRepo = createLocalRepository(getDefaultExecutor);

export const initLocalDb = defaultRepo.init;
export const upsertUserProfile = defaultRepo.upsertUserProfile;
export const getUserProfile = defaultRepo.getUserProfile;
export const seedDefaultGeofenceForUser = defaultRepo.seedDefaultGeofenceForUser;
export const insertWorkout = defaultRepo.insertWorkout;
export const getWorkoutsForUser = defaultRepo.getWorkoutsForUser;
export const getWorkoutById = defaultRepo.getWorkoutById;
export const softDeleteWorkout = defaultRepo.softDeleteWorkout;
export const restoreWorkout = defaultRepo.restoreWorkout;
export const getUnsyncedWorkouts = defaultRepo.getUnsyncedWorkouts;
export const markWorkoutsSynced = defaultRepo.markWorkoutsSynced;
export const upsertCloudWorkouts = defaultRepo.upsertCloudWorkouts;
export const getGeofencesForUser = defaultRepo.getGeofencesForUser;
export const upsertGeofence = defaultRepo.upsertGeofence;
export const toggleGeofenceEnabled = defaultRepo.toggleGeofenceEnabled;
export const deleteGeofence = defaultRepo.deleteGeofence;
export const getPendingGeofenceDeletes = defaultRepo.getPendingGeofenceDeletes;
export const clearPendingGeofenceDeletes = defaultRepo.clearPendingGeofenceDeletes;
export const getUnsyncedGeofences = defaultRepo.getUnsyncedGeofences;
export const markGeofencesSynced = defaultRepo.markGeofencesSynced;
export const upsertCloudGeofences = defaultRepo.upsertCloudGeofences;
export const pruneDeletedCloudGeofences = defaultRepo.pruneDeletedCloudGeofences;
export const insertGeofenceEvent = defaultRepo.insertGeofenceEvent;
export const getRecentGeofenceEvents = defaultRepo.getRecentGeofenceEvents;
export const getDashboardSummary = defaultRepo.getDashboardSummary;
export const clearSensitiveUserCache = defaultRepo.clearSensitiveUserCache;

export async function getStoredLanguage(): Promise<SupportedLanguage | null> {
  const val = await AsyncStorage.getItem(PREF_KEYS.LANGUAGE);
  return val === 'vi' || val === 'en' ? val : null;
}

export async function setStoredLanguage(lang: SupportedLanguage): Promise<void> {
  await AsyncStorage.setItem(PREF_KEYS.LANGUAGE, lang);
}

export async function getStoredGpsMode(): Promise<string | null> {
  return AsyncStorage.getItem(PREF_KEYS.DEFAULT_GPS_MODE);
}

export async function setStoredGpsMode(mode: string): Promise<void> {
  await AsyncStorage.setItem(PREF_KEYS.DEFAULT_GPS_MODE, mode);
}
