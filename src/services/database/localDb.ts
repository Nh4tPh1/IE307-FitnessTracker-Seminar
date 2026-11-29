import * as SQLite from 'expo-sqlite';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityType } from '../../config/activityTypes';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { SupportedLanguage } from '../../locales/i18n';

export interface UserProfileRecord {
  uid: string;
  email: string;
  displayName: string;
  weightKg: number;
  heightCm: number;
  weeklyGoalKm: number;
  avatarLocalUri: string | null;
  updatedAt: number;
}

export interface WorkoutRecord {
  id: string;
  userId: string;
  activityType: ActivityType;
  startTime: number;
  endTime: number;
  durationSec: number;
  distanceMeters: number;
  avgPaceSecPerKm: number | null;
  avgSpeedKmh: number;
  calories: number;
  gpsMode: string;
  routeSegmentsJson: string;
  photoLocalUri: string | null;
  synced: 0 | 1;
  deletedAt: number | null;
}

export interface GeofenceRecord {
  id: string;
  userId: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  hysteresisMeters: number;
  dwellTimeMs: number;
  enabled: boolean;
  notifyOnEnter: boolean;
  notifyOnExit: boolean;
  synced: 0 | 1;
}

export interface GeofenceEventRecord {
  id: string;
  userId: string;
  geofenceId: string;
  geofenceName: string;
  eventType: 'ENTER' | 'DWELL' | 'EXIT';
  distanceMeters: number | null;
  timestamp: number;
}

const PREF_KEYS = {
  LANGUAGE: 'pref_language_v1',
  DEFAULT_GPS_MODE: 'pref_default_gps_mode_v1',
} as const;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('fitness_tracker.db');
      await db.execAsync(`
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
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function initLocalDb(): Promise<void> {
  await getDb();
}

export async function upsertUserProfile(profile: UserProfileRecord): Promise<void> {
  const db = await getDb();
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
    profile.avatarLocalUri,
    profile.updatedAt
  );
}

export async function getUserProfile(uid: string): Promise<UserProfileRecord | null> {
  const db = await getDb();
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

export async function seedDefaultGeofenceForUser(userId: string): Promise<void> {
  const db = await getDb();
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

export async function insertWorkout(workout: WorkoutRecord): Promise<void> {
  const db = await getDb();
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
    workout.avgPaceSecPerKm,
    workout.avgSpeedKmh,
    workout.calories,
    workout.gpsMode,
    workout.routeSegmentsJson,
    workout.photoLocalUri,
    workout.synced,
    workout.deletedAt
  );
}

export async function getWorkoutsForUser(userId: string, limit = 100): Promise<WorkoutRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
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
    synced: 0 | 1;
    deleted_at: number | null;
  }>(
    'SELECT * FROM workouts WHERE user_id = ? AND deleted_at IS NULL ORDER BY start_time DESC LIMIT ?',
    userId,
    limit
  );

  return rows.map((r) => ({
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
    synced: r.synced,
    deletedAt: r.deleted_at,
  }));
}

export async function getRecentGeofenceEvents(userId: string, limit = 5): Promise<GeofenceEventRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    id: string;
    user_id: string;
    geofence_id: string;
    geofence_name: string;
    event_type: 'ENTER' | 'DWELL' | 'EXIT';
    distance_meters: number | null;
    timestamp: number;
  }>(
    'SELECT * FROM geofence_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT ?',
    userId,
    limit
  );

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    geofenceId: r.geofence_id,
    geofenceName: r.geofence_name,
    eventType: r.event_type,
    distanceMeters: r.distance_meters,
    timestamp: r.timestamp,
  }));
}

export async function getDashboardSummary(userId: string): Promise<{
  todayDistanceMeters: number;
  todayCalories: number;
  todayDurationSec: number;
  todaySessions: number;
  weeklyDistanceMeters: number;
}> {
  const db = await getDb();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayOfWeek = now.getDay() === 0 ? 6 : now.getDay() - 1; // Monday = 0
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

/** Clears non-sensitive cached profile on explicit sign-out without destroying unsynced offline workouts. */
export async function clearSensitiveUserCache(userId?: string): Promise<void> {
  if (!userId) return;
  const db = await getDb();
  await db.runAsync('DELETE FROM user_profiles WHERE uid = ?', userId);
}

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
