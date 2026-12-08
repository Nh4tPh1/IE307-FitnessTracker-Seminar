import { colors } from '../theme/tokens';

export type ActivityType = 'WALK' | 'RUN' | 'BIKE';

export interface ActivityMeta {
  type: ActivityType;
  met: number;
  labelKey: string;
  icon: 'walk-outline' | 'fitness-outline' | 'bicycle-outline';
  accentColor: string;
}

/** Standard Compendium MET values used to compute workout calories. */
export const ACTIVITY_TYPES: Record<ActivityType, ActivityMeta> = {
  WALK: {
    type: 'WALK',
    met: 3.5,
    labelKey: 'tracking.activityWalk',
    icon: 'walk-outline',
    accentColor: colors.secondary,
  },
  RUN: {
    type: 'RUN',
    met: 9.8,
    labelKey: 'tracking.activityRun',
    icon: 'fitness-outline',
    accentColor: colors.primary,
  },
  BIKE: {
    type: 'BIKE',
    met: 7.5,
    labelKey: 'tracking.activityBike',
    icon: 'bicycle-outline',
    accentColor: colors.warning,
  },
};

export const ACTIVITY_LIST: ActivityMeta[] = [
  ACTIVITY_TYPES.WALK,
  ACTIVITY_TYPES.RUN,
  ACTIVITY_TYPES.BIKE,
];
