import { useCallback, useState } from 'react';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { currentLocale } from '../../i18n';
import { msg, tx } from '../../i18n/tx';
import { decimalHours, formatClockDuration } from './calculators.model';

/** How a result is copied: «6 h 24 min», «6:24» or «6,40» (decimal hours, for Odoo). */
export type CopyFormat = 'text' | 'clock' | 'decimal';

export const COPY_FORMATS: readonly { value: CopyFormat; label: string }[] = [
  { value: 'text', label: msg('6 h 24 min') },
  { value: 'clock', label: msg('6:24') },
  { value: 'decimal', label: msg('6,40 h') },
];

const COPY_FORMAT_KEY = 'chambapp:calculator-copy-format';

function readCopyFormat(): CopyFormat {
  try {
    const value = window.localStorage.getItem(COPY_FORMAT_KEY);
    return value === 'clock' || value === 'decimal' ? value : 'text';
  } catch {
    return 'text';
  }
}

/** The copy format chosen in any calculator, remembered in this browser. */
export function useCopyFormat() {
  const [format, setFormat] = useState<CopyFormat>(readCopyFormat);
  const update = useCallback((value: CopyFormat) => {
    setFormat(value);
    try {
      window.localStorage.setItem(COPY_FORMAT_KEY, value);
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  }, []);
  return [format, update] as const;
}

/** «7,50» in the current language. */
export function formatDecimal(totalMinutes: number) {
  return new Intl.NumberFormat(currentLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(decimalHours(totalMinutes));
}

/** «7 h 05 min»: hours and minutes, with a minus sign when negative. */
export function formatHuman(totalMinutes: number) {
  const sign = totalMinutes < 0 ? '−' : '';
  const value = Math.abs(totalMinutes);
  return tx('{{0}}{{1}} h {{2}} min', {
    0: sign,
    1: Math.floor(value / 60),
    2: String(value % 60).padStart(2, '0'),
  });
}

export function formatForCopy(totalMinutes: number, format: CopyFormat) {
  if (format === 'clock') return formatClockDuration(totalMinutes);
  if (format === 'decimal') return formatDecimal(totalMinutes);
  return formatHuman(totalMinutes);
}

/** Copy a duration in the chosen format and say what was copied. */
export function useCopyDuration(format: CopyFormat) {
  const notify = useFeedback();
  return useCallback(
    async (totalMinutes: number | null) => {
      if (totalMinutes === null) return;
      const text = formatForCopy(totalMinutes, format);
      try {
        await navigator.clipboard.writeText(text);
        notify(tx('«{{0}}» copiado.', { 0: text }));
      } catch {
        notify(tx('No se pudo copiar. Puedes seleccionar el resultado y copiarlo.'));
      }
    },
    [format, notify],
  );
}
