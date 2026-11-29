/**
 * Public client-side environment configuration (`EXPO_PUBLIC_*`).
 * Never store private tokens (e.g., SENTRY_AUTH_TOKEN, Supabase service_role) here.
 */
export const env = {
  supabaseUrl: (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim(),
  supabaseAnonKey: (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim(),
  sentryDsn: (process.env.EXPO_PUBLIC_SENTRY_DSN ?? '').trim(),
  mapStyleUrl:
    (process.env.EXPO_PUBLIC_MAP_STYLE_URL ?? '').trim() ||
    'https://tiles.openfreemap.org/styles/liberty',
} as const;

export const isSupabaseConfigured = (): boolean =>
  Boolean(env.supabaseUrl && env.supabaseAnonKey);

export const isSentryConfigured = (): boolean =>
  Boolean(env.sentryDsn);
