import { useId, useState } from 'react';
import type { CSSProperties } from 'react';
import type { TimeEntry } from '../../../domain/models';
import { Button } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import type { IconName } from '../../../shared/ui/Icon';
import { OdooSendButton } from '../../time-entries/components/OdooSendButton';
import { useExtension } from '../../extension/useExtension';
import { formatHoursMinutes, odooMinutes, sameOrigin } from '../../extension/protocol';
import type { QueueAction, QueueSummaryItem } from '../../extension/protocol';
import { formatReadableDuration as fmt } from '../../week/components/dayTimeline.model';
import {
  formatRange,
  groupRounding,
  maxImputationEntries,
  reconcileSelection,
} from '../timesheet.model';
import { WITHOUT_TASK_REASON } from '../timesheet.model';
import type { TimesheetDay, TimesheetGroup } from '../timesheet.model';
import { AssignTaskDialog } from '../../time-entries/components/AssignTaskDialog';
import { TaskAnalyticAccount } from '../../tasks/components/TaskAnalyticAccount';
import { TaskAliasTag } from '../../tasks/components/TaskAliasTag';
import { msg, tx } from '../../../i18n/tx';

type Actions = {
  busy: boolean;
  /** Marks the entries as imputed together; resolves true when saved. */
  onImpute: (group: TimesheetGroup, entries: TimeEntry[]) => Promise<boolean>;
  onUndo: (group: TimesheetGroup, imputationId: string) => Promise<void>;
  /** Hands the entries to the browser extension, which creates one Odoo line. */
  onSend: (group: TimesheetGroup, entries: TimeEntry[]) => Promise<boolean>;
  onQueueAction: (group: TimesheetGroup, requestId: string, action: QueueAction) => Promise<void>;
};

const queueText: Record<QueueSummaryItem['status'], string> = {
  pending: msg('En cola para Odoo'),
  processing: msg('Enviando a Odoo…'),
  success: msg('Imputado en Odoo'),
  error: msg('No se pudo enviar a Odoo'),
  uncertain: msg('Revisa Odoo'),
  'sent-unmarked': msg('Enviado a Odoo, sin marcar aquí'),
};

const status: Record<TimesheetGroup['status'], { label: string; icon: IconName }> = {
  pending: { label: msg('Pendiente de imputar'), icon: 'clock' },
  partial: { label: msg('Imputado en parte'), icon: 'minus' },
  imputed: { label: msg('Imputado'), icon: 'check' },
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Optional link with the day timeline: open cards and the card under the pointer. */
type Linking = {
  /** Open cards (controlled); without it each card keeps its own state. */
  openKeys?: ReadonlySet<string>;
  onToggleOpen?: (key: string) => void;
  highlightKey?: string | null;
  onHover?: (key: string | null) => void;
};

export function TimesheetGroups({
  days,
  openKeys,
  onToggleOpen,
  highlightKey,
  onHover,
  ...actions
}: { days: TimesheetDay[] } & Actions & Linking) {
  return (
    <div
      className="timesheet__grid timesheet__grid--embedded"
      style={{ '--timesheet-days': days.length } as CSSProperties}
    >
      {days.map((day) => (
        <section key={day.date} className="timesheet__day">
          <ul className="timesheet__items">
            {day.groups.length ? (
              day.groups.map((group) => (
                <GroupCard
                  key={group.key}
                  group={group}
                  link={{
                    open: openKeys ? openKeys.has(group.key) : undefined,
                    onToggle: onToggleOpen ? () => onToggleOpen(group.key) : undefined,
                    highlighted: highlightKey === group.key,
                    onHover,
                  }}
                  {...actions}
                />
              ))
            ) : (
              <li className="timesheet__empty dim">—</li>
            )}
          </ul>
        </section>
      ))}
    </div>
  );
}

function GroupCard({
  group,
  link,
  busy,
  onImpute,
  onUndo,
  onSend,
  onQueueAction,
}: {
  group: TimesheetGroup;
  link?: {
    open?: boolean;
    onToggle?: () => void;
    highlighted?: boolean;
    onHover?: (key: string | null) => void;
  };
} & Actions) {
  const detailId = useId();
  const extension = useExtension();
  const entryIds = new Set(group.entries.map((entry) => entry.id));
  const queued = extension.queue.filter(
    (item) => item.status !== 'success' && item.entryIds.some((id) => entryIds.has(id)),
  );
  const locked = extension.lockReason({ entryIds: [...entryIds] }) !== null;
  const [acting, setActing] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);
  const withoutTask = group.taskId === null;
  async function act(requestId: string, action: QueueAction) {
    if (acting) return;
    setActing(requestId);
    try {
      await onQueueAction(group, requestId, action);
    } finally {
      setActing(null);
    }
  }
  // After "sent but not marked" the user marks by hand: only marking stays available.
  const markLocked = queued.some((item) =>
    ['pending', 'processing', 'uncertain'].includes(item.status),
  );
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = link?.open ?? ownExpanded;
  const toggleExpanded = link?.onToggle ?? (() => setOwnExpanded((value) => !value));
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  // Entries that stop being pending (imputed elsewhere, deleted) leave the selection for
  // good, so undoing an imputation never re-selects them silently.
  const pendingKey = group.pending.map((entry) => entry.id).join(',');
  const [seenPending, setSeenPending] = useState(pendingKey);
  if (seenPending !== pendingKey) {
    setSeenPending(pendingKey);
    setSelected((current) => reconcileSelection(current, group.pending));
  }
  const selection = group.pending.filter((entry) => selected.has(entry.id));
  const selectionRounding = groupRounding(selection);
  const tooMany = (entries: TimeEntry[]) => entries.length > maxImputationEntries;
  const count = group.entries.length;
  const state = status[group.status];
  const stateLabel = group.running.length
    ? tx('{{0}} · parte en curso', { 0: state.label })
    : state.label;

  function toggle(entry: TimeEntry, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(entry.id);
      else next.delete(entry.id);
      return next;
    });
  }

  async function impute(entries: TimeEntry[]) {
    if (busy || markLocked || !entries.length || tooMany(entries)) return;
    if (await onImpute(group, entries)) setSelected(new Set());
  }

  async function send(entries: TimeEntry[]) {
    if (busy || locked || !entries.length || tooMany(entries)) return;
    if (await onSend(group, entries)) setSelected(new Set());
  }

  /** Why these entries cannot be sent now; null when they can. */
  function sendProblem(entries: TimeEntry[]): string | null {
    if (!extension.available) return tx('Instala la extensión de Chambapp para enviar a Odoo.');
    if (!extension.connected) return tx('Conecta la extensión con esta cuenta para enviar a Odoo.');
    if (!extension.odooOrigin) return tx('Configura tu Odoo en los ajustes de la extensión.');
    if (!group.odooUrl || !sameOrigin(group.odooUrl, extension.odooOrigin))
      return tx('La tarea no es del Odoo configurado ({{0}}).', { 0: extension.odooOrigin });
    if (locked) return tx('Estos partes ya se están enviando a Odoo.');
    if (busy) return tx('Espera a que terminen los cambios actuales.');
    if (!entries.length) return tx('Selecciona los partes que quieres enviar.');
    if (tooMany(entries))
      return tx('Demasiados partes para imputarlos juntos (máx. {{0}}).', {
        0: maxImputationEntries,
      });
    if (odooMinutes(groupRounding(entries).loggedSeconds) < 1)
      return tx('El tiempo a imputar es 0.');
    return null;
  }
  const sendTitle = (entries: TimeEntry[]) =>
    `Enviar ${formatHoursMinutes(odooMinutes(groupRounding(entries).loggedSeconds))} a Odoo`;

  const open = [...group.pending, ...group.running].sort((a, b) =>
    a.inicio_en.localeCompare(b.inicio_en),
  );

  return (
    <li
      className={`timesheet-group timesheet-group--${group.status} ${group.running.length ? 'timesheet-group--running' : ''} ${link?.highlighted ? 'timesheet-group--highlight' : ''}`}
      data-group-key={group.key}
      onMouseEnter={() => link?.onHover?.(group.key)}
      onMouseLeave={() => link?.onHover?.(null)}
    >
      <button
        type="button"
        className="timesheet-group__toggle"
        aria-expanded={expanded}
        aria-controls={detailId}
        onClick={toggleExpanded}
      >
        <span className="timesheet__item-head">
          <span className="timesheet__item-title">
            <TaskAliasTag alias={group.alias} />
            {tx(group.title)}
          </span>
          {group.odooId ? (
            <span className="timesheet__odoo-id mono" title={group.odooId}>
              {group.odooId}
            </span>
          ) : null}
          <TaskAnalyticAccount task={group.analyticAccount} />
        </span>
        <span className="timesheet-group__count dim">{plural(count, 'parte', 'partes')}</span>
        <span className="timesheet-group__times">
          <span className="mono dim" title={tx('Tiempo real')}>
            {tx('Real {{0}}', { 0: fmt(group.realSeconds) })}
          </span>
          <span className="timesheet-group__logged">
            <strong className="mono" title={tx('Tiempo imputable (redondeado sobre la suma)')}>
              <span className="dim">{tx('Imputable')} </span>
              {fmt(group.loggedSeconds)}
            </strong>
          </span>
        </span>
        <span className="timesheet-group__state">
          <span
            className="timesheet-group__status"
            role="img"
            aria-label={stateLabel}
            title={stateLabel}
          >
            <Icon name={state.icon} size={13} />
            {group.running.length ? <Icon name="timer" size={13} /> : null}
          </span>
          <Icon name="chevron" size={13} className="timesheet-group__chevron" />
        </span>
      </button>
      {expanded ? (
        <div id={detailId} className="timesheet-group__detail">
          {group.odooUrl ? (
            <a
              className="timesheet-group__odoo-link"
              href={group.odooUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="external" size={12} />
              {tx('Abrir en Odoo')}
            </a>
          ) : null}
          {open.length ? (
            <ul className="timesheet-group__entries" aria-label={tx('Partes pendientes')}>
              {open.map((entry) => {
                const range = formatRange(entry);
                const running = !entry.fin_en;
                return (
                  <li key={entry.id}>
                    <label
                      className={`timesheet-group__entry ${running ? 'timesheet-group__entry--running' : ''}`}
                      title={running ? tx('Detén el parte para imputarlo.') : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={!running && selected.has(entry.id)}
                        disabled={running || busy || markLocked || withoutTask}
                        aria-label={tx('Seleccionar {{0}}, {{1}}', { 0: group.title, 1: range })}
                        onChange={(event) => toggle(entry, event.target.checked)}
                      />
                      <span className="mono">{range}</span>
                      <span className="mono dim">
                        {running ? tx('en curso') : fmt(entry.duracion_real_segundos ?? 0)}
                      </span>
                    </label>
                    {entry.descripcion ? (
                      <p className="timesheet-group__description dim" title={entry.descripcion}>
                        {entry.descripcion}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {group.imputations.map((imputation) => (
            <div key={imputation.id} className="timesheet-group__imputation">
              <span className="timesheet-group__imputation-title">
                <Icon name="check" size={12} />
                {tx('Imputado · {{0}}', {
                  0: plural(imputation.entries.length, 'parte', 'partes'),
                })}
              </span>
              <span className="mono dim timesheet-group__ranges">
                {imputation.entries.map((entry) => formatRange(entry)).join(' · ')}
              </span>
              <span className="timesheet-group__imputation-row">
                <span className="mono timesheet-group__pair">
                  <span className="dim">
                    {tx('Real {{0}} ·', { 0: fmt(imputation.realSeconds) })}
                  </span>{' '}
                  <strong>{tx('Imputado {{0}}', { 0: fmt(imputation.loggedSeconds) })}</strong>
                </span>
                <Button
                  variant="ghost"
                  className="timesheet-group__undo"
                  disabled={busy || locked}
                  onClick={() => void onUndo(group, imputation.id)}
                >
                  {tx('Deshacer')}
                </Button>
              </span>
            </div>
          ))}
          {queued.map((item) => (
            <div
              key={item.requestId}
              className={`timesheet-group__queue timesheet-group__queue--${item.status}`}
              role="status"
            >
              <span className="timesheet-group__queue-title">
                <Icon name={item.status === 'processing' ? 'refresh' : 'send'} size={12} />
                {tx(queueText[item.status])} · {plural(item.entryIds.length, 'parte', 'partes')}
              </span>
              {item.error ? <p>{item.error}</p> : null}
              {item.status === 'error' ? (
                <span className="timesheet-group__actions">
                  <Button
                    disabled={acting !== null}
                    onClick={() => void act(item.requestId, 'retry')}
                  >
                    {tx('Reintentar')}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={acting !== null}
                    onClick={() => void act(item.requestId, 'discard')}
                  >
                    {tx('Descartar')}
                  </Button>
                </span>
              ) : null}
              {item.status === 'uncertain' ? (
                <span className="timesheet-group__actions">
                  <Button
                    disabled={acting !== null}
                    onClick={() => void act(item.requestId, 'confirm-not-created')}
                  >
                    {tx('No se creó en Odoo: reintentar')}
                  </Button>
                  <Button
                    disabled={acting !== null}
                    onClick={() => void act(item.requestId, 'confirm-created')}
                  >
                    {tx('Sí se creó: marcar como imputado')}
                  </Button>
                </span>
              ) : null}
              {item.status === 'sent-unmarked' ? (
                <span className="timesheet-group__actions">
                  <Button
                    variant="ghost"
                    disabled={acting !== null}
                    onClick={() => void act(item.requestId, 'discard')}
                  >
                    {tx('Descartar aviso')}
                  </Button>
                </span>
              ) : null}
            </div>
          ))}
          {withoutTask ? (
            <div className="timesheet-group__footer">
              <p className="timesheet-group__selection">{tx(WITHOUT_TASK_REASON)}</p>
              <div className="timesheet-group__actions">
                <Button
                  variant="secondary"
                  icon="tasks"
                  disabled={busy}
                  onClick={() => setAssigning(true)}
                >
                  {tx('Asignar tarea')}
                </Button>
              </div>
              {assigning ? (
                <AssignTaskDialog entries={group.entries} onClose={() => setAssigning(false)} />
              ) : null}
            </div>
          ) : group.pending.length ? (
            <div className="timesheet-group__footer">
              <p className="timesheet-group__selection" aria-live="polite">
                {selection.length ? (
                  <>
                    {plural(selection.length, 'seleccionado', 'seleccionados')}:{' '}
                    <span className="mono">
                      {tx('real {{0}}', { 0: fmt(selectionRounding.realSeconds) })}
                    </span>{' '}
                    ·{' '}
                    <strong className="mono">
                      {tx('imputable {{0}}', { 0: fmt(selectionRounding.loggedSeconds) })}
                    </strong>
                  </>
                ) : (
                  <>
                    {tx('Pendiente:')}{' '}
                    <strong className="mono">{fmt(group.pendingLoggedSeconds)}</strong>
                  </>
                )}
              </p>
              {tooMany(group.pending) || tooMany(selection) ? (
                <p className="form-error">
                  {tx('Demasiados partes para imputarlos juntos (máx. {{0}}).', {
                    0: maxImputationEntries,
                  })}
                </p>
              ) : null}
              <div className="timesheet-group__actions">
                <Button
                  variant="secondary"
                  disabled={busy || markLocked || !selection.length || tooMany(selection)}
                  onClick={() => void impute(selection)}
                >
                  {tx('Marcar seleccionados')}
                </Button>
                <Button
                  variant="secondary"
                  icon="check"
                  disabled={busy || markLocked || tooMany(group.pending)}
                  onClick={() => void impute(group.pending)}
                >
                  {tx('Marcar todos')}
                </Button>
                {group.odooUrl ? (
                  <>
                    <OdooSendButton
                      label={tx('partes seleccionados de {{0}}', { 0: group.title })}
                      disabledReason={sendProblem(selection)}
                      title={sendTitle(selection)}
                      onClick={() => void send(selection)}
                    >
                      {tx('Enviar seleccionados')}
                    </OdooSendButton>
                    <OdooSendButton
                      label={tx('todos los partes pendientes de {{0}}', { 0: group.title })}
                      disabledReason={sendProblem(group.pending)}
                      title={sendTitle(group.pending)}
                      onClick={() => void send(group.pending)}
                    >
                      {tx('Enviar todos ({{0}})', {
                        0: formatHoursMinutes(odooMinutes(group.pendingLoggedSeconds)),
                      })}
                    </OdooSendButton>
                  </>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
