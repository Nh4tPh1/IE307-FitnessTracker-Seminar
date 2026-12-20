import { describe, expect, test } from '@jest/globals';
import {
  buildDailySeries,
  buildWeeklySeries,
  computeActivityBreakdown,
  getBucketMetricValue,
  summarizeWorkouts,
} from '../../src/services/analytics/analyticsHelper';
import type { WorkoutRecord } from '../../src/services/database/localDb';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeWorkout(overrides: Partial<WorkoutRecord>): WorkoutRecord {
  const now = new Date('2026-12-20T10:00:00.000Z').getTime();
  return {
    id: 'w1',
    userId: 'u1',
    activityType: 'RUN',
    startTime: now - 1800 * 1000,
    endTime: now,
    durationSec: 1800,
    distanceMeters: 5000,
    calories: 320,
    avgPaceSecPerKm: 360,
    avgSpeedKmh: 10,
    routeSegmentsJson: '[]',
    gpsMode: 'HIGH_ACCURACY',
    photoLocalUri: null,
    synced: 1,
    deletedAt: null,
    ...overrides,
  };
}

describe('analyticsHelper unit suite', () => {
  const anchorMs = new Date('2026-12-20T12:00:00.000Z').getTime();

  test('summarizeWorkouts aggregates distance, duration, calories and excludes soft-deleted', () => {
    const items = [
      makeWorkout({
        id: 'w1',
        distanceMeters: 5000,
        durationSec: 1800,
        calories: 350,
        startTime: anchorMs - 1800_000,
        endTime: anchorMs,
      }),
      makeWorkout({
        id: 'w2',
        distanceMeters: 2500,
        durationSec: 1200,
        calories: 180,
        activityType: 'WALK',
        startTime: anchorMs - DAY_MS - 1200_000,
        endTime: anchorMs - DAY_MS,
      }),
      makeWorkout({
        id: 'w3',
        distanceMeters: 9000,
        durationSec: 2000,
        calories: 600,
        deletedAt: anchorMs,
      }),
    ];

    const totals = summarizeWorkouts(items);
    expect(totals.totalSessions).toBe(2);
    expect(totals.totalDistanceKm).toBeCloseTo(7.5, 2);
    expect(totals.totalDurationSec).toBe(3000);
    expect(totals.totalCalories).toBe(530);
  });

  test('buildDailySeries generates 7 chronological buckets and places workouts accurately', () => {
    const items = [
      makeWorkout({
        id: 'w1',
        distanceMeters: 4000,
        durationSec: 1200,
        calories: 250,
        startTime: anchorMs - 1200_000,
        endTime: anchorMs,
      }),
      makeWorkout({
        id: 'w2',
        distanceMeters: 2000,
        durationSec: 900,
        calories: 120,
        startTime: anchorMs - 2 * DAY_MS - 900_000,
        endTime: anchorMs - 2 * DAY_MS,
      }),
      makeWorkout({
        id: 'w3',
        distanceMeters: 10000,
        startTime: anchorMs - 20 * DAY_MS - 1800_000,
        endTime: anchorMs - 20 * DAY_MS,
      }),
    ];

    const buckets = buildDailySeries(items, anchorMs, 'en');
    expect(buckets).toHaveLength(7);
    expect(getBucketMetricValue(buckets[6], 'distance')).toBeCloseTo(4, 2);
    expect(getBucketMetricValue(buckets[4], 'calories')).toBe(120);
    expect(getBucketMetricValue(buckets[4], 'duration')).toBe(15);
  });

  test('buildWeeklySeries generates 4 buckets and computes activity breakdown percentages', () => {
    const items = [
      makeWorkout({
        id: 'w1',
        activityType: 'RUN',
        distanceMeters: 6000,
        startTime: anchorMs - 1800_000,
        endTime: anchorMs,
      }),
      makeWorkout({
        id: 'w2',
        activityType: 'RUN',
        distanceMeters: 3000,
        startTime: anchorMs - DAY_MS,
        endTime: anchorMs - DAY_MS + 900_000,
      }),
      makeWorkout({
        id: 'w3',
        activityType: 'BIKE',
        distanceMeters: 4000,
        startTime: anchorMs - 7 * DAY_MS - 1800_000,
        endTime: anchorMs - 7 * DAY_MS,
      }),
    ];

    const weeks = buildWeeklySeries(items, anchorMs, 'vi');
    expect(weeks).toHaveLength(4);
    expect(weeks[3].distanceKm).toBeCloseTo(9, 2);
    expect(weeks[2].distanceKm).toBeCloseTo(4, 2);

    const breakdown = computeActivityBreakdown(items);
    const runItem = breakdown.find((b) => b.type === 'RUN');
    const bikeItem = breakdown.find((b) => b.type === 'BIKE');
    expect(runItem?.sessions).toBe(2);
    expect(runItem?.percent).toBe(67);
    expect(bikeItem?.sessions).toBe(1);
    expect(bikeItem?.percent).toBe(33);
  });
});
