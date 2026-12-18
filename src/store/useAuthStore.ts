
import { create } from 'zustand';
import {
    AuthSessionBundle,
    registerWithEmail,
    RegisterPayload,
    restoreSession,
    signInOfflineDemo,
    signInWithEmail,
    signOutCleanly,
    updateProfileMetrics,
    updateProfileAvatar,
} from '../services/api/authService';
import { addAppBreadcrumb, captureAppError } from '../services/monitoring/sentry';

export type AuthStatus =
    | 'UNKNOWN'
    | 'RESTORING_SESSION'
    | 'UNAUTHENTICATED'
    | 'AUTHENTICATING'
    | 'AUTHENTICATED';

interface AuthState {
    status: AuthStatus;
    user: AuthSessionBundle | null;
    errorMessage: string | null;
    sessionGeneration: number;
    bootstrapSession: () => Promise<void>;
    signIn: (email: string, password: string) => Promise<void>;
    register: (payload: RegisterPayload) => Promise<void>;
    signInDemo: () => Promise<void>;
    signOut: (onCacheCleared?: () => void) => Promise<void>;
    updateUserMetrics: (updates: {
        displayName: string;
        weightKg: number;
        heightCm: number;
        weeklyGoalKm: number;
    }) => Promise<AuthSessionBundle | null>;
    updateUserAvatar: (avatarLocalUri: string) => Promise<AuthSessionBundle | null>;
    clearError: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
    status: 'UNKNOWN',
    user: null,
    errorMessage: null,
    sessionGeneration: 0,

    bootstrapSession: async () => {
        const gen = get().sessionGeneration + 1;
        set({ status: 'RESTORING_SESSION', errorMessage: null, sessionGeneration: gen });

        try {
            const session = await restoreSession();
            if (get().sessionGeneration !== gen) return;

            if (session) {
                addAppBreadcrumb('auth', `Restored session for ${session.uid}`);
                set({ status: 'AUTHENTICATED', user: session, errorMessage: null });
            } else {
                set({ status: 'UNAUTHENTICATED', user: null });
            }
        } catch (error) {
            if (get().sessionGeneration !== gen) return;
            captureAppError(error, { area: 'auth_bootstrap' });
            set({ status: 'UNAUTHENTICATED', user: null });
        }
    },

    signIn: async (email, password) => {
        const gen = get().sessionGeneration + 1;
        set({ status: 'AUTHENTICATING', errorMessage: null, sessionGeneration: gen });

        try {
            const session = await signInWithEmail(email, password);
            if (get().sessionGeneration !== gen) return;

            addAppBreadcrumb('auth', `Signed in user ${session.uid}`);
            set({ status: 'AUTHENTICATED', user: session, errorMessage: null });
        } catch (error) {
            if (get().sessionGeneration !== gen) return;

            const msg = error instanceof Error ? error.message : 'Sign in failed';
            set({ status: 'UNAUTHENTICATED', user: null, errorMessage: msg });
            throw error;
        }
    },

    register: async (payload) => {
        const gen = get().sessionGeneration + 1;
        set({ status: 'AUTHENTICATING', errorMessage: null, sessionGeneration: gen });

        try {
            const session = await registerWithEmail(payload);
            if (get().sessionGeneration !== gen) return;

            addAppBreadcrumb('auth', `Registered user ${session.uid}`);
            set({ status: 'AUTHENTICATED', user: session, errorMessage: null });
        } catch (error) {
            if (get().sessionGeneration !== gen) return;

            const msg = error instanceof Error ? error.message : 'Registration failed';
            set({ status: 'UNAUTHENTICATED', user: null, errorMessage: msg });
            throw error;
        }
    },

    signInDemo: async () => {
        const gen = get().sessionGeneration + 1;
        set({ status: 'AUTHENTICATING', errorMessage: null, sessionGeneration: gen });

        try {
            const session = await signInOfflineDemo();
            if (get().sessionGeneration !== gen) return;

            set({ status: 'AUTHENTICATED', user: session, errorMessage: null });
        } catch (error) {
            if (get().sessionGeneration !== gen) return;

            captureAppError(error, { area: 'auth_demo' });
            set({ status: 'UNAUTHENTICATED', user: null });
        }
    },

    signOut: async (onCacheCleared) => {
        const currentUser = get().user;
        const gen = get().sessionGeneration + 1;

        set({
            status: 'UNAUTHENTICATED',
            user: null,
            errorMessage: null,
            sessionGeneration: gen,
        });

        await signOutCleanly(currentUser?.uid);
        onCacheCleared?.();
    },

    updateUserMetrics: async (updates) => {
        const currentUser = get().user;
        if (!currentUser) return null;

        const updated = await updateProfileMetrics(currentUser, updates);
        set({ user: updated });

        addAppBreadcrumb('profile', 'Updated body metrics and weekly goal');
        return updated;
    },

    updateUserAvatar: async (avatarLocalUri) => {
        const currentUser = get().user;
        if (!currentUser) return null;

        const updated = await updateProfileAvatar(currentUser, avatarLocalUri);
        set({ user: updated });

        addAppBreadcrumb('profile', 'Updated profile avatar');
        return updated;
    },

    clearError: () => set({ errorMessage: null }),
}));
