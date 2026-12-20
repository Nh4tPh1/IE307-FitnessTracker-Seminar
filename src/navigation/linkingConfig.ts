import * as Linking from 'expo-linking';
import { LinkingOptions } from '@react-navigation/native';
import { RootStackParamList } from './types';

export const linkingConfig: LinkingOptions<RootStackParamList> = {
  prefixes: [Linking.createURL('/'), 'fitnesstracker://'],
  config: {
    screens: {
      Main: {
        screens: {
          Home: 'home',
          Tracking: 'tracking',
          History: 'history',
          Geofences: 'geofences',
          Profile: 'profile',
        },
      },
      WorkoutDetail: 'workout/:workoutId',
    },
  },
};
