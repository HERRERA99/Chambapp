import { useEffect } from 'react';
import i18next from 'i18next';
import { readLanguagePreference } from './languages';
import { setLanguage } from './index';

/** Applies the language saved in the profile (preferencias.idioma) once the data loads. */
export function useProfileLanguage(preferences: Record<string, unknown> | null | undefined) {
  const saved = readLanguagePreference(preferences);
  useEffect(() => {
    if (saved && saved !== i18next.language) void setLanguage(saved);
  }, [saved]);
}
