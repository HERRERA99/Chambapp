import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { CommandAction, Json } from '../../domain/models';
import { executeCommand } from '../../lib/supabase/workspace.repository';
import { useAuth } from '../auth/useAuth';
import { isLocalEdition } from '../../lib/edition';
import { tx } from '../../i18n/tx.ts';

export type CommandStep = { action: CommandAction; payload: Record<string, Json | undefined> };

/**
 * Runs several commands in order (e.g. cutting entries around a new one) and refreshes
 * the workspace once at the end. Stops at the first failure: the error says how many
 * steps were saved, and the refreshed data shows the state reached.
 */
export function useCommandSequence() {
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const queryClient = useQueryClient();
  const { user } = useAuth();

  async function runSteps(steps: readonly CommandStep[]) {
    if (!user) throw new Error(tx('Inicia sesión antes de guardar los cambios.'));
    if (inFlight.current) throw new Error(tx('Espera a que se guarden los cambios actuales.'));
    inFlight.current = true;
    setPending(true);
    let done = 0;
    try {
      const results: unknown[] = [];
      for (const [index, step] of steps.entries()) {
        results.push(await executeCommand(step.action, step.payload, undefined, user.id));
        done++;
        // The router checks overlaps against the last loaded cloud entries: reload them
        // before a step that may go to the other store (browser vs cloud).
        if (!isLocalEdition && index < steps.length - 1)
          await queryClient.refetchQueries({ queryKey: ['workspace', user.id] });
      }
      return results;
    } catch (cause) {
      if (done === 0) throw cause;
      const reason = cause instanceof Error ? tx(cause.message) : tx('Error desconocido.');
      throw new Error(
        tx(
          'Se guardaron {{0}} de {{1}} cambios y luego falló: {{2}} Revisa el día antes de reintentar.',
          { 0: done, 1: steps.length, 2: reason },
        ),
        { cause },
      );
    } finally {
      await queryClient
        .invalidateQueries({ queryKey: ['workspace', user.id] })
        .catch(() => undefined);
      inFlight.current = false;
      setPending(false);
    }
  }

  return { runSteps, pending };
}
