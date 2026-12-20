import { ACTIVITY_LIST, ActivityType } from '../../config/activityTypes';
import { SupportedLanguage } from '../../locales/i18n';
import { WorkoutRecord } from '../database/schemaContract';

export type AnalyticsPeriod = '7d' | '4w';
export type AnalyticsMetric = 'distance' | 'calories' | 'duration';

export interface AnalyticsBucket {
  key: string;
  label: string;
  distanceKm: number;
  calories: number;
  durationMin: number;
  sessions: number;
}

export interface ActivityBreakdownItem {
  type: ActivityType;
  sessions: number;
  distanceKm: number;
  calories: number;
  percent: number;
}

export interface WorkoutSummaryTotals {
  totalDistanceKm: number;
  totalCalories: number;
  totalDurationSec: number;
  totalSessions: number;
}

const DAY_MS = 86_400_000;

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function startOfLocalWeekMonday(ts: number): number {
  const dayStart = startOfLocalDay(ts);
  const day = new Date(dayStart).getDay();
  const offset = day === 0 ? 6 : day - 1;
  return dayStart - offset * DAY_MS;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function summarizeWorkouts(workouts: WorkoutRecord[]): WorkoutSummaryTotals {
  let distanceMeters = 0;
  let calories = 0;
  let durationSec = 0;
  let sessions = 0;

  for (const w of workouts) {
    if (w.deletedAt != null) continue;
    distanceMeters += Number(w.distanceMeters) || 0;
    calories += Number(w.calories) || 0;
    durationSec += Number(w.durationSec) || 0;
    sessions += 1;
  }

  return {
    totalDistanceKm: round2(distanceMeters / 1000),
    totalCalories: Math.round(calories),
    totalDurationSec: Math.round(durationSec),
    totalSessions: sessions,
  };
}

/** Builds 7 consecutive daily buckets ending today. */
export function buildDailySeries(
  workouts: WorkoutRecord[],
  nowMs = Date.now(),
  language: SupportedLanguage = 'vi'
): AnalyticsBucket[] {
  const todayStart = startOfLocalDay(nowMs);
  const buckets: AnalyticsBucket[] = [];

  for (let i = 6; i >= 0; i -= 1) {
    const dayTs = todayStart - i * DAY_MS;
    const d = new Date(dayTs);
    const label =
      i === 0
        ? language === 'vi'
          ? 'Nay'
          : 'Today'
        : `${d.getDate()}/${d.getMonth() + 1}`;
    buckets.push({
      key: `day_${dayTs}`,
      label,
      distanceKm: 0,
      calories: 0,
      durationMin: 0,
      sessions: 0,
    });
  }

  const indexByDay = new Map<number, number>();
  for (let i = 0; i < 7; i += 1) {
    indexByDay.set(todayStart - (6 - i) * DAY_MS, i);
  }

  for (const w of workouts) {
    if (w.deletedAt != null) continue;
    const idx = indexByDay.get(startOfLocalDay(w.startTime));
    if (idx === undefined) continue;
    const target = buckets[idx];
    target.distanceKm = round2(target.distanceKm + (Number(w.distanceMeters) || 0) / 1000);
    target.calories = Math.round(target.calories + (Number(w.calories) || 0));
    target.durationMin = round1(target.durationMin + (Number(w.durationSec) || 0) / 60);
    target.sessions += 1;
  }

  return buckets;
}

/** Builds 4 consecutive Monday-based weekly buckets ending this week. */
export function buildWeeklySeries(
  workouts: WorkoutRecord[],
  nowMs = Date.now(),
  language: SupportedLanguage = 'vi'
): AnalyticsBucket[] {
  const thisWeekStart = startOfLocalWeekMonday(nowMs);
  const weekMs = 7 * DAY_MS;
  const buckets: AnalyticsBucket[] = [];

  for (let i = 3; i >= 0; i -= 1) {
    const wkStart = thisWeekStart - i * weekMs;
    const d = new Date(wkStart);
    const label =
      i === 0
        ? language === 'vi'
          ? 'Tuần này'
          : 'This wk'
        : `${d.getDate()}/${d.getMonth() + 1}`;
    buckets.push({
      key: `wk_${wkStart}`,
      label,
      distanceKm: 0,
      calories: 0,
      durationMin: 0,
      sessions: 0,
    });
  }

  const indexByWeek = new Map<number, number>();
  for (let i = 0; i < 4; i += 1) {
    indexByWeek.set(thisWeekStart - (3 - i) * weekMs, i);
  }

  for (const w of workouts) {
    if (w.deletedAt != null) continue;
    const idx = indexByWeek.get(startOfLocalWeekMonday(w.startTime));
    if (idx === undefined) continue;
    const target = buckets[idx];
    target.distanceKm = round2(target.distanceKm + (Number(w.distanceMeters) || 0) / 1000);
    target.calories = Math.round(target.calories + (Number(w.calories) || 0));
    target.durationMin = round1(target.durationMin + (Number(w.durationSec) || 0) / 60);
    target.sessions += 1;
  }

  return buckets;
}

export function computeActivityBreakdown(workouts: WorkoutRecord[]): ActivityBreakdownItem[] {
  const active = workouts.filter((w) => w.deletedAt == null);
  const totalSessions = active.length;

  const accum = new Map<ActivityType, { sessions: number; distanceMeters: number; calories: number }>();
  for (const meta of ACTIVITY_LIST) {
    accum.set(meta.type, { sessions: 0, distanceMeters: 0, calories: 0 });
  }

  for (const w of active) {
    const prev = accum.get(w.activityType) ?? { sessions: 0, distanceMeters: 0, calories: 0 };
    prev.sessions += 1;
    prev.distanceMeters += Number(w.distanceMeters) || 0;
    prev.calories += Number(w.calories) || 0;
    accum.set(w.activityType, prev);
  }

  return ACTIVITY_LIST.map((meta) => {
    const entry = accum.get(meta.type)!;
    return {
      type: meta.type,
      sessions: entry.sessions,
      distanceKm: round2(entry.distanceMeters / 1000),
      calories: Math.round(entry.calories),
      percent: totalSessions > 0 ? Math.round((entry.sessions / totalSessions) * 100) : 0,
    };
  });
}

export function getBucketMetricValue(bucket: AnalyticsBucket, metric: AnalyticsMetric): number {
  if (metric === 'calories') return bucket.calories;
  if (metric === 'duration') return bucket.durationMin;
  return bucket.distanceKm;
}
