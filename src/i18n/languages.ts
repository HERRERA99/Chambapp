// Languages of the interface. Spanish is the original and the fallback; the rest are
// translations (see GLOSARIO.md for the domain terms). Pure module: no i18next, so the
// domain, tests and other entry points may import it.

export const LANGUAGES = [
  { code: 'es', name: 'Español', intl: 'es-ES' },
  { code: 'en', name: 'English', intl: 'en-GB' },
  { code: 'ca', name: 'Català', intl: 'ca-ES' },
  { code: 'gl', name: 'Galego', intl: 'gl-ES' },
  { code: 'eu', name: 'Euskara', intl: 'eu-ES' },
  { code: 'fr', name: 'Français', intl: 'fr-FR' },
  { code: 'zh', name: '中文（简体）', intl: 'zh-Hans-CN' },
] as const;

export type Language = (typeof LANGUAGES)[number]['code'];

export const DEFAULT_LANGUAGE: Language = 'es';
export const LANGUAGE_STORAGE = 'chambapp.idioma';

export const isLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && LANGUAGES.some((language) => language.code === value);

/** BCP 47 locale for Intl and Luxon (dates, numbers). */
export const intlLocaleOf = (language: Language) =>
  LANGUAGES.find((item) => item.code === language)?.intl ?? 'es-ES';

/** Best match of the browser's languages (zh-TW and others fall back to zh, etc.). */
export function matchLanguage(candidates: readonly string[]): Language | null {
  for (const candidate of candidates) {
    const base = candidate.toLowerCase().split('-')[0];
    if (isLanguage(base)) return base;
  }
  return null;
}

/** The language saved in the profile (preferencias.idioma), if valid. */
export function readLanguagePreference(preferences: Record<string, unknown> | null | undefined) {
  const value = preferences?.idioma;
  return isLanguage(value) ? value : null;
}
