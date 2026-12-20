import * as SecureStore from 'expo-secure-store';
import { getSupabaseClient } from './supabaseClient';
import { isSupabaseConfigured } from '../../config/env';
import {
  clearSensitiveUserCache,
  getUserProfile,
  initLocalDb,
  seedDefaultGeofenceForUser,
  upsertUserProfile,
  UserProfileRecord,
} from '../database/localDb';

const SECURE_SESSION_KEY = 'fitnesstracker_session_v1';

export interface AuthSessionBundle {
    uid: string;
    email: string;
    displayName: string;
    weightKg: number;
    heightCm: number;
    weeklyGoalKm: number;
    isOfflineMode: boolean;
    avatarLocalUri?: string | null;
}

export interface RegisterPayload {
  email: string;
  password: string;
  displayName: string;
  weightKg: number;
  heightCm: number;
  weeklyGoalKm: number;
}

let inFlightRefresh: Promise<AuthSessionBundle | null> | null = null;

async function persistSecureSession(bundle: AuthSessionBundle): Promise<void> {
  await SecureStore.setItemAsync(SECURE_SESSION_KEY, JSON.stringify(bundle));
}

async function readSecureSession(): Promise<AuthSessionBundle | null> {
  try {
    const raw = await SecureStore.getItemAsync(SECURE_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthSessionBundle;
  } catch {
    return null;
  }
}

async function hydrateProfileAndGeofence(bundle: AuthSessionBundle): Promise<AuthSessionBundle> {
  await initLocalDb();
  const existing = await getUserProfile(bundle.uid);
  const merged: UserProfileRecord = {
    uid: bundle.uid,
    email: bundle.email,
    displayName: existing?.displayName ?? bundle.displayName,
    weightKg: existing?.weightKg ?? bundle.weightKg,
    heightCm: existing?.heightCm ?? bundle.heightCm,
    weeklyGoalKm: existing?.weeklyGoalKm ?? bundle.weeklyGoalKm,
    avatarLocalUri: existing?.avatarLocalUri ?? null,
    updatedAt: Date.now(),
  };
  await upsertUserProfile(merged);
  await seedDefaultGeofenceForUser(bundle.uid);

  const hydrated: AuthSessionBundle = {
    uid: merged.uid,
    email: merged.email,
    displayName: merged.displayName,
    weightKg: merged.weightKg,
    heightCm: merged.heightCm,
      weeklyGoalKm: merged.weeklyGoalKm,
      avatarLocalUri: merged.avatarLocalUri,
      isOfflineMode: bundle.isOfflineMode,
  };
  await persistSecureSession(hydrated);
  return hydrated;
}

/**
 * Restores the active session on startup using SecureStore first (Offline Auth Policy),
 * refreshing Supabase session in background when configured & online.
 */
export async function restoreSession(): Promise<AuthSessionBundle | null> {
  await initLocalDb();
  const cached = await readSecureSession();

  if (!isSupabaseConfigured()) {
    return cached ? hydrateProfileAndGeofence(cached) : null;
  }

  const supabase = getSupabaseClient();
  if (!supabase) return cached;

  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user) {
      const u = data.session.user;
      const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
      return hydrateProfileAndGeofence({
        uid: u.id,
        email: u.email ?? cached?.email ?? '',
        displayName: String(meta.display_name ?? cached?.displayName ?? 'Runner'),
        weightKg: Number(meta.weight_kg ?? cached?.weightKg ?? 65),
        heightCm: Number(meta.height_cm ?? cached?.heightCm ?? 170),
        weeklyGoalKm: Number(meta.weekly_goal_km ?? cached?.weeklyGoalKm ?? 20),
        isOfflineMode: false,
      });
    }
  } catch {
    // Offline Auth Policy (Slide 06): keep valid cached session if network is unreachable
    if (cached) return hydrateProfileAndGeofence(cached);
  }

  return cached;
}

/** Single-flight session refresh preventing concurrent refresh races (Slide 06). */
export async function refreshSessionSingleFlight(): Promise<AuthSessionBundle | null> {
  if (inFlightRefresh) return inFlightRefresh;
  inFlightRefresh = (async () => {
    try {
      const supabase = getSupabaseClient();
      if (!supabase) return await readSecureSession();
      const { data, error } = await supabase.auth.refreshSession();
      if (error || !data.session?.user) {
        return await readSecureSession();
      }
      return await restoreSession();
    } finally {
      inFlightRefresh = null;
    }
  })();
  return inFlightRefresh;
}

export async function signInWithEmail(email: string, password: string): Promise<AuthSessionBundle> {
  const normalizedEmail = email.trim().toLowerCase();

  if (isSupabaseConfigured()) {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Supabase client unavailable');
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });
    if (error || !data.user) {
      const msg = error?.message ?? 'Invalid login credentials';
      if (msg.toLowerCase().includes('email not confirmed')) {
        throw new Error(
          'Email chưa được xác nhận. Vui lòng mở link trong hộp thư hoặc xác nhận user trên Supabase Dashboard (Authentication → Users).'
        );
      }
      throw new Error(msg);
    }
    const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
    return hydrateProfileAndGeofence({
      uid: data.user.id,
      email: data.user.email ?? normalizedEmail,
      displayName: String(meta.display_name ?? normalizedEmail.split('@')[0]),
      weightKg: Number(meta.weight_kg ?? 65),
      heightCm: Number(meta.height_cm ?? 170),
      weeklyGoalKm: Number(meta.weekly_goal_km ?? 20),
      isOfflineMode: false,
    });
  }

  // Offline local fallback when Supabase env vars are not yet configured
  const uid = `local_${normalizedEmail.replace(/[^a-z0-9]/g, '_')}`;
  return hydrateProfileAndGeofence({
    uid,
    email: normalizedEmail,
    displayName: normalizedEmail.split('@')[0] || 'Runner',
    weightKg: 65,
    heightCm: 170,
    weeklyGoalKm: 20,
    isOfflineMode: true,
  });
}

export async function registerWithEmail(
  payload: RegisterPayload
): Promise<AuthSessionBundle> {
  const normalizedEmail = payload.email.trim().toLowerCase();

  if (isSupabaseConfigured()) {
    const supabase = getSupabaseClient();

    if (!supabase) {
      throw new Error('Supabase client unavailable');
    }

    // STEP 1: Create account in Supabase Auth
    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password: payload.password,
      options: {
        data: {
          display_name: payload.displayName.trim(),
          weight_kg: payload.weightKg,
          height_cm: payload.heightCm,
          weekly_goal_km: payload.weeklyGoalKm,
        },
      },
    });

    if (error || !data.user) {
      throw new Error(error?.message ?? 'Registration failed');
    }

    // Avoid treating an existing account as a new registration.
    if (data.user.identities?.length === 0) {
      throw new Error('Email này đã được đăng ký.');
    }

    // STEP 2: Handle email confirmation
    if (!data.session) {
      throw new Error(
        'Tài khoản đã được tạo thành công. ' +
        'Vui lòng kiểm tra email và xác nhận tài khoản trước khi đăng nhập. ' +
        'Hồ sơ profiles sẽ được tạo tự động bởi Database Trigger.'
      );
    }

    // STEP 3: Hydrate local SQLite and persist session.
    // The Supabase Database Trigger creates the cloud profile.
    return hydrateProfileAndGeofence({
      uid: data.user.id,
      email: data.user.email ?? normalizedEmail,
      displayName: payload.displayName.trim(),
      weightKg: payload.weightKg,
      heightCm: payload.heightCm,
      weeklyGoalKm: payload.weeklyGoalKm,
      isOfflineMode: false,
    });
  }

  // Offline local fallback
  const uid = `local_${normalizedEmail.replace(/[^a-z0-9]/g, '_')}`;

  await initLocalDb();

  await upsertUserProfile({
    uid,
    email: normalizedEmail,
    displayName: payload.displayName.trim(),
    weightKg: payload.weightKg,
    heightCm: payload.heightCm,
    weeklyGoalKm: payload.weeklyGoalKm,
    avatarLocalUri: null,
    updatedAt: Date.now(),
  });

  return hydrateProfileAndGeofence({
    uid,
    email: normalizedEmail,
    displayName: payload.displayName.trim(),
    weightKg: payload.weightKg,
    heightCm: payload.heightCm,
    weeklyGoalKm: payload.weeklyGoalKm,
    isOfflineMode: true,
  });
}



export async function updateProfileMetrics(
  currentUser: AuthSessionBundle,
  updates: {
    displayName: string;
    weightKg: number;
    heightCm: number;
    weeklyGoalKm: number;
  }
): Promise<AuthSessionBundle> {
  await initLocalDb();
  const existing = await getUserProfile(currentUser.uid);
  const now = Date.now();
  const cleanName = updates.displayName.trim() || currentUser.displayName;

  await upsertUserProfile({
    uid: currentUser.uid,
    email: currentUser.email,
    displayName: cleanName,
    weightKg: updates.weightKg,
    heightCm: updates.heightCm,
    weeklyGoalKm: updates.weeklyGoalKm,
    avatarLocalUri: existing?.avatarLocalUri ?? null,
    updatedAt: now,
  });

  if (!currentUser.isOfflineMode && isSupabaseConfigured()) {
    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase.from('profiles').upsert(
          {
            uid: currentUser.uid,
            email: currentUser.email,
            display_name: cleanName,
            weight_kg: updates.weightKg,
            height_cm: updates.heightCm,
            weekly_goal_km: updates.weeklyGoalKm,
            updated_at: now,
          },
          { onConflict: 'uid' }
        );
      } catch {
        // Keep local SQLite profile update offline-safe
      }
    }
  }

  const nextBundle: AuthSessionBundle = {
    ...currentUser,
    displayName: cleanName,
    weightKg: updates.weightKg,
    heightCm: updates.heightCm,
    weeklyGoalKm: updates.weeklyGoalKm,
  };
  await persistSecureSession(nextBundle);
  return nextBundle;
}

export async function updateProfileAvatar(
    currentUser: AuthSessionBundle,
    avatarLocalUri: string
): Promise<AuthSessionBundle> {
    await initLocalDb();

    const existing = await getUserProfile(currentUser.uid);
    const now = Date.now();

    await upsertUserProfile({
        uid: currentUser.uid,
        email: currentUser.email,
        displayName: existing?.displayName ?? currentUser.displayName,
        weightKg: existing?.weightKg ?? currentUser.weightKg,
        heightCm: existing?.heightCm ?? currentUser.heightCm,
        weeklyGoalKm: existing?.weeklyGoalKm ?? currentUser.weeklyGoalKm,
        avatarLocalUri,
        updatedAt: now,
    });

    const nextBundle: AuthSessionBundle = {
        ...currentUser,
        avatarLocalUri,
    };

    await persistSecureSession(nextBundle);

    return nextBundle;
}

export async function signInOfflineDemo(): Promise<AuthSessionBundle> {
  return hydrateProfileAndGeofence({
    uid: 'demo_uit_runner',
    email: 'demo.uit@fitnesstracker.local',
    displayName: 'UIT Runner (Demo)',
    weightKg: 65,
    heightCm: 172,
    weeklyGoalKm: 20,
    isOfflineMode: true,
  });
}

export async function signOutCleanly(userId?: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch {
      // Proceed with local cleanup even if network fails
    }
  }
  await SecureStore.deleteItemAsync(SECURE_SESSION_KEY);
  await clearSensitiveUserCache(userId);
}
