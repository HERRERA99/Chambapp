import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { estimateServerTime } from '../../domain/attendance';
import { executeCommand } from '../../lib/supabase/workspace.repository';
import { DataError } from '../../lib/supabase/errors';
import { useAuth } from '../auth/useAuth';
import { useWorkspace } from '../workspace/useWorkspace';
import { AttendanceContext } from './useAttendance';
import {
  attendanceStorageKey,
  clearPendingAttendance,
  readPendingAttendance,
  savePendingAttendance,
  sameAttendanceIntent,
  withAttendanceLock,
} from './pendingAttendance';
import type { PendingAttendance } from './pendingAttendance';
import { storageScope } from '../../lib/localGeneration';
import { tx } from '../../i18n/tx';
import { translateError } from '../../i18n/errors';

/** `scope` names where the pending intent is kept (see TrackerSession). */
function AttendanceSession({
  children,
  userId,
  scope,
}: {
  children: ReactNode;
  userId: string | null;
  scope: string | null;
}) {
  const { data } = useWorkspace();
  const cache = useQueryClient();
  const [operation, setOperation] = useState(() => readPendingAttendance(scope));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientNow, setClientNow] = useState(Date.now);
  const inFlight = useRef(false);
  const active = data?.fichajes.find((record) => !record.fin_en && !record.eliminado_en) ?? null;
  const now = data
    ? estimateServerTime(data.serverTime, data.receivedAt, clientNow)
    : new Date(clientNow).toISOString();

  useEffect(() => {
    const timer = setInterval(() => setClientNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (!scope || (event.key !== null && event.key !== attendanceStorageKey(scope))) return;
      setOperation(readPendingAttendance(scope));
      void cache.invalidateQueries({ queryKey: ['workspace', userId] });
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [userId, scope, cache]);

  async function perform(intent: PendingAttendance, retry = false) {
    if (!userId) throw new Error(tx('Inicia sesión para fichar.'));
    if (!scope) throw new Error(tx('Espera a que terminen de cargarse tus datos.'));
    if (inFlight.current) throw new Error(tx('Espera a que termine el fichaje actual.'));
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await withAttendanceLock(userId, async () => {
        const stored = readPendingAttendance(scope);
        if (!retry && stored)
          throw new Error(tx('Reintenta el fichaje pendiente antes de guardar otro cambio.'));
        if (retry && !sameAttendanceIntent(stored, intent)) return;
        try {
          savePendingAttendance(scope, intent);
        } catch {
          throw new Error(
            tx(
              'Activa el almacenamiento local del navegador para conservar el fichaje hasta confirmar su resultado.',
            ),
          );
        }
        setOperation(intent);
        try {
          await executeCommand(intent.action, intent.payload, undefined, userId);
          clearPendingAttendance(scope, intent);
        } catch (cause) {
          if (cause instanceof DataError && !cause.retryable) clearPendingAttendance(scope, intent);
          throw cause;
        }
      });
    } catch (cause) {
      setError(translateError(cause));
      throw cause;
    } finally {
      await cache.invalidateQueries({ queryKey: ['workspace', userId] }).catch(() => undefined);
      setOperation(readPendingAttendance(scope));
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function stop() {
    if (!active) throw new Error(tx('No hay una entrada sin salida.'));
    await perform({ action: 'fichar_salida', payload: { id: active.id, version: active.version } });
  }
  async function retry() {
    const intent = readPendingAttendance(scope);
    if (intent) await perform(intent, true);
  }

  return (
    <AttendanceContext.Provider
      value={{
        active,
        now,
        elapsedSeconds: active
          ? Math.max(0, (Date.parse(now) - Date.parse(active.inicio_en)) / 1000)
          : 0,
        busy,
        pending: !!operation,
        error,
        operation,
        perform,
        start: () => perform({ action: 'fichar_entrada', payload: { id: crypto.randomUUID() } }),
        stop,
        retry,
      }}
    >
      {children}
    </AttendanceContext.Provider>
  );
}

export function AttendanceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { data } = useWorkspace();
  const scope = storageScope(user?.id, data?.dataGeneration);
  return (
    <AttendanceSession key={scope ?? 'sin-ambito'} userId={user?.id ?? null} scope={scope}>
      {children}
    </AttendanceSession>
  );
}
