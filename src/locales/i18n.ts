import vi from './vi.json';
import en from './en.json';

export type SupportedLanguage = 'vi' | 'en';

const dictionaries: Record<SupportedLanguage, typeof vi> = { vi, en };

/** Resolves a dot-separated translation key with optional `{param}` interpolation. */
export function translate(
  lang: SupportedLanguage,
  key: string,
  params?: Record<string, string | number>
): string {
  const dict = dictionaries[lang] ?? vi;
  const parts = key.split('.');
  let current: unknown = dict;

  for (const part of parts) {
    if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      current = undefined;
      break;
    }
  }

  let text = typeof current === 'string' ? current : key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}
