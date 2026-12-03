import { env, isSentryConfigured } from '../../config/env';

type SentryModule = typeof import('@sentry/react-native');

let sentryInitialized = false;
let cachedSentry: SentryModule | null = null;

export interface ControlledErrorResult {
  eventId: string | null;
  sentToRemote: boolean;
  message: string;
}

/**
 * Redacts PII (emails), Bearer tokens, JWTs, and secret query/key pairs from logs and telemetry.
 * Matches safe-logging requirements in IE307 Slides 06 & 09.
 */
export function scrubText(input: string): string {
  if (typeof input !== 'string' || !input) return '';
  return input
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[jwt]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/(password|passwd|secret|apikey|api_key|token)\s*[:=]\s*[^\s&,}]+/gi, '$1=[redacted]');
}

function getSentry(): SentryModule | null {
  if (cachedSentry) return cachedSentry;
  try {
    // Dynamic require prevents breaking pure-Node unit tests without RN native bridge
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedSentry = require('@sentry/react-native') as SentryModule;
    return cachedSentry;
  } catch {
    return null;
  }
}

export function initMonitoring(): boolean {
  if (sentryInitialized || !isSentryConfigured()) {
    return false;
  }

  const Sentry = getSentry();
  if (!Sentry) return false;

  Sentry.init({
    dsn: env.sentryDsn,
    environment: __DEV__ ? 'development' : 'production',
    sendDefaultPii: false,
    beforeSend(event) {
      if (event.message) {
        event.message = scrubText(event.message);
      }
      event.exception?.values?.forEach((ex) => {
        if (ex.value) {
          ex.value = scrubText(ex.value);
        }
      });
      return event;
    },
  });

  sentryInitialized = true;
  return true;
}

export function isMonitoringActive(): boolean {
  return sentryInitialized;
}

export function captureAppError(error: unknown, tags?: Record<string, string>): string | null {
  const err = error instanceof Error ? error : new Error(scrubText(String(error)));
  const Sentry = getSentry();
  if (Sentry && sentryInitialized) {
    return Sentry.captureException(err, tags ? { tags } : undefined);
  }
  if (__DEV__) {
    console.warn('[Monitoring][Local]', scrubText(err.message), tags ?? {});
  }
  return null;
}

export function addAppBreadcrumb(category: string, message: string): void {
  const safeMsg = scrubText(message);
  const Sentry = getSentry();
  if (Sentry && sentryInitialized) {
    Sentry.addBreadcrumb({ category, message: safeMsg, level: 'info' });
  }
}

/**
 * Triggers a controlled test exception and returns the Sentry SDK Event ID (Slide 09 Section 9.5).
 */
export function reportControlledTestError(): ControlledErrorResult {
  const message = 'Controlled FitnessTracker Sentry verification error';
  const err = new Error(message);
  addAppBreadcrumb('diagnostics', 'Controlled Sentry test button pressed');

  const Sentry = getSentry();
  if (Sentry && sentryInitialized) {
    const eventId = Sentry.captureException(err, {
      tags: { area: 'diagnostics', lesson: '9.5', kind: 'controlled' },
    });
    return {
      eventId: eventId ?? null,
      sentToRemote: Boolean(eventId),
      message,
    };
  }

  return {
    eventId: null,
    sentToRemote: false,
    message,
  };
}

/** Flushes queued Sentry events to remote server when testing on device (Slide 09). */
export async function flushMonitoringEvents(): Promise<boolean> {
  const Sentry = getSentry();
  if (!Sentry || !sentryInitialized || typeof Sentry.flush !== 'function') {
    return false;
  }
  try {
    return await Sentry.flush();
  } catch {
    return false;
  }
}
