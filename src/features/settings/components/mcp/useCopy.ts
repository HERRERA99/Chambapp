import { useCallback } from 'react';
import { useFeedback } from '../../../../shared/feedback/FeedbackContext';
import { tx } from '../../../../i18n/tx';

/** Copies a text and says so (or how to do it by hand). */
export function useCopy() {
  const notify = useFeedback();
  return useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        notify(tx('Copiado.'));
      } catch {
        notify(tx('No se ha podido copiar. Selecciona el texto y cópialo a mano.'));
      }
    },
    [notify],
  );
}
