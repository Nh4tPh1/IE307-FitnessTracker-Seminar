import { ACTIVITY_TYPES, ActivityType } from '../config/activityTypes';

export interface CalorieInput {
  activityType: ActivityType;
  weightKg: number;
  durationSec: number;
}

/**
 * Computes burned kilocalories using standard MET formula:
 * Calories = MET * weight(kg) * duration(hours)
 */
export function calculateCalories({ activityType, weightKg, durationSec }: CalorieInput): number {
  if (!Number.isFinite(weightKg) || weightKg <= 0 || !Number.isFinite(durationSec) || durationSec <= 0) {
    return 0;
  }
  const meta = ACTIVITY_TYPES[activityType] ?? ACTIVITY_TYPES.RUN;
  const hours = durationSec / 3600;
  const kcal = meta.met * weightKg * hours;
  return Math.round(kcal * 10) / 10;
}

/** Average pace in seconds per kilometer; returns null when distance < 10m. */
export function calculatePaceSecPerKm(distanceMeters: number, durationSec: number): number | null {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 10 || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }
  const km = distanceMeters / 1000;
  return Math.round(durationSec / km);
}

/** Average speed in km/h. */
export function calculateSpeedKmh(distanceMeters: number, durationSec: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0 || !Number.isFinite(durationSec) || durationSec <= 0) {
    return 0;
  }
  const kmh = (distanceMeters / 1000) / (durationSec / 3600);
  return Math.round(kmh * 10) / 10;
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatPace(secPerKm: number | null): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return "--'--\"/km";
  }
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}'${String(secs).padStart(2, '0')}"/km`;
}
