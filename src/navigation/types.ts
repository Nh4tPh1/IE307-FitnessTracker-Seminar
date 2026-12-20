import { NavigatorScreenParams } from '@react-navigation/native';

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
};

export type HomeStackParamList = {
  HomeDashboard: undefined;
  GoalSetting: undefined;
};

export type HistoryStackParamList = {
  HistoryList: undefined;
  Analytics: undefined;
};

export type MainTabParamList = {
  Home: NavigatorScreenParams<HomeStackParamList> | undefined;
  Tracking: { activityType?: 'WALK' | 'RUN' | 'BIKE' } | undefined;
  History: NavigatorScreenParams<HistoryStackParamList> | undefined;
  Profile: undefined;
  Geofences: undefined;
};

export type RootStackParamList = {
  Auth: undefined;
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  WorkoutDetail: { workoutId: string };
};
