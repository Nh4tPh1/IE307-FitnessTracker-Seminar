import * as Linking from 'expo-linking';
import { LinkingOptions } from '@react-navigation/native';
import { MainTabParamList } from './types';

export const linkingConfig: LinkingOptions<MainTabParamList> = {
  prefixes: [Linking.createURL('/'), 'fitnesstracker://'],
  config: {
    screens: {
      Home: 'home',
      Tracking: 'tracking',
      History: 'history',
      Profile: 'profile',
    },
  },
};
