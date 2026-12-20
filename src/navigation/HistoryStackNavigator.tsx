import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { HistoryStackParamList } from './types';
import WorkoutHistoryScreen from '../screens/history/WorkoutHistoryScreen';
import AnalyticsScreen from '../screens/history/AnalyticsScreen';
import { useTranslation } from '../store/useSettingsStore';
import { colors } from '../theme/tokens';

const Stack = createNativeStackNavigator<HistoryStackParamList>();

export default function HistoryStackNavigator() {
  const { t } = useTranslation();

  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { color: colors.text, fontWeight: '700' },
        headerTintColor: colors.primary,
      }}
    >
      <Stack.Screen
        name="HistoryList"
        component={WorkoutHistoryScreen}
        options={{ title: t('tabs.history') }}
      />
      <Stack.Screen
        name="Analytics"
        component={AnalyticsScreen}
        options={{ title: t('analytics.title') }}
      />
    </Stack.Navigator>
  );
}
