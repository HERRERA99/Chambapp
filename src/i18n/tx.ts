// Translation helpers of the interface (see index.ts). `tx` translates a Spanish text
// (the key) into the current language; `msg` only marks a text kept in data (tabs,
// options…) so `npm run i18n:extract` finds it: translate it with `tx(value)` when shown.
// Before i18next starts (module tests in Node), `tx` returns the Spanish text.
import i18next from 'i18next';

const interpolate = (text: string, values?: Record<string, unknown>) =>
  text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) =>
    values && name in values ? String(values[name]) : match,
  );

export function tx(text: string, values?: Record<string, unknown>): string {
  if (!i18next.isInitialized) return interpolate(text, values);
  return i18next.t(text, values ?? {}) as string;
}

export const msg = <T extends string>(text: T): T => text;
