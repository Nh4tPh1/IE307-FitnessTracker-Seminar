import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { HomeStackParamList } from './types';
import HomeDashboardScreen from '../screens/home/HomeDashboardScreen';
import GoalSettingScreen from '../screens/home/GoalSettingScreen';
import { useTranslation } from '../store/useSettingsStore';
import { colors } from '../theme/tokens';

const Stack = createNativeStackNavigator<HomeStackParamList>();

export default function HomeStackNavigator() {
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
        name="HomeDashboard"
        component={HomeDashboardScreen}
        options={{ title: t('tabs.home') }}
      />
      <Stack.Screen
        name="GoalSetting"
        component={GoalSettingScreen}
        options={{ title: t('goals.title') }}
      />
    </Stack.Navigator>
  );
}
