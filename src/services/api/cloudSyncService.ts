import { useEffect } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ActivityType } from '../../config/activityTypes';
import { isSupabaseConfigured } from '../../config/env';
import { addAppBreadcrumb, captureAppError } from '../monitoring/sentry';
import {
  GeofenceEventRecord,
  GeofenceRecord,
  WorkoutRecord,
} from '../database/schemaContract';
import * as localDb from '../database/localDb';
import { RequestRaceGuard } from './fetchClient';
import { queryClient } from './queryClient';
import { getSupabaseClient } from './supabaseClient';

export interface SupabaseWorkoutRow {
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
  deleted_at: number | null;
}

export interface SupabaseGeofenceRow {
  id: string;
  user_id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  hysteresis_meters: number;
  dwell_time_ms: number;
  enabled: boolean;
  notify_on_enter: boolean;
  notify_on_exit: boolean;
}

export interface SupabaseGeofenceEventRow {
  id: string;
  user_id: string;
  geofence_id: string;
  geofence_name: string;
  event_type: 'ENTER' | 'DWELL' | 'EXIT';
  distance_meters: number | null;
  timestamp: number;
}

export interface SyncSummary {
  status: 'synced' | 'offline_skipped' | 'stale_aborted';
  pushedWorkouts: number;
  pulledWorkouts: number;
  pushedGeofences: number;
  pulledGeofences: number;
}

export interface SyncRepository {
  getUnsyncedWorkouts: (userId: string) => Promise<WorkoutRecord[]>;
  markWorkoutsSynced: (
    userId: string,
    ids: string[],
    expectedStates?: {
      id: string;
      deletedAt: number | null;
    }[]
  ) => Promise<void>;
  upsertCloudWorkouts: (userId: string, records: WorkoutRecord[]) => Promise<void>;
  getUnsyncedGeofences: (userId: string) => Promise<GeofenceRecord[]>;
  markGeofencesSynced: (userId: string, ids: string[]) => Promise<void>;
  upsertCloudGeofences: (userId: string, records: GeofenceRecord[]) => Promise<void>;
  getPendingGeofenceDeletes?: (userId: string) => Promise<string[]>;
  clearPendingGeofenceDeletes?: (userId: string, ids: string[]) => Promise<void>;
  pruneDeletedCloudGeofences?: (userId: string, remoteIds: string[]) => Promise<void>;
}

const syncRaceGuard = new RequestRaceGuard();

export function toSupabaseWorkoutRow(w: WorkoutRecord): SupabaseWorkoutRow {
  return {
    id: w.id,
    user_id: w.userId,
    activity_type: w.activityType,
    start_time: w.startTime,
    end_time: w.endTime,
    duration_sec: w.durationSec,
    distance_meters: w.distanceMeters,
    avg_pace_sec_per_km: w.avgPaceSecPerKm ?? null,
    avg_speed_kmh: w.avgSpeedKmh,
    calories: w.calories,
    gps_mode: w.gpsMode,
    route_segments_json: w.routeSegmentsJson,
    deleted_at: w.deletedAt ?? null,
  };
}

export function fromSupabaseWorkoutRow(row: SupabaseWorkoutRow): WorkoutRecord {
  return {
    id: row.id,
    userId: row.user_id,
    activityType: row.activity_type,
    startTime: row.start_time,
    endTime: row.end_time,
    durationSec: row.duration_sec,
    distanceMeters: row.distance_meters,
    avgPaceSecPerKm: row.avg_pace_sec_per_km ?? null,
    avgSpeedKmh: row.avg_speed_kmh,
    calories: row.calories,
    gpsMode: row.gps_mode,
    routeSegmentsJson: row.route_segments_json,
    photoLocalUri: null,
    synced: 1,
    deletedAt: row.deleted_at ?? null,
  };
}

export function toSupabaseGeofenceRow(gf: GeofenceRecord): SupabaseGeofenceRow {
  return {
    id: gf.id,
    user_id: gf.userId,
    name: gf.name,
    latitude: gf.latitude,
    longitude: gf.longitude,
    radius: gf.radius,
    hysteresis_meters: gf.hysteresisMeters,
    dwell_time_ms: gf.dwellTimeMs,
    enabled: gf.enabled,
    notify_on_enter: gf.notifyOnEnter,
    notify_on_exit: gf.notifyOnExit,
  };
}

export function fromSupabaseGeofenceRow(row: SupabaseGeofenceRow): GeofenceRecord {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    radius: row.radius,
    hysteresisMeters: row.hysteresis_meters,
    dwellTimeMs: row.dwell_time_ms,
    enabled: Boolean(row.enabled),
    notifyOnEnter: Boolean(row.notify_on_enter),
    notifyOnExit: Boolean(row.notify_on_exit),
    synced: 1,
  };
}

export function toSupabaseGeofenceEventRow(ev: GeofenceEventRecord): SupabaseGeofenceEventRow {
  return {
    id: ev.id,
    user_id: ev.userId,
    geofence_id: ev.geofenceId,
    geofence_name: ev.geofenceName,
    event_type: ev.eventType,
    distance_meters: ev.distanceMeters ?? null,
    timestamp: ev.timestamp,
  };
}

export function invalidateUserFitnessQueries(userId: string): void {
  void queryClient.invalidateQueries({ queryKey: ['workouts', userId] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard', userId] });
  void queryClient.invalidateQueries({ queryKey: ['geofences', userId] });
  void queryClient.invalidateQueries({ queryKey: ['analytics', userId] });
}

export function abortPendingCloudSync(): void {
  syncRaceGuard.abortAll();
}

/**
 * Bidirectional offline-first sync: pushes unsynced local rows (synced=0 -> 1)
 * then pulls remote rows for the authenticated user, guarded against stale races.
 */
export async function syncUserData(
  userId: string,
  deps?: {
    repo?: SyncRepository;
    supabase?: ReturnType<typeof getSupabaseClient>;
    skipSessionCheck?: boolean;
  }
): Promise<SyncSummary> {
  const emptySummary: SyncSummary = {
    status: 'offline_skipped',
    pushedWorkouts: 0,
    pulledWorkouts: 0,
    pushedGeofences: 0,
    pulledGeofences: 0,
  };

  if (!userId) return emptySummary;

  const supabase = deps?.supabase ?? (isSupabaseConfigured() ? getSupabaseClient() : null);
  if (!supabase) return emptySummary;

  if (!deps?.skipSessionCheck) {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.user || sessionData.session.user.id !== userId) {
      return emptySummary;
    }
  }

  const repo: SyncRepository = deps?.repo ?? localDb;
  const { generation } = syncRaceGuard.start();

  try {
    let pushedWorkouts = 0;
    let pushedGeofences = 0;

    // 1. Push unsynced local workouts (including soft-deleted rows)
    const unsyncedWorkouts = await repo.getUnsyncedWorkouts(userId);
    if (unsyncedWorkouts.length > 0) {
      const payload = unsyncedWorkouts.map(toSupabaseWorkoutRow);
      const { error } = await supabase.from('workouts').upsert(payload, { onConflict: 'id' });
      if (error) throw new Error(error.message);
      if (!syncRaceGuard.isCurrent(generation)) {
        return { ...emptySummary, status: 'stale_aborted' };
      }
      await repo.markWorkoutsSynced(
        userId,
        unsyncedWorkouts.map((w) => w.id),
        unsyncedWorkouts.map((w) => ({
          id: w.id,
          deletedAt: w.deletedAt ?? null,
        }))
      );
      pushedWorkouts = unsyncedWorkouts.length;
    }

    // 2. Push unsynced geofences
    const unsyncedGeofences = await repo.getUnsyncedGeofences(userId);
    if (unsyncedGeofences.length > 0) {
      const payload = unsyncedGeofences.map(toSupabaseGeofenceRow);
      const { error } = await supabase.from('geofences').upsert(payload, { onConflict: 'id' });
      if (error) throw new Error(error.message);
      if (!syncRaceGuard.isCurrent(generation)) {
        return { ...emptySummary, status: 'stale_aborted' };
      }
      await repo.markGeofencesSynced(
        userId,
        unsyncedGeofences.map((g) => g.id)
      );
      pushedGeofences = unsyncedGeofences.length;
    }

    // 2b. Push pending local geofence deletions to cloud so deleted zones do not reappear
    const pendingGfDeletes = repo.getPendingGeofenceDeletes
      ? await repo.getPendingGeofenceDeletes(userId)
      : [];
    if (pendingGfDeletes.length > 0) {
      const { error: delGfErr } = await supabase
        .from('geofences')
        .delete()
        .eq('user_id', userId)
        .in('id', pendingGfDeletes);
      if (delGfErr) throw new Error(delGfErr.message);
      if (!syncRaceGuard.isCurrent(generation)) {
        return { ...emptySummary, status: 'stale_aborted' };
      }
      await repo.clearPendingGeofenceDeletes?.(userId, pendingGfDeletes);
    }

    // 3. Pull workouts from cloud (including soft-deleted rows so other offline devices hide them)
    const { data: remoteWorkoutRows, error: pullWorkoutErr } = await supabase
      .from('workouts')
      .select('*')
      .eq('user_id', userId)
      .order('start_time', { ascending: false })
      .limit(100);
    if (pullWorkoutErr) throw new Error(pullWorkoutErr.message);

    if (!syncRaceGuard.isCurrent(generation)) {
      return { ...emptySummary, status: 'stale_aborted' };
    }

    const remoteWorkouts = ((remoteWorkoutRows ?? []) as SupabaseWorkoutRow[]).map(
      fromSupabaseWorkoutRow
    );
    await repo.upsertCloudWorkouts(userId, remoteWorkouts);

    // 4. Pull geofences from cloud and prune stale synced=1 rows removed on other devices
    const { data: remoteGeofenceRows, error: pullGfErr } = await supabase
      .from('geofences')
      .select('*')
      .eq('user_id', userId);
    if (pullGfErr) throw new Error(pullGfErr.message);

    if (!syncRaceGuard.isCurrent(generation)) {
      return { ...emptySummary, status: 'stale_aborted' };
    }

    const remoteGeofences = ((remoteGeofenceRows ?? []) as SupabaseGeofenceRow[]).map(
      fromSupabaseGeofenceRow
    );
    await repo.upsertCloudGeofences(userId, remoteGeofences);
    await repo.pruneDeletedCloudGeofences?.(
      userId,
      remoteGeofences.map((g) => g.id)
    );

    addAppBreadcrumb(
      'sync',
      `Synced up(${pushedWorkouts}w/${pushedGeofences}gf) down(${remoteWorkouts.length}w/${remoteGeofences.length}gf)`
    );

    return {
      status: 'synced',
      pushedWorkouts,
      pulledWorkouts: remoteWorkouts.length,
      pushedGeofences,
      pulledGeofences: remoteGeofences.length,
    };
  } catch (error) {
    captureAppError(error, { area: 'cloud_sync' });
    return emptySummary;
  }
}

export type RealtimeTable = 'workouts' | 'geofences';

export interface RealtimeChangePayload {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: Record<string, unknown>;
  old: Record<string, unknown>;
}

export type RealtimeRepository = Pick<
  SyncRepository,
  'upsertCloudWorkouts' | 'upsertCloudGeofences'
> & {
  deleteGeofence: (
    userId: string,
    geofenceId: string,
    options?: { recordPending?: boolean }
  ) => Promise<void>;
};

/**
 * Applies one Supabase Realtime change to SQLite. Returns true when local data changed.
 * Local unsynced rows still win (upsertCloud* skips synced=0), same as the pull in syncUserData.
 */
export async function applyRealtimeChange(
  userId: string,
  table: RealtimeTable,
  payload: RealtimeChangePayload,
  repo: RealtimeRepository = localDb
): Promise<boolean> {
  if (!userId) return false;

  if (payload.eventType === 'DELETE') {
    // With RLS, DELETE payloads only carry the primary key; deleteGeofence is scoped by userId.
    // Workouts are soft-deleted (deleted_at arrives as an UPDATE), so hard deletes are ignored.
    const id = payload.old?.id;
    if (table !== 'geofences' || typeof id !== 'string') return false;
    await repo.deleteGeofence(userId, id, { recordPending: false });
    return true;
  }

  const row = payload.new;
  if (!row || row.user_id !== userId) return false;

  if (table === 'workouts') {
    await repo.upsertCloudWorkouts(userId, [
      fromSupabaseWorkoutRow(row as unknown as SupabaseWorkoutRow),
    ]);
  } else {
    await repo.upsertCloudGeofences(userId, [
      fromSupabaseGeofenceRow(row as unknown as SupabaseGeofenceRow),
    ]);
  }
  return true;
}

/**
 * Subscribes to Supabase Realtime for this user's workouts/geofences.
 * Returns an unsubscribe function (no-op when Supabase is not configured / offline demo).
 */
export function subscribeToUserRealtime(
  userId: string,
  deps?: {
    supabase?: ReturnType<typeof getSupabaseClient>;
    repo?: RealtimeRepository;
    onApplied?: (userId: string) => void;
  }
): () => void {
  const supabase = deps?.supabase ?? (isSupabaseConfigured() ? getSupabaseClient() : null);
  if (!userId || !supabase) return () => {};

  const onApplied = deps?.onApplied ?? invalidateUserFitnessQueries;
  const handle = (table: RealtimeTable) => (payload: RealtimeChangePayload) => {
    applyRealtimeChange(userId, table, payload, deps?.repo)
      .then((applied) => {
        if (applied) onApplied(userId);
      })
      .catch((error) => captureAppError(error, { area: 'realtime_sync' }));
  };

  const filter = `user_id=eq.${userId}`;
  const channel = supabase
    .channel(`fitness-sync-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'workouts', filter },
      handle('workouts')
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'geofences', filter },
      handle('geofences')
    )
    .subscribe();

  addAppBreadcrumb('sync', 'Realtime channel subscribed');
  return () => {
    void supabase.removeChannel(channel);
  };
}

/** Keeps a Realtime channel open while a cloud (non-offline) user is signed in. */
export function useRealtimeSync(userId: string | null | undefined): void {
  useEffect(() => {
    if (!userId) return undefined;
    return subscribeToUserRealtime(userId);
  }, [userId]);
}

export function useSyncMutation(userId: string) {
  return useMutation({
    mutationFn: () => syncUserData(userId),
    onSuccess: () => {
      if (userId) invalidateUserFitnessQueries(userId);
    },
  });
}

export function useUserGeofencesQuery(userId: string) {
  return useQuery({
    queryKey: ['geofences', userId],
    enabled: Boolean(userId),
    queryFn: () => localDb.getGeofencesForUser(userId),
  });
}

export function useSoftDeleteWorkoutMutation(userId: string) {
  return useMutation({
    mutationFn: (workoutId: string) => localDb.softDeleteWorkout(userId, workoutId),
    onSuccess: () => {
      if (userId) invalidateUserFitnessQueries(userId);
    },
  });
}

export function useRestoreWorkoutMutation(userId: string) {
  return useMutation({
    mutationFn: (workoutId: string) => localDb.restoreWorkout(userId, workoutId),
    onSuccess: () => {
      if (userId) invalidateUserFitnessQueries(userId);
    },
  });
}
