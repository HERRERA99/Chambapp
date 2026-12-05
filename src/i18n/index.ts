// i18next for the interface, gettext style: the Spanish text is the key
// (`tx('Guardar')`, `tx('Llevas {{0}} h', { 0: hours })`). Catalogs:
// src/i18n/locales/<language>.json, generated for Spanish by `npm run i18n:extract` and
// checked by `npm run i18n:check`. Spanish is bundled (it is the source and the fallback);
// every other language is its own chunk, loaded only when chosen. The current language is
// applied to <html lang>, Luxon and Intl.
//
// Code shared with the extension and the MCP server (src/domain, src/lib) does not use
// i18next: it keeps its Spanish texts, which the interface translates as keys.
import i18next from 'i18next';
import resourcesToBackend from 'i18next-resources-to-backend';
import { initReactI18next } from 'react-i18next';
import { Settings } from 'luxon';
import spanish from './locales/es.json';
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  LANGUAGE_STORAGE,
  intlLocaleOf,
  isLanguage,
  matchLanguage,
} from './languages';
import type { Language } from './languages';

const others = import.meta.glob<Record<string, string>>(
  ['./locales/*.json', '!./locales/es.json'],
  {
    import: 'default',
  },
);

/** Saved choice, else the browser's languages, else Spanish. */
export function initialLanguage(): Language {
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE);
    if (isLanguage(stored)) return stored;
  } catch {
    // Storage blocked: fall through.
  }
  if (typeof navigator !== 'undefined')
    return matchLanguage(navigator.languages ?? [navigator.language]) ?? DEFAULT_LANGUAGE;
  return DEFAULT_LANGUAGE;
}

function apply(language: string) {
  const code = isLanguage(language) ? language : DEFAULT_LANGUAGE;
  document.documentElement.lang = code === 'zh' ? 'zh-Hans' : code;
  Settings.defaultLocale = intlLocaleOf(code);
}

/** Starts i18next with the initial language loaded (call before the first render). */
export async function initI18n() {
  i18next.on('languageChanged', apply);
  await i18next
    .use(initReactI18next)
    .use(
      resourcesToBackend(async (language: string) => {
        const load = others[`./locales/${language}.json`];
        return load ? await load() : {};
      }),
    )
    .init({
      lng: initialLanguage(),
      fallbackLng: DEFAULT_LANGUAGE,
      supportedLngs: LANGUAGES.map((language) => language.code),
      // Natural-language keys: dots and colons are part of the text.
      keySeparator: false,
      nsSeparator: false,
      partialBundledLanguages: true,
      resources: { es: { translation: spanish } },
      interpolation: { escapeValue: false },
      returnNull: false,
      react: { useSuspense: false },
    });
  apply(i18next.language);
  return i18next;
}

/** Changes the interface language and remembers it in this browser. */
export async function setLanguage(language: Language) {
  try {
    localStorage.setItem(LANGUAGE_STORAGE, language);
  } catch {
    // Storage blocked: the change still applies to this tab.
  }
  if (i18next.language !== language) await i18next.changeLanguage(language);
}

/** Intl/Luxon locale of the current language. */
export const currentLocale = () =>
  intlLocaleOf(isLanguage(i18next.language) ? i18next.language : DEFAULT_LANGUAGE);

export { i18next };
