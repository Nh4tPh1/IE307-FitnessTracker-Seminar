import React from 'react';
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AnalyticsScreen from '../../src/screens/history/AnalyticsScreen';
import type { WorkoutRecord } from '../../src/services/database/localDb';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useSettingsStore } from '../../src/store/useSettingsStore';

function createQueryWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function makeWorkout(id: string, distanceMeters: number, calories: number): WorkoutRecord {
  const now = Date.now();
  return {
    id,
    userId: 'u_analytics',
    activityType: 'RUN',
    startTime: now - 1800000,
    endTime: now,
    durationSec: 1800,
    distanceMeters,
    calories,
    avgPaceSecPerKm: 360,
    avgSpeedKmh: 10,
    routeSegmentsJson: '[]',
    gpsMode: 'HIGH_ACCURACY',
    photoLocalUri: null,
    synced: 1,
    deletedAt: null,
  };
}

describe('AnalyticsScreen integration test (Loading, Error/Retry, Empty, Trends)', () => {
  beforeEach(() => {
    useSettingsStore.setState({ language: 'en' });
    useAuthStore.setState({
      user: {
        uid: 'u_analytics',
        email: 'runner@uit.edu.vn',
        displayName: 'Runner',
        weightKg: 65,
        heightCm: 170,
        weeklyGoalKm: 20,
        isOfflineMode: true,
      },
    });
  });

  test('renders skeleton while loading and recovers cleanly on Error -> Retry -> Populated toggle', async () => {
    let attempt = 0;
    const fetchWorkouts = jest.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error('Temporary SQLite read failure');
      }
      return [makeWorkout('w1', 5000, 320)];
    });

    const Wrapper = createQueryWrapper();
    const { getByTestId, getByRole, getByText } = await render(
      <Wrapper>
        <AnalyticsScreen fetchWorkouts={fetchWorkouts} />
      </Wrapper>
    );

    expect(getByTestId('analytics-skeleton')).toBeTruthy();

    await waitFor(() => {
      expect(getByText('Unable to load analytics data. Please try again.')).toBeTruthy();
    });

    await fireEvent.press(getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(getByText('5.00 km')).toBeTruthy();
      expect(getByText('320 kcal')).toBeTruthy();
    });

    const btn4w = getByRole('button', { name: '4W' });
    await fireEvent.press(btn4w);
    expect(getByText('Last 4 Weeks Trend')).toBeTruthy();
  });

  test('renders Empty state when user has 0 completed workouts', async () => {
    const fetchWorkouts = jest.fn(async () => [] as WorkoutRecord[]);
    const Wrapper = createQueryWrapper();

    const { getByText } = await render(
      <Wrapper>
        <AnalyticsScreen fetchWorkouts={fetchWorkouts} />
      </Wrapper>
    );

    await waitFor(() => {
      expect(getByText('No analytics data yet')).toBeTruthy();
    });
  });
});
