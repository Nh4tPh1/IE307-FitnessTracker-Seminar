import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { RootStackParamList } from './types';
import AuthStack from './AuthStack';
import MainTabNavigator from './MainTabNavigator';
import { linkingConfig } from './linkingConfig';
import { useAuthStore } from '../store/useAuthStore';
import { useRealtimeSync } from '../services/api/cloudSyncService';
import { colors } from '../theme/tokens';

const RootStack = createNativeStackNavigator<RootStackParamList>();

export default function RootNavigator() {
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
          <RootStack.Screen name="Main" component={MainTabNavigator} />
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
