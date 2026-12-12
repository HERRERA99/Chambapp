import { useState } from 'react';
import type { TimeEntry, WorkspaceData } from '../../domain/models';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { useCommand } from '../workspace/useCommand';
import { useTracker } from '../tracker/useTracker';
import {
  applyImputationResult,
  buildOdooRequest,
  odooDescriptionChoices,
  planWeekOdooSend,
} from './timesheet.model';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { useExtension } from '../extension/useExtension';
import { lockedIds, LONG_ODOO_MINUTES } from '../extension/protocol';
import type { OdooRequest, QueueAction } from '../extension/protocol';
import type {
  ImputationResultEntry,
  TimesheetDay,
  TimesheetGroup,
  WeekOdooSendRow,
} from './timesheet.model';
import { OdooDescriptionDialog } from './components/OdooDescriptionDialog';
import { WeekOdooSendDialog } from './components/WeekOdooSendDialog';
import type { WeekOdooSendProgress, WeekOdooSendSelection } from './components/WeekOdooSendDialog';
import { odooSendItemView, odooSendSummary, retryTargets } from './odooSendProgress';
import type { OdooSendTrack } from './odooSendProgress';
import { msg, tx } from '../../i18n/tx';

const NOTHING_LEFT = msg('Este grupo ya no tiene partes pendientes de enviar.');

/** A confirmed bulk send, followed live in the dialog until it is closed. */
type WeekSendRun = {
  /** Group keys in the order they were sent. */
  order: string[];
  selections: Record<string, WeekOdooSendSelection>;
  tracks: Record<string, OdooSendTrack>;
  /** The lines are still being handed to the extension. */
  handingOver: boolean;
  /** Keys whose retry is being handed over. */
  retrying: string[];
};

export function useTimesheetOdoo(
  data: WorkspaceData | null,
  days: TimesheetDay[],
  weekLabel: string,
) {
  const { run, pending } = useCommand();
  const tracker = useTracker();
  const notify = useFeedback();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const extension = useExtension();
  const busy = pending || tracker.busy || tracker.pending;
  const [actionError, setActionError] = useState('');
  const [longSend, setLongSend] = useState<{ group: TimesheetGroup; request: OdooRequest } | null>(
    null,
  );
  const [describe, setDescribe] = useState<{
    key: string;
    group: TimesheetGroup;
    entries: TimeEntry[];
    request: OdooRequest;
    choices: string[];
  } | null>(null);
  const [weekSendRows, setWeekSendRows] = useState<WeekOdooSendRow[] | null>(null);
  const [sendingWeek, setSendingWeek] = useState(false);
  const [weekBatchIds, setWeekBatchIds] = useState<string[]>([]);
  const [weekRun, setWeekRun] = useState<WeekSendRun | null>(null);
  const locked = lockedIds(extension.queue);
  const weekPlan = planWeekOdooSend({
    days,
    tasks: data?.tasks ?? [],
    userId: user?.id ?? '',
    locked,
    nextId: () => '00000000-0000-4000-8000-000000000000',
    odooOrigin: extension.connected ? extension.odooOrigin : null,
  });
  const sendableRows = weekPlan.filter(
    (row) => row.exclusionReason === null && row.request !== null,
  );
  const sendableMinutes = sendableRows.reduce((sum, row) => sum + (row.request?.minutos ?? 0), 0);
  const batchQueueById = new Map(extension.queue.map((item) => [item.requestId, item]));
  const batchInFlight = weekBatchIds.filter((id) => {
    const status = batchQueueById.get(id)?.status;
    return status === 'pending' || status === 'processing';
  }).length;
  const batchDone = weekBatchIds.length - batchInFlight;
  /** Entries already imputed: their lines count as sent and are never retried. */
  const imputedIds = new Set(
    weekRun
      ? (data?.entries ?? [])
          .filter((entry) => entry.imputado_en_odoo || entry.imputacion_odoo_id)
          .map((entry) => entry.id)
      : [],
  );
  const weekSendDisabledReason = !extension.available
    ? tx('Instala la extensión de Chambapp para enviar a Odoo.')
    : !extension.connected
      ? tx('Conecta la extensión con esta cuenta para enviar a Odoo.')
      : !extension.odooOrigin
        ? tx('Configura tu Odoo en los ajustes de la extensión.')
        : busy || sendingWeek
          ? tx('Espera a que terminen los cambios actuales.')
          : sendableRows.length === 0
            ? weekPlan.length > 0
              ? tx('No hay partes enviables esta semana (revisa el estado de cada grupo).')
              : tx('No hay partes pendientes esta semana.')
            : null;

  /** Keeps the confirmed result even if the follow-up refresh fails (newer versions win). */
  function applyResult(partes: ImputationResultEntry[]) {
    if (!user) return;
    queryClient.setQueryData<WorkspaceData>(['workspace', user.id], (current) =>
      current ? { ...current, entries: applyImputationResult(current.entries, partes) } : current,
    );
  }

  async function impute(group: TimesheetGroup, entries: TimeEntry[]) {
    if (busy || !entries.length) return false;
    setActionError('');
    try {
      const saved = await run<{ partes: ImputationResultEntry[] }>('imputar_partes', {
        partes: entries.map((entry) => ({ id: entry.id, version: entry.version })),
      });
      applyResult(saved.partes);
      notify(
        entries.length === 1
          ? tx('Parte de {{0}} marcado como imputado en Odoo.', { 0: group.title })
          : tx('{{0}} partes de {{1}} marcados como imputados juntos en Odoo.', {
              0: entries.length,
              1: group.title,
            }),
      );
      return true;
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : tx('No se pudo guardar la imputación en Odoo.'),
      );
      return false;
    }
  }

  async function undo(group: TimesheetGroup, imputationId: string) {
    if (busy) return;
    setActionError('');
    try {
      const saved = await run<{ partes: ImputationResultEntry[] }>('deshacer_imputacion', {
        id: imputationId,
      });
      applyResult(saved.partes);
      notify(
        tx('Imputación de {{0}} deshecha: sus partes vuelven a estar pendientes.', {
          0: group.title,
        }),
      );
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : tx('No se pudo deshacer la imputación en Odoo.'),
      );
    }
  }

  async function dispatch(group: TimesheetGroup, request: OdooRequest) {
    const result = await extension.send(request);
    if (!result.ok) {
      setActionError(result.error);
      return false;
    }
    notify(
      result.error ||
        tx('Enviando {{0}} de {{1}} a Odoo. Puedes seguir trabajando.', {
          0: request.horasFormato,
          1: group.title,
        }),
    );
    return true;
  }

  function build(group: TimesheetGroup, entries: TimeEntry[], descripcion?: string) {
    return buildOdooRequest({
      group,
      entries,
      task: data?.tasks.find((task) => task.id === group.taskId),
      userId: user!.id,
      requestId: crypto.randomUUID(),
      descripcion,
    });
  }

  /** Sends a built line, asking first when it is longer than 5 hours. */
  function sendBuilt(group: TimesheetGroup, request: OdooRequest) {
    if (request.minutos > LONG_ODOO_MINUTES) {
      setLongSend({ group, request });
      return Promise.resolve(false);
    }
    return dispatch(group, request);
  }

  /**
   * Builds the Odoo line (rounded on the sum, then to whole minutes) and hands it over.
   * When the entries have several descriptions, or none, the user picks or writes one.
   */
  async function send(group: TimesheetGroup, entries: TimeEntry[]) {
    if (busy || !user) return false;
    setActionError('');
    const built = build(group, entries);
    if ('problem' in built) {
      setActionError(built.problem);
      return false;
    }
    const choices = odooDescriptionChoices(entries);
    if (choices.length !== 1) {
      setDescribe({
        key: built.request.requestId,
        group,
        entries,
        request: built.request,
        choices,
      });
      return false;
    }
    return sendBuilt(group, built.request);
  }

  async function queueAction(group: TimesheetGroup, requestId: string, action: QueueAction) {
    setActionError('');
    const result = await extension.act(requestId, action);
    if (!result.ok) setActionError(result.error);
    else if (action === 'confirm-created')
      notify(tx('Marcando como imputados los partes de {{0}}…', { 0: group.title }));
  }

  /** Changes one line of the bulk send (ignored once the dialog was closed). */
  function patchTrack(key: string, patch: Partial<OdooSendTrack>) {
    setWeekRun((current) => {
      const track = current?.tracks[key];
      if (!current || !track) return current;
      return { ...current, tracks: { ...current.tracks, [key]: { ...track, ...patch } } };
    });
  }

  /**
   * Builds one line and hands it to the extension, recording what happened on its
   * track. `group` is the freshest version of the group (a retry rebuilds from it).
   */
  async function handOver(selection: WeekOdooSendSelection, group: TimesheetGroup) {
    if (!user) return null;
    const key = selection.row.group.key;
    const built = buildOdooRequest({
      group,
      entries: group.pending,
      task: data?.tasks.find((task) => task.id === group.taskId),
      userId: user.id,
      requestId: crypto.randomUUID(),
      descripcion: selection.descripcion,
      confirmLong: selection.row.isLong,
    });
    if ('problem' in built) {
      patchTrack(key, { rejection: built.problem });
      return null;
    }
    // The request id is kept even if the extension does not answer: it may have queued it.
    patchTrack(key, {
      requestId: built.request.requestId,
      entryIds: built.request.partes.map((part) => part.id),
      rejection: null,
    });
    const result = await extension.send(built.request);
    if (!result.ok) {
      patchTrack(key, {
        rejection: result.error || tx('{{0}}: no se pudo enviar a Odoo.', { 0: group.title }),
      });
      return null;
    }
    return built.request.requestId;
  }

  function followBatch(queuedIds: string[]) {
    if (queuedIds.length === 0) return;
    setWeekBatchIds((prev) => {
      const stillInFlight = prev.filter((id) => {
        const status = batchQueueById.get(id)?.status;
        return status === 'pending' || status === 'processing';
      });
      return [...stillInFlight, ...queuedIds];
    });
  }

  async function sendWeek(items: WeekOdooSendSelection[]) {
    if (!user || !items.length) return;
    setActionError('');
    setSendingWeek(true);
    const tracks: Record<string, OdooSendTrack> = {};
    const selections: Record<string, WeekOdooSendSelection> = {};
    for (const item of items) {
      const key = item.row.group.key;
      selections[key] = item;
      tracks[key] = {
        key,
        entryIds: item.row.group.pending.map((entry) => entry.id),
        requestId: null,
        rejection: null,
      };
    }
    setWeekRun({
      order: items.map((item) => item.row.group.key),
      selections,
      tracks,
      handingOver: true,
      retrying: [],
    });
    const queuedIds: string[] = [];
    try {
      for (const item of items) {
        const id = await handOver(item, item.row.group);
        if (id) queuedIds.push(id);
      }
    } finally {
      setSendingWeek(false);
      setWeekRun((current) => (current ? { ...current, handingOver: false } : current));
    }
    followBatch(queuedIds);
  }

  /**
   * Retries the failed lines among `keys` (every failed line when omitted). Which
   * ones qualify is decided by `retryTargets`, never by the caller: a line already
   * in Odoo, in flight or pending review is never handed over again.
   */
  async function retryWeek(keys?: string[]) {
    if (!weekRun || weekRun.handingOver || !user) return;
    const targets = retryTargets(
      Object.values(weekRun.tracks),
      extension.queue,
      imputedIds,
      keys,
    ).filter((target) => !weekRun.retrying.includes(target.key));
    if (!targets.length) return;
    const retryingKeys = targets.map((target) => target.key);
    setWeekRun((current) =>
      current ? { ...current, retrying: [...current.retrying, ...retryingKeys] } : current,
    );
    const queuedIds: string[] = [];
    try {
      for (const target of targets) {
        if (target.retry.kind === 'queue') {
          const result = await extension.act(target.retry.requestId, 'retry');
          if (result.ok) queuedIds.push(target.retry.requestId);
          else notify(result.error);
          continue;
        }
        const selection = weekRun.selections[target.key];
        if (!selection) continue;
        // Rebuild from the current week: entries edited since then go with their new version.
        const fresh = weekPlan.find((row) => row.group.key === target.key);
        if (!fresh || fresh.exclusionReason !== null || fresh.request === null) {
          patchTrack(target.key, {
            rejection: fresh?.exclusionReason ?? NOTHING_LEFT,
          });
          continue;
        }
        const id = await handOver(selection, fresh.group);
        if (id) queuedIds.push(id);
      }
    } finally {
      setWeekRun((current) =>
        current
          ? {
              ...current,
              retrying: current.retrying.filter((key) => !retryingKeys.includes(key)),
            }
          : current,
      );
    }
    followBatch(queuedIds);
  }

  const progressItems =
    weekRun && weekSendRows
      ? weekRun.order.flatMap((key) => {
          const track = weekRun.tracks[key];
          const selection = weekRun.selections[key];
          if (!track || !selection) return [];
          return [
            {
              row: selection.row,
              view: odooSendItemView(track, extension.queue, imputedIds),
              retrying: weekRun.retrying.includes(key),
            },
          ];
        })
      : [];
  const weekProgress: WeekOdooSendProgress | null = weekRun
    ? {
        items: progressItems,
        summary: odooSendSummary(progressItems.map((item) => item.view)),
        handingOver: weekRun.handingOver,
        onRetry: (key) => void retryWeek([key]),
        onRetryAll: () => void retryWeek(),
      }
    : null;

  const dialogs = (
    <>
      {weekSendRows ? (
        <WeekOdooSendDialog
          open
          weekLabel={weekLabel}
          rows={weekSendRows}
          progress={weekProgress}
          onClose={() => {
            setWeekSendRows(null);
            setWeekRun(null);
          }}
          onConfirm={sendWeek}
        />
      ) : null}
      {describe ? (
        <OdooDescriptionDialog
          key={describe.key}
          open
          title={tx('Descripción del parte en Odoo')}
          detail={`${describe.group.alias ? `${describe.group.alias} · ` : ''}${describe.group.title} · ${describe.request.fecha} · ${describe.request.horasFormato}`}
          choices={describe.choices}
          fallback={describe.request.descripcion}
          onClose={() => setDescribe(null)}
          onConfirm={async (descripcion) => {
            if (!user) return tx('Inicia sesión para enviar a Odoo.');
            const built = build(describe.group, describe.entries, descripcion);
            if ('problem' in built) return built.problem;
            if (built.request.minutos > LONG_ODOO_MINUTES) {
              setLongSend({ group: describe.group, request: built.request });
              return null;
            }
            setActionError('');
            const result = await extension.send(built.request);
            if (!result.ok) return result.error;
            notify(
              result.error ||
                tx('Enviando {{0}} de {{1}} a Odoo. Puedes seguir trabajando.', {
                  0: built.request.horasFormato,
                  1: describe.group.title,
                }),
            );
            return null;
          }}
        />
      ) : null}
      <ConfirmDialog
        open={!!longSend}
        title={tx('Imputar más de 5 horas')}
        description={
          longSend
            ? tx('Vas a imputar {{0}} en Odoo para {{1}} ({{2}}). ¿Continuar?', {
                0: longSend.request.horasFormato,
                1: longSend.group.title,
                2: longSend.request.fecha,
              })
            : ''
        }
        confirmLabel={tx('Enviar a Odoo')}
        onClose={() => setLongSend(null)}
        onConfirm={async () => {
          if (!longSend) return;
          const ok = await dispatch(longSend.group, { ...longSend.request, confirmLong: true });
          if (!ok) throw new Error(tx('No se pudo enviar a Odoo.'));
        }}
      />
    </>
  );

  return {
    dialogs,
    actionError,
    groupActions: {
      busy,
      onImpute: impute,
      onUndo: undo,
      onSend: send,
      onQueueAction: queueAction,
    },
    weekSendDisabledReason,
    sendableMinutes,
    openWeekSend: () => setWeekSendRows(weekPlan),
    batchProgress: batchInFlight > 0 ? { done: batchDone, total: weekBatchIds.length } : null,
  };
}
