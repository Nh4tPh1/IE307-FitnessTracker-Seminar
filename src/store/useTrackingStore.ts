import { create } from 'zustand';
import { ActivityType } from '../config/activityTypes';

export type TrackingSessionState = 'IDLE' | 'RECORDING' | 'PAUSED';

interface TrackingStoreState {
  activityType: ActivityType;
  sessionState: TrackingSessionState;
  setActivityType: (type: ActivityType) => void;
  setSessionState: (state: TrackingSessionState) => void;
}

export const useTrackingStore = create<TrackingStoreState>((set) => ({
  activityType: 'RUN',
  sessionState: 'IDLE',
  setActivityType: (activityType) => set({ activityType }),
  setSessionState: (sessionState) => set({ sessionState }),
}));
