import { useState } from 'react';
import { DateTime } from 'luxon';
import type { FormEvent } from 'react';
import type { Break, WorkspaceData } from '../../domain/models';
import { describeAffected, planBreak } from '../../domain/overlap';
import type { OverlapPlan } from '../../domain/overlap';
import { formatClock, formatTime, localDateTimeToIso } from '../../domain/time';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { Button } from '../../shared/ui/Button';
import { InputField } from '../../shared/ui/FormField';
import { Modal } from '../../shared/ui/Modal';
import { Notice } from '../../shared/ui/Panel';
import { useExtension } from '../extension/useExtension';
import { plannedEntries } from '../time-entries/overlapPlanning';
import { useCommandSequence } from '../workspace/useCommandSequence';
import type { CommandStep } from '../workspace/useCommandSequence';
import { useWorkspace } from '../workspace/useWorkspace';
import { tx } from '../../i18n/tx';

function typed(date: string, time: string, zone: string) {
  if (!date || !time) return null;
  try {
    return localDateTimeToIso(date, time, zone);
  } catch {
    return null;
  }
}

/**
 * Adds or edits a break. A break always wins: the entries it touches are cut (or split
 * in two) before it is saved, and the dialog says which ones before saving.
 */
export function BreakModal({
  date,
  item,
  onClose,
}: {
  date: string;
  item?: Break | null;
  onClose: () => void;
}) {
  const { data } = useWorkspace();
  if (!data) return null;
  return <BreakEditor data={data} date={date} item={item ?? null} onClose={onClose} />;
}

function BreakEditor({
  data,
  date,
  item,
  onClose,
}: {
  data: WorkspaceData;
  date: string;
  item: Break | null;
  onClose: () => void;
}) {
  const zone = data.profile.zona_horaria;
  const extension = useExtension();
  const notify = useFeedback();
  const { runSteps, pending } = useCommandSequence();
  // An existing break keeps its own start day (an overnight one is listed on two days).
  const [day, setDay] = useState(() =>
    item ? DateTime.fromISO(item.inicio_en, { zone }).toISODate()! : date,
  );
  const [start, setStart] = useState(item ? formatTime(item.inicio_en, zone) : '');
  const [end, setEnd] = useState(item ? formatTime(item.fin_en, zone) : '');
  const [note, setNote] = useState(item?.nota ?? '');
  const [error, setError] = useState('');
  // The planner treats a running timer as ending now; fixed while the dialog is open.
  const [openedAt] = useState(() => Date.now());

  const inicio = typed(day, start, zone);
  let fin = typed(day, end, zone);
  // A break that ends "earlier" than it starts goes past midnight.
  if (inicio && fin && Date.parse(fin) <= Date.parse(inicio))
    fin = new Date(Date.parse(fin) + 24 * 3600 * 1000).toISOString();
  const others = (data.breaks ?? []).filter((other) => other.id !== item?.id);
  const clash =
    inicio && fin
      ? others.find(
          (other) =>
            Date.parse(other.inicio_en) < Date.parse(fin!) &&
            Date.parse(other.fin_en) > Date.parse(inicio),
        )
      : undefined;
  const plan: OverlapPlan | null =
    inicio && fin
      ? planBreak({
          pause: { start: Date.parse(inicio), end: Date.parse(fin) },
          entries: plannedEntries(data, (id) => extension.lockReason({ entryIds: [id] })),
          now: openedAt,
        })
      : null;
  const duration = inicio && fin ? (Date.parse(fin) - Date.parse(inicio)) / 1000 : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!inicio || !fin || !plan) return setError(tx('Indica la hora de inicio y de fin.'));
    if (clash)
      return setError(
        tx('Se solapa con otro descanso ({{0}}–{{1}}).', {
          0: formatTime(clash.inicio_en, zone),
          1: formatTime(clash.fin_en, zone),
        }),
      );
    if (!plan.ok) return setError(plan.reason);
    const steps: CommandStep[] = [
      ...plan.steps,
      {
        action: 'guardar_descanso',
        payload: {
          id: item?.id ?? crypto.randomUUID(),
          ...(item ? { version: item.version } : {}),
          inicio_en: inicio,
          fin_en: fin,
          nota: note.trim() || null,
        },
      },
    ];
    try {
      await runSteps(steps);
      notify(
        plan.affected.length
          ? `Descanso guardado. ${plan.affected.length === 1 ? tx('Se ajustó 1 parte') : tx('Se ajustaron {{0}} partes', { 0: plan.affected.length })}.`
          : tx('Descanso guardado.'),
      );
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudo guardar el descanso.'));
    }
  }

  async function remove() {
    if (!item) return;
    setError('');
    try {
      await runSteps([
        { action: 'eliminar_descanso', payload: { id: item.id, version: item.version } },
      ]);
      notify(tx('Descanso eliminado. Los partes recortados no se vuelven a unir.'));
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudo eliminar el descanso.'));
    }
  }

  const effects = plan?.ok ? describeAffected(plan) : [];
  return (
    <Modal
      open
      onClose={() => {
        if (!pending) onClose();
      }}
      title={item ? tx('Editar descanso') : tx('Nuevo descanso')}
      description={tx('Horas en {{0}}. Un descanso tiene prioridad: corta los partes que pise.', {
        0: zone,
      })}
    >
      <form className="page-stack" onSubmit={submit}>
        <div className="form-grid">
          <InputField
            label={tx('Día')}
            type="date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
            required
            disabled={pending}
          />
          <InputField
            label={tx('Nota (opcional)')}
            value={note}
            maxLength={200}
            onChange={(event) => setNote(event.target.value)}
            placeholder={tx('Comida, médico…')}
            disabled={pending}
          />
          <InputField
            label={tx('Inicio')}
            type="time"
            value={start}
            onChange={(event) => setStart(event.target.value)}
            required
            disabled={pending}
          />
          <InputField
            label={tx('Fin')}
            type="time"
            value={end}
            onChange={(event) => setEnd(event.target.value)}
            required
            disabled={pending}
          />
        </div>
        <Notice
          title={
            duration
              ? tx('Descanso de {{0}}', { 0: formatClock(duration) })
              : tx('Indica inicio y fin')
          }
        >
          {plan && !plan.ok ? (
            <span className="warning">{plan.reason}</span>
          ) : effects.length ? (
            <ul className="break-effects">
              {effects.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            tx('No pisa ningún parte.')
          )}
        </Notice>
        {error ? (
          <p role="alert" className="warning">
            {error}
          </p>
        ) : null}
        <div className="actions">
          {item ? (
            <Button variant="ghost" icon="trash" onClick={() => void remove()} disabled={pending}>
              {tx('Eliminar')}
            </Button>
          ) : null}
          <Button onClick={onClose} disabled={pending}>
            {tx('Cancelar')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={pending || !plan || !plan.ok || !!clash}
          >
            {pending ? tx('Guardando…') : tx('Guardar descanso')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
