import { Alert, Linking } from 'react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';

export type ContextualPermissionKind =
  | 'location_foreground'
  | 'location_background'
  | 'notifications';

export interface PermissionCheckResult {
  granted: boolean;
  canAskAgain: boolean;
  status: string;
  openedSettings?: boolean;
}

export interface PermissionPromptDeps {
  locationApi?: Pick<
    typeof Location,
    | 'getForegroundPermissionsAsync'
    | 'requestForegroundPermissionsAsync'
    | 'getBackgroundPermissionsAsync'
    | 'requestBackgroundPermissionsAsync'
  >;
  notificationsApi?: Pick<
    typeof Notifications,
    'getPermissionsAsync' | 'requestPermissionsAsync'
  >;
  alertFn?: typeof Alert.alert;
  openSettingsFn?: () => Promise<void>;
  translate?: (key: string) => string;
}

const DEFAULT_COPY: Record<
  ContextualPermissionKind,
  { titleKey: string; bodyKey: string; settingsBodyKey: string }
> = {
  location_foreground: {
    titleKey: 'permissions.locationTitle',
    bodyKey: 'permissions.locationRationale',
    settingsBodyKey: 'permissions.locationSettingsBody',
  },
  location_background: {
    titleKey: 'permissions.backgroundTitle',
    bodyKey: 'permissions.backgroundRationale',
    settingsBodyKey: 'permissions.backgroundSettingsBody',
  },
  notifications: {
    titleKey: 'permissions.notificationTitle',
    bodyKey: 'permissions.notificationRationale',
    settingsBodyKey: 'permissions.notificationSettingsBody',
  },
};

export async function getContextualPermissionStatus(
  kind: ContextualPermissionKind,
  deps?: PermissionPromptDeps
): Promise<PermissionCheckResult> {
  const locationApi = deps?.locationApi ?? Location;
  const notificationsApi = deps?.notificationsApi ?? Notifications;

  let res: { status: string; canAskAgain?: boolean };
  if (kind === 'location_foreground') {
    res = await locationApi.getForegroundPermissionsAsync();
  } else if (kind === 'location_background') {
    res = await locationApi.getBackgroundPermissionsAsync();
  } else {
    res = await notificationsApi.getPermissionsAsync();
  }

  return {
    granted: res.status === 'granted',
    canAskAgain: res.canAskAgain ?? true,
    status: res.status,
  };
}

async function promptOpenSystemSettings(
  title: string,
  message: string,
  cancelLabel: string,
  settingsLabel: string,
  alertFn: typeof Alert.alert,
  openSettingsFn: () => Promise<void>
): Promise<boolean> {
  return new Promise((resolve) => {
    alertFn(title, message, [
      { text: cancelLabel, style: 'cancel', onPress: () => resolve(false) },
      {
        text: settingsLabel,
        onPress: () => {
          void openSettingsFn();
          resolve(true);
        },
      },
    ]);
  });
}

async function requestOsPermission(
  kind: ContextualPermissionKind,
  deps?: PermissionPromptDeps
): Promise<PermissionCheckResult> {
  const locationApi = deps?.locationApi ?? Location;
  const notificationsApi = deps?.notificationsApi ?? Notifications;

  let res: { status: string; canAskAgain?: boolean };
  if (kind === 'location_foreground') {
    res = await locationApi.requestForegroundPermissionsAsync();
  } else if (kind === 'location_background') {
    res = await locationApi.requestBackgroundPermissionsAsync();
  } else {
    res = await notificationsApi.requestPermissionsAsync();
  }

  return {
    granted: res.status === 'granted',
    canAskAgain: res.canAskAgain ?? true,
    status: res.status,
  };
}

/**
 * Contextual permission request per IE307 Slide 07:
 * Only asks when entering a feature that needs it, explains why first,
 * and offers Linking.openSettings() if the OS blocked further prompts.
 */
export async function requestPermissionWithContext(
  kind: ContextualPermissionKind,
  options?: { showRationale?: boolean; promptSettingsOnBlocked?: boolean },
  deps?: PermissionPromptDeps
): Promise<PermissionCheckResult> {
  const showRationale = options?.showRationale ?? true;
  const promptSettingsOnBlocked = options?.promptSettingsOnBlocked ?? true;
  const alertFn = deps?.alertFn ?? Alert.alert;
  const openSettingsFn = deps?.openSettingsFn ?? (() => Linking.openSettings());
  const tr = deps?.translate ?? ((k: string) => k);
  const copyKeys = DEFAULT_COPY[kind];

  const current = await getContextualPermissionStatus(kind, deps);
  if (current.granted) return current;

  if (!current.canAskAgain) {
    let openedSettings = false;
    if (promptSettingsOnBlocked) {
      openedSettings = await promptOpenSystemSettings(
        tr(copyKeys.titleKey),
        tr(copyKeys.settingsBodyKey),
        tr('common.cancel'),
        tr('permissions.openSettings'),
        alertFn,
        openSettingsFn
      );
    }
    return { ...current, openedSettings };
  }

  if (showRationale) {
    const userAgreed = await new Promise<boolean>((resolve) => {
      alertFn(tr(copyKeys.titleKey), tr(copyKeys.bodyKey), [
        { text: tr('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: tr('permissions.allowAction'), onPress: () => resolve(true) },
      ]);
    });
    if (!userAgreed) {
      return { granted: false, canAskAgain: true, status: 'denied_rationale' };
    }
  }

  const next = await requestOsPermission(kind, deps);
  if (!next.granted && !next.canAskAgain && promptSettingsOnBlocked) {
    const openedSettings = await promptOpenSystemSettings(
      tr(copyKeys.titleKey),
      tr(copyKeys.settingsBodyKey),
      tr('common.cancel'),
      tr('permissions.openSettings'),
      alertFn,
      openSettingsFn
    );
    return { ...next, openedSettings };
  }

  return next;
}

/** Ensures foreground GPS permission before navigating from Quick Start to Tracking. */
export async function ensureTrackingPermissionFromHome(
  translate: (key: string) => string,
  deps?: PermissionPromptDeps
): Promise<boolean> {
  const res = await requestPermissionWithContext(
    'location_foreground',
    { showRationale: true, promptSettingsOnBlocked: true },
    { ...deps, translate }
  );
  return res.granted;
}
