import { create } from 'zustand';
import { SupportedLanguage, translate } from '../locales/i18n';
import {
  getStoredGpsMode,
  getStoredLanguage,
  setStoredGpsMode,
  setStoredLanguage,
} from '../services/database/localDb';

interface SettingsState {
  language: SupportedLanguage;
  defaultGpsMode: string;
  hydrated: boolean;
  hydrateSettings: () => Promise<void>;
  setLanguage: (lang: SupportedLanguage) => Promise<void>;
  setDefaultGpsMode: (mode: string) => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  language: 'vi',
  defaultGpsMode: 'HIGH_ACCURACY',
  hydrated: false,

  hydrateSettings: async () => {
    try {
      const [lang, gpsMode] = await Promise.all([getStoredLanguage(), getStoredGpsMode()]);
      set({
        language: lang ?? 'vi',
        defaultGpsMode: gpsMode ?? 'HIGH_ACCURACY',
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  setLanguage: async (language) => {
    set({ language });
    await setStoredLanguage(language);
  },

  setDefaultGpsMode: async (defaultGpsMode) => {
    set({ defaultGpsMode });
    await setStoredGpsMode(defaultGpsMode);
  },
}));

/** Convenience hook for components consuming localized UI labels. */
export function useTranslation() {
  const language = useSettingsStore((s) => s.language);
  const t = (key: string, params?: Record<string, string | number>) =>
    translate(language, key, params);
  return { t, language };
}
