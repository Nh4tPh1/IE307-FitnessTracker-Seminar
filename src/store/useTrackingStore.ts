import { create } from 'zustand';
import { ActivityType } from '../config/activityTypes';

export type TrackingSessionState = 'IDLE' | 'RECORDING' | 'PAUSED';
export type MotionContextState = 'STATIONARY' | 'MOVING';

interface TrackingStoreState {
  activityType: ActivityType;
  sessionState: TrackingSessionState;
  autoContextBattery: boolean;
  motionContext: MotionContextState;
  sessionSteps: number;
  lastSavedWorkoutId: string | null;
  setActivityType: (type: ActivityType) => void;
  setSessionState: (state: TrackingSessionState) => void;
  setAutoContextBattery: (enabled: boolean) => void;
  setMotionContext: (context: MotionContextState) => void;
  setSessionSteps: (steps: number) => void;
  setLastSavedWorkoutId: (workoutId: string | null) => void;
  resetSessionTelemetry: () => void;
}

export const useTrackingStore = create<TrackingStoreState>((set) => ({
  activityType: 'RUN',
  sessionState: 'IDLE',
  autoContextBattery: true,
  motionContext: 'MOVING',
  sessionSteps: 0,
  lastSavedWorkoutId: null,
  setActivityType: (activityType) => set({ activityType }),
  setSessionState: (sessionState) => set({ sessionState }),
  setAutoContextBattery: (autoContextBattery) => set({ autoContextBattery }),
  setMotionContext: (motionContext) => set({ motionContext }),
  setSessionSteps: (sessionSteps) => set({ sessionSteps: Math.max(0, Math.round(sessionSteps)) }),
  setLastSavedWorkoutId: (lastSavedWorkoutId) => set({ lastSavedWorkoutId }),
  resetSessionTelemetry: () =>
    set({
      sessionState: 'IDLE',
      motionContext: 'MOVING',
      sessionSteps: 0,
    }),
}));
