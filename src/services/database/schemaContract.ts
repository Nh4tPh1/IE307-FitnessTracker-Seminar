import { ActivityType } from '../../config/activityTypes';
import {
  calculateCalories,
  calculatePaceSecPerKm,
  calculateSpeedKmh,
} from '../fitnessCalculator';

export const LOCAL_DB_SCHEMA_VERSION = 1;

export interface RoutePoint {
  latitude: number;
  longitude: number;
}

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

export interface CreateWorkoutDraftInput {
  id?: string;
  userId: string;
  activityType: ActivityType;
  weightKg: number;
  startTime: number;
  endTime: number;
  durationSec: number;
  distanceMeters: number;
  gpsMode: string;
  routeSegments: RoutePoint[][];
  photoLocalUri?: string | null;
}

export interface CreateGeofenceDraftInput {
  id?: string;
  userId: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  hysteresisMeters?: number;
  dwellTimeMs?: number;
  enabled?: boolean;
  notifyOnEnter?: boolean;
  notifyOnExit?: boolean;
}

function generateLocalId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

/**
 * Canonical factory creating a ready-to-persist WorkoutRecord (shared by Tracking & Cloud Sync).
 */
export function createWorkoutRecordDraft(input: CreateWorkoutDraftInput): WorkoutRecord {
  const safeDuration = Math.max(0, Math.round(input.durationSec));
  const safeDistance = Math.max(0, Number(input.distanceMeters) || 0);
  const calories = calculateCalories({
    activityType: input.activityType,
    weightKg: input.weightKg,
    durationSec: safeDuration,
  });

  return {
    id: input.id ?? generateLocalId('wrk'),
    userId: input.userId,
    activityType: input.activityType,
    startTime: input.startTime,
    endTime: input.endTime,
    durationSec: safeDuration,
    distanceMeters: safeDistance,
    avgPaceSecPerKm: calculatePaceSecPerKm(safeDistance, safeDuration),
    avgSpeedKmh: calculateSpeedKmh(safeDistance, safeDuration),
    calories,
    gpsMode: input.gpsMode,
    routeSegmentsJson: JSON.stringify(input.routeSegments ?? []),
    photoLocalUri: input.photoLocalUri ?? null,
    synced: 0,
    deletedAt: null,
  };
}

/**
 * Canonical factory creating a custom GeofenceRecord with safe radius clamping.
 */
export function createGeofenceRecordDraft(input: CreateGeofenceDraftInput): GeofenceRecord {
  const clampedRadius = Math.max(50, Math.min(5000, Math.round(input.radius || 150)));
  return {
    id: input.id ?? generateLocalId('gf'),
    userId: input.userId,
    name: input.name.trim() || 'Custom Zone',
    latitude: input.latitude,
    longitude: input.longitude,
    radius: clampedRadius,
    hysteresisMeters: input.hysteresisMeters ?? 15,
    dwellTimeMs: input.dwellTimeMs ?? 30000,
    enabled: input.enabled ?? true,
    notifyOnEnter: input.notifyOnEnter ?? true,
    notifyOnExit: input.notifyOnExit ?? true,
    synced: 0,
  };
}

export function createGeofenceEventDraft(params: {
  id?: string;
  userId: string;
  geofenceId: string;
  geofenceName: string;
  eventType: 'ENTER' | 'DWELL' | 'EXIT';
  distanceMeters?: number | null;
  timestamp?: number;
}): GeofenceEventRecord {
  return {
    id: params.id ?? generateLocalId('gfev'),
    userId: params.userId,
    geofenceId: params.geofenceId,
    geofenceName: params.geofenceName,
    eventType: params.eventType,
    distanceMeters: params.distanceMeters ?? null,
    timestamp: params.timestamp ?? Date.now(),
  };
}

/**
 * Safely parses serialized route segments with a defensive empty array fallback.
 */
export function parseRouteSegments(routeSegmentsJson: string): RoutePoint[][] {
  if (!routeSegmentsJson) return [];
  try {
    const parsed = JSON.parse(routeSegmentsJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((seg): seg is RoutePoint[] => Array.isArray(seg))
      .map((seg) =>
        seg.filter(
          (pt): pt is RoutePoint =>
            Boolean(pt) &&
            typeof pt === 'object' &&
            typeof (pt as RoutePoint).latitude === 'number' &&
            typeof (pt as RoutePoint).longitude === 'number'
        )
      );
  } catch {
    return [];
  }
}
