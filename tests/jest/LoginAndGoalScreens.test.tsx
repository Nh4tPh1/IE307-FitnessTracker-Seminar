import React from 'react';
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import LoginScreen from '../../src/screens/auth/LoginScreen';
import GoalSettingScreen from '../../src/screens/home/GoalSettingScreen';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useSettingsStore } from '../../src/store/useSettingsStore';

describe('LoginScreen & GoalSettingScreen component tests', () => {
  beforeEach(() => {
    useSettingsStore.setState({ language: 'en' });
  });

  test('LoginScreen shows Zod validation errors on invalid email and triggers Demo Login button', async () => {
    const mockSignInDemo = jest.fn(async () => undefined);
    useAuthStore.setState({
      signIn: jest.fn(async () => undefined),
      signInDemo: mockSignInDemo,
      status: 'UNAUTHENTICATED',
      errorMessage: null,
    });

    const mockNavigation = { navigate: jest.fn() } as unknown as Parameters<typeof LoginScreen>[0]['navigation'];
    const mockRoute = { key: 'Login', name: 'Login' } as Parameters<typeof LoginScreen>[0]['route'];

    const { getByPlaceholderText, getByRole, getByText } = await render(
      <LoginScreen navigation={mockNavigation} route={mockRoute} />
    );

    await fireEvent.changeText(getByPlaceholderText('e.g. 24521326@gm.uit.edu.vn'), 'invalid-email');
    await fireEvent.press(getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(getByText('Please enter a valid email address')).toBeTruthy();
    });

    await fireEvent.press(getByRole('button', { name: 'Quick Offline Demo Account' }));
    await waitFor(() => {
      expect(mockSignInDemo).toHaveBeenCalledTimes(1);
    });
  });

  test('GoalSettingScreen toggles accessible preset selection and saves updated weekly goal', async () => {
    const mockUpdateUserMetrics = jest.fn(async (_updates: {
      displayName: string;
      weightKg: number;
      heightCm: number;
      weeklyGoalKm: number;
    }) => ({
      uid: 'u1',
      email: 'runner@uit.edu.vn',
      displayName: 'Tri Thien',
      weightKg: 65,
      heightCm: 170,
      weeklyGoalKm: 50,
      isOfflineMode: true,
    }));

    useAuthStore.setState({
      user: {
        uid: 'u1',
        email: 'runner@uit.edu.vn',
        displayName: 'Tri Thien',
        weightKg: 65,
        heightCm: 170,
        weeklyGoalKm: 20,
        isOfflineMode: true,
      },
      updateUserMetrics: mockUpdateUserMetrics,
    });

    const mockNavigation = {
      goBack: jest.fn(),
      dispatch: jest.fn(),
    } as unknown as Parameters<typeof GoalSettingScreen>[0]['navigation'];
    const mockRoute = {
      key: 'GoalSetting',
      name: 'GoalSetting',
    } as Parameters<typeof GoalSettingScreen>[0]['route'];

    const { getByRole } = await render(
      <GoalSettingScreen navigation={mockNavigation} route={mockRoute} />
    );

    const preset20 = getByRole('button', { name: '20 km' });
    const preset50 = getByRole('button', { name: '50 km' });

    expect(preset20.props.accessibilityState).toEqual({ selected: true });
    expect(preset50.props.accessibilityState).toEqual({ selected: false });

    await fireEvent.press(preset50);
    await waitFor(() => {
      expect(getByRole('button', { name: '50 km' }).props.accessibilityState).toEqual({
        selected: true,
      });
    });

    await fireEvent.press(getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(mockUpdateUserMetrics).toHaveBeenCalledWith(
        expect.objectContaining({ weeklyGoalKm: 50 })
      );
    });
  });
});
