import React from 'react';
import { useWindowDimensions } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { MainTabParamList } from './types';
import HomeStackNavigator from './HomeStackNavigator';
import HistoryStackNavigator from './HistoryStackNavigator';
import ProfileScreen from '../screens/profile/ProfileScreen';
import MapScreen from '../modules/gps/MapScreen';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { useTranslation } from '../store/useSettingsStore';
import { colors } from '../theme/tokens';
import GeofenceManagerScreen from '../screens/tracking/GeofenceManagerScreen';
const Tab = createBottomTabNavigator<MainTabParamList>();

function TrackingScreenWrapper() {
  return (
    <ErrorBoundary scope="tracking">
      <MapScreen />
    </ErrorBoundary>
  );
}

export default function MainTabNavigator() {
  const { width } = useWindowDimensions();
  const { t } = useTranslation();

  // Responsive tab bar layout per Slide 04
  const isWide = width >= 768;

  return (
    <Tab.Navigator
      backBehavior="history"
      screenOptions={({ route }) => ({
        tabBarPosition: isWide ? 'left' : 'bottom',
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { color: colors.text, fontWeight: '700' },
        tabBarIcon: ({ focused, color, size }) => {
          const iconMap: Record<keyof MainTabParamList, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
            Home: ['home', 'home-outline'],
            Tracking: ['navigate', 'navigate-outline'],
            History: ['list', 'list-outline'],
            Geofences: ['map', 'map-outline'],
            Profile: ['person', 'person-outline'],
          };
          const [activeIcon, inactiveIcon] = iconMap[route.name];
          return <Ionicons name={focused ? activeIcon : inactiveIcon} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen
        name="Home"
        component={HomeStackNavigator}
        options={{ title: t('tabs.home'), headerShown: false }}
      />
      <Tab.Screen
        name="Tracking"
        component={TrackingScreenWrapper}
        options={{ title: t('tabs.tracking'), headerShown: false }}
      />
      <Tab.Screen
        name="History"
        component={HistoryStackNavigator}
        options={{ title: t('tabs.history'), headerShown: false }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ title: t('tabs.profile') }}
      />
      <Tab.Screen
        name="Geofences"
        component={GeofenceManagerScreen}
        options={{
          title: t('tabs.geofences'),
          headerShown: false,
        }}
      />      
    </Tab.Navigator>
  );
}
