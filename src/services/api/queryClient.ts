import { AppState, AppStateStatus, Platform } from 'react-native';
import { focusManager, QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

/** Connects TanStack Query focusManager to React Native AppState (Slide 05). */
export function attachQueryFocusManager(): () => void {
  const onAppStateChange = (status: AppStateStatus) => {
    if (Platform.OS !== 'web') {
      focusManager.setFocused(status === 'active');
    }
  };

  const sub = AppState.addEventListener('change', onAppStateChange);
  return () => sub.remove();
}
