import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { useWorkspace } from '../workspace/useWorkspace';
import { executeCommand } from '../../lib/supabase/workspace.repository';
import { planAroundBreaks } from '../../domain/overlap';
import type { TimeEntry } from '../../domain/models';
import { DataError } from '../../lib/supabase/errors';
import { TrackerContext } from './useTracker';
import {
  clearPending,
  interruptedStorageKey,
  readInterrupted,
  readPending,
  readPaused,
  saveInterrupted,
  savePending,
  savePaused,
  trackerStorageKey,
} from './pendingOperation';
import type { PendingOperation } from './pendingOperation';
import { withTrackerLock } from './trackerLock';
import { storageScope } from '../../lib/localGeneration';
import { tx } from '../../i18n/tx';
import { translateError } from '../../i18n/errors';
import { promoteOnStart } from '../tasks/taskStatus';

/**
 * `userId` is the account; `scope` names where pending operations are kept (the
 * account, plus the data generation in the local edition: see localGeneration.ts).
 */
function TrackerSession({
  children,
  userId,
  scope,
}: {
  children: ReactNode;
  userId: string | null;
  scope: string | null;
}) {
  const { data } = useWorkspace();
  const queryClient = useQueryClient();
  const [queued, setQueued] = useState(() => readPending(scope));
  const [pausedTaskId, setPausedTaskId] = useState(() => readPaused(scope));
  const [interruptedTaskId, setInterruptedTaskId] = useState(() => readInterrupted(scope));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const inFlight = useRef(false);
  const active = data?.entries.find((entry) => entry.fin_en === null) ?? null;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (
        !scope ||
        (event.key !== null &&
          event.key !== trackerStorageKey(scope) &&
          event.key !== `${trackerStorageKey(scope)}:paused` &&
          event.key !== interruptedStorageKey(scope))
      )
        return;
      setQueued(readPending(scope));
      setPausedTaskId(readPaused(scope));
      setInterruptedTaskId(readInterrupted(scope));
      void queryClient.invalidateQueries({ queryKey: ['workspace', userId] });
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [userId, scope, queryClient]);

  function paused(taskId: string | null) {
    if (scope) savePaused(scope, taskId);
    setPausedTaskId(taskId);
  }

  /** Task that «Volver a …» resumes after an interruption (null when there is none). */
  function interrupted(taskId: string | null) {
    if (scope) saveInterrupted(scope, taskId);
    setInterruptedTaskId(taskId);
  }

  async function perform(operation: PendingOperation, retry = false) {
    if (!userId) throw new Error(tx('Inicia sesión para registrar tiempo.'));
    if (!scope) throw new Error(tx('Espera a que terminen de cargarse tus datos.'));
    if (inFlight.current) throw new Error(tx('Espera a que termine la operación actual.'));
    setBusy(true);
    setError(null);
    inFlight.current = true;
    try {
      await withTrackerLock(userId, async () => {
        const stored = readPending(scope);
        if (!retry && stored)
          throw new Error(tx('Confirma la operación pendiente antes de registrar más tiempo.'));
        if (retry && (!stored || stored.payload.operacion_id !== operation.payload.operacion_id))
          return;
        try {
          savePending(scope, operation);
        } catch {
          throw new Error(
            tx(
              'El navegador no permite guardar la operación pendiente. Activa el almacenamiento local para registrar tiempo con seguridad.',
            ),
          );
        }
        setQueued(operation);
        try {
          const result = await executeCommand<{ ok?: boolean; parte?: TimeEntry }>(
            operation.action,
            operation.payload,
            undefined,
            userId,
          );
          clearPending(scope, String(operation.payload.operacion_id));
          paused(operation.after === 'pause' ? operation.taskId : null);
          if (operation.action === 'detener' && result?.parte) await cutAroundBreaks(result.parte);
        } catch (cause) {
          if (cause instanceof DataError && !cause.retryable)
            clearPending(scope, String(operation.payload.operacion_id));
          throw cause;
        } finally {
          setQueued(readPending(scope));
        }
      });
    } catch (cause) {
      setError(translateError(cause));
      throw cause;
    } finally {
      // Refresh errors are exposed by WorkspaceContext; they do not change a
      // confirmed mutation result or leave controls permanently busy.
      await queryClient
        .invalidateQueries({ queryKey: ['workspace', userId] })
        .catch(() => undefined);
      setQueued(readPending(scope));
      inFlight.current = false;
      setBusy(false);
    }
  }

  /** Breaks win over task time: a timer that ran over one is split around it. */
  async function cutAroundBreaks(part: TimeEntry) {
    const steps = planAroundBreaks(
      {
        id: part.id,
        version: part.version,
        tarea_id: part.tarea_id,
        inicio_en: part.inicio_en,
        fin_en: part.fin_en,
        descripcion: part.descripcion,
        imputado_en_odoo: part.imputado_en_odoo,
      },
      data?.breaks ?? [],
    );
    try {
      for (const step of steps) await executeCommand(step.action, step.payload, undefined, userId!);
    } catch (cause) {
      // The stop is saved; only the cut failed. Say so without undoing the stop.
      setError(
        tx('Cronómetro detenido, pero no se pudo recortar el descanso: {{0}}', {
          0: translateError(cause),
        }),
      );
    }
  }

  async function start(taskId: string | null, startAt?: string, description?: string) {
    const task = taskId ? data?.tasks.find((item) => item.id === taskId) : undefined;
    await perform({
      action: 'iniciar',
      payload: {
        operacion_id: crypto.randomUUID(),
        ...(taskId ? { tarea_id: taskId } : {}),
        ...(startAt ? { inicio_en: startAt } : {}),
        ...(description?.trim() ? { descripcion: description.trim() } : {}),
      },
      after: 'start',
      taskId,
    });
    // Starting the task that was interrupted (resume, manual start) ends the interruption.
    if (scope && readInterrupted(scope) === taskId) interrupted(null);
    // Working on a pending task puts it «En curso»: the timer is the real signal.
    const promotion = promoteOnStart(task);
    if (promotion && userId)
      try {
        await executeCommand('editar_tarea', promotion, undefined, userId);
      } catch {
        // The timer runs anyway; a task edited elsewhere meanwhile keeps its status.
      } finally {
        await queryClient
          .invalidateQueries({ queryKey: ['workspace', userId] })
          .catch(() => undefined);
      }
  }

  async function end(after: 'stop' | 'pause') {
    if (!active) throw new Error(tx('No hay un cronómetro en curso.'));
    await perform({
      action: 'detener',
      payload: { operacion_id: crypto.randomUUID(), parte_id: active.id },
      after,
      taskId: active.tarea_id,
    });
  }

  /**
   * «Me interrumpen»: the current task is closed as an entry (as when pausing) and the
   * timer starts on the interruption task, whose entry carries `description` so it can
   * be told apart later. The interrupted task is remembered for «Volver a …» (one level:
   * the timer hides «Me interrumpen» while «Volver a …» is offered).
   */
  async function interrupt(taskId: string, description: string | null) {
    if (!active) throw new Error(tx('No hay un cronómetro en curso.'));
    // Without task there is nothing to come back to: stop it and start the other task.
    if (active.tarea_id === null)
      throw new Error(tx('Detén el cronómetro sin tarea antes de empezar otra tarea.'));
    if (taskId === active.tarea_id) throw new Error(tx('Elige otra tarea para la interrupción.'));
    const previous = active.tarea_id;
    await end('pause');
    // If starting the interruption fails, the previous task stays paused («Reanudar»).
    interrupted(previous);
    await perform({
      action: 'iniciar',
      payload: {
        operacion_id: crypto.randomUUID(),
        tarea_id: taskId,
        ...(description ? { descripcion: description } : {}),
      },
      after: 'start',
      taskId,
    });
  }

  /** «Volver a …»: closes the interruption entry and resumes the interrupted task. */
  async function returnFromInterruption() {
    const target = interruptedTaskId;
    if (!target) throw new Error(tx('No hay ninguna interrupción en curso.'));
    if (active?.tarea_id === target) {
      interrupted(null);
      return;
    }
    if (active)
      await perform({
        action: 'detener',
        payload: { operacion_id: crypto.randomUUID(), parte_id: active.id },
        after: 'stop',
        taskId: active.tarea_id,
      });
    try {
      await start(target);
    } catch (cause) {
      // The interruption is saved; leave the previous task one click away («Reanudar»).
      paused(target);
      throw cause;
    } finally {
      interrupted(null);
    }
  }

  async function retryPending() {
    const operation = readPending(scope);
    if (operation) await perform(operation, true);
  }

  const serverOffset = data ? Date.parse(data.serverTime) - data.receivedAt : 0;
  const elapsedSeconds = active
    ? Math.max(0, (now + serverOffset - Date.parse(active.inicio_en)) / 1000)
    : 0;
  return (
    <TrackerContext.Provider
      value={{
        active,
        elapsedSeconds,
        busy,
        pending: !!queued,
        error,
        pausedTaskId,
        interruptedTaskId,
        start,
        stop: async () => {
          await end('stop');
          interrupted(null);
        },
        pause: () => end('pause'),
        resume: () =>
          pausedTaskId
            ? start(pausedTaskId)
            : Promise.reject(new Error(tx('No hay ninguna tarea pausada.'))),
        interrupt,
        returnFromInterruption,
        retryPending,
      }}
    >
      {children}
    </TrackerContext.Provider>
  );
}

export function TrackerProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { data } = useWorkspace();
  const scope = storageScope(user?.id, data?.dataGeneration);
  return (
    <TrackerSession key={scope ?? 'sin-ambito'} userId={user?.id ?? null} scope={scope}>
      {children}
    </TrackerSession>
  );
}
