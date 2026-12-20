import React from 'react';
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { fireEvent, render } from '@testing-library/react-native';
import WorkoutCard from '../../src/components/WorkoutCard';
import { useSettingsStore } from '../../src/store/useSettingsStore';
import type { WorkoutRecord } from '../../src/services/database/localDb';

const sampleWorkout: WorkoutRecord = {
  id: 'wrk_test_1',
  userId: 'user_1',
  activityType: 'RUN',
  startTime: 1730000000000,
  endTime: 1730001800000,
  durationSec: 1800,
  distanceMeters: 5250,
  calories: 365,
  avgPaceSecPerKm: 343,
  avgSpeedKmh: 10.5,
  routeSegmentsJson: '[]',
  gpsMode: 'HIGH_ACCURACY',
  photoLocalUri: null,
  synced: 1,
  deletedAt: null,
};

describe('WorkoutCard component test', () => {
  beforeEach(() => {
    useSettingsStore.setState({ language: 'en' });
  });

  test('renders metrics cleanly and fires onPress via accessible button role', async () => {
    const onPress = jest.fn();
    const { getByRole, getByText } = await render(
      <WorkoutCard workout={sampleWorkout} onPress={onPress} />
    );

    expect(getByText('5.25 km')).toBeTruthy();
    expect(getByText('365 kcal')).toBeTruthy();
    expect(getByText('Running')).toBeTruthy();

    const cardButton = getByRole('button');
    await fireEvent.press(cardButton);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledWith(sampleWorkout);
  });
});
