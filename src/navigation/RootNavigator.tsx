import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { RootStackParamList } from './types';
import AuthStack from './AuthStack';
import MainTabNavigator from './MainTabNavigator';
import WorkoutDetailScreen from '../screens/history/WorkoutDetailScreen';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { linkingConfig } from './linkingConfig';
import { useAuthStore } from '../store/useAuthStore';
import { useTranslation } from '../store/useSettingsStore';
import { useRealtimeSync } from '../services/api/cloudSyncService';
import { colors } from '../theme/tokens';

const RootStack = createNativeStackNavigator<RootStackParamList>();

function WorkoutDetailWrapper(props: React.ComponentProps<typeof WorkoutDetailScreen>) {
  return (
    <ErrorBoundary scope="workout-detail">
      <WorkoutDetailScreen {...props} />
    </ErrorBoundary>
  );
}

export default function RootNavigator() {
  const { t } = useTranslation();
  const status = useAuthStore((s) => s.status);
  const realtimeUid = useAuthStore((s) =>
    s.status === 'AUTHENTICATED' && s.user && !s.user.isOfflineMode ? s.user.uid : null
  );
  // Channel closes automatically on logout (uid -> null)
  useRealtimeSync(realtimeUid);

  if (status === 'UNKNOWN' || status === 'RESTORING_SESSION') {
    return (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const isAuthenticated = status === 'AUTHENTICATED';

  return (
    <NavigationContainer linking={isAuthenticated ? (linkingConfig as never) : undefined}>
      <RootStack.Navigator
        screenOptions={{ headerShown: false }}
      >
        {isAuthenticated ? (
          <>
            <RootStack.Screen name="Main" component={MainTabNavigator} />
            <RootStack.Screen
              name="WorkoutDetail"
              component={WorkoutDetailWrapper}
              options={{
                headerShown: true,
                title: t('detail.title'),
                headerStyle: { backgroundColor: colors.surface },
                headerTitleStyle: { color: colors.text, fontWeight: '700' },
                headerTintColor: colors.primary,
              }}
            />
          </>
        ) : (
          <RootStack.Screen name="Auth" component={AuthStack} />
        )}
      </RootStack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
  },
});
