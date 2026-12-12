import { useState } from 'react';
import type { FormEvent } from 'react';
import { DateTime } from 'luxon';
import type { TimeEntry, WorkspaceData } from '../../../domain/models';
import { formatClock, formatTime } from '../../../domain/time';
import {
  cutFromClock,
  cutFromDuration,
  parseSplitMinutes,
  planSplit,
  splitBlocked,
} from '../../../domain/split';
import { Modal } from '../../../shared/ui/Modal';
import { Button } from '../../../shared/ui/Button';
import { InputField, SelectField } from '../../../shared/ui/FormField';
import { Notice } from '../../../shared/ui/Panel';
import { SegmentedControl } from '../../../shared/ui/SegmentedControl';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { useWorkspace } from '../../workspace/useWorkspace';
import { useCommandSequence } from '../../workspace/useCommandSequence';
import { useExtension } from '../../extension/useExtension';
import { plannedEntries } from '../overlapPlanning';
import { tx } from '../../../i18n/tx';
import { translateError } from '../../../i18n/errors';

type CutMode = 'time' | 'duration';
/** Value of the task select that leaves the second piece without task. */
const NO_TASK = 'sin-tarea';

/** Splits a finished entry in two: the first piece keeps it, the second is a new entry. */
export function SplitEntryModal({ entry, onClose }: { entry: TimeEntry; onClose: () => void }) {
  const { data } = useWorkspace();
  if (!data) return null;
  return <SplitEntryForm key={entry.id} entry={entry} data={data} onClose={onClose} />;
}

function SplitEntryForm({
  entry,
  data,
  onClose,
}: {
  entry: TimeEntry;
  data: WorkspaceData;
  onClose: () => void;
}) {
  const sequence = useCommandSequence();
  const extension = useExtension();
  const notify = useFeedback();
  const zone = entry.zona_horaria;
  const start = Date.parse(entry.inicio_en);
  const end = entry.fin_en ? Date.parse(entry.fin_en) : start;
  const middle = start + Math.floor((end - start) / 2 / 60_000) * 60_000;
  const projects = new Map(data.projects.map((project) => [project.id, project]));
  const tasks = data.tasks.filter(
    (task) =>
      !task.eliminado_en &&
      !task.archivado_en &&
      !!projects.get(task.proyecto_id) &&
      !projects.get(task.proyecto_id)!.archivado_en &&
      !projects.get(task.proyecto_id)!.eliminado_en,
  );
  const ownTask = data.tasks.find((task) => task.id === entry.tarea_id);
  const [mode, setMode] = useState<CutMode>('time');
  const [time, setTime] = useState(() =>
    DateTime.fromMillis(middle, { zone }).toFormat('HH:mm:ss'),
  );
  const [duration, setDuration] = useState(() => String(Math.round((middle - start) / 60_000)));
  const [taskId, setTaskId] = useState(() =>
    entry.tarea_id === null
      ? NO_TASK
      : tasks.some((task) => task.id === entry.tarea_id)
        ? entry.tarea_id
        : (tasks[0]?.id ?? NO_TASK),
  );
  const [description, setDescription] = useState(entry.descripcion ?? '');
  const [error, setError] = useState('');
  const planned = plannedEntries(data, (id) => extension.lockReason({ entryIds: [id] })).find(
    (item) => item.id === entry.id,
  );
  const blocked = planned ? splitBlocked(planned)?.reason : tx('Parte no disponible.');

  let cut: number | null = null;
  let cutError = '';
  try {
    cut =
      mode === 'time'
        ? cutFromClock(entry, time, zone)
        : cutFromDuration(entry, parseSplitMinutes(duration));
  } catch (cause) {
    cutError = translateError(cause);
  }
  const plan = planned
    ? planSplit({
        entry: planned,
        cut,
        second: {
          tarea_id: taskId === NO_TASK ? null : taskId,
          descripcion: description.trim() || null,
          archived: taskId !== NO_TASK && !tasks.some((task) => task.id === taskId),
        },
      })
    : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sequence.pending) return;
    setError('');
    try {
      if (cutError) throw new Error(cutError);
      if (!plan) throw new Error(tx('Parte no disponible.'));
      if (!plan.ok) throw new Error(plan.reason);
      await sequence.runSteps(plan.steps);
      notify(tx('Parte dividido en dos.'));
      onClose();
    } catch (cause) {
      setError(translateError(cause));
    }
  }

  return (
    <Modal
      open
      title={tx('Dividir parte')}
      description={tx('{{0}} · de {{1}} a {{2}}', {
        0:
          entry.tarea_id === null
            ? tx('Sin tarea')
            : (ownTask?.titulo ?? tx('Tarea no disponible')),
        1: formatTime(entry.inicio_en, zone),
        2: entry.fin_en ? formatTime(entry.fin_en, zone) : tx('En curso'),
      })}
      onClose={() => {
        if (!sequence.pending) onClose();
      }}
    >
      {blocked ? (
        <div className="page-stack">
          <Notice title={tx('Este parte no se puede dividir')} icon="lock">
            <p>{tx(blocked)}</p>
          </Notice>
          <div className="actions">
            <Button onClick={onClose}>{tx('Cerrar')}</Button>
          </div>
        </div>
      ) : (
        <form className="page-stack" onSubmit={submit}>
          <SegmentedControl<CutMode>
            label={tx('Dónde cortar')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'time', label: tx('Hora de corte') },
              { value: 'duration', label: tx('Duración del primer tramo') },
            ]}
          />
          {mode === 'time' ? (
            <InputField
              label={tx('Hora de corte')}
              type="time"
              step="1"
              required
              value={time}
              disabled={sequence.pending}
              hint={tx('Zona horaria del parte: {{0}}.', { 0: zone })}
              onChange={(event) => setTime(event.target.value)}
            />
          ) : (
            <InputField
              label={tx('Duración del primer tramo')}
              inputMode="numeric"
              required
              value={duration}
              placeholder={tx('90 o 1:30')}
              disabled={sequence.pending}
              hint={tx('Minutos, o horas y minutos (1:30).')}
              onChange={(event) => setDuration(event.target.value)}
            />
          )}
          {plan?.ok ? (
            <p className="field__hint" role="status">
              {tx('Primer tramo: {{0}} – {{1}} ({{2}}) · Segundo tramo: {{3}} – {{4}} ({{5}})', {
                0: formatTime(entry.inicio_en, zone),
                1: formatTime(new Date(plan.first.end).toISOString(), zone),
                2: formatClock((plan.first.end - plan.first.start) / 1000),
                3: formatTime(new Date(plan.second.start).toISOString(), zone),
                4: entry.fin_en ? formatTime(entry.fin_en, zone) : '',
                5: formatClock((plan.second.end - plan.second.start) / 1000),
              })}
            </p>
          ) : null}
          <SelectField
            label={tx('Tarea del segundo tramo')}
            value={taskId}
            required
            disabled={sequence.pending}
            onChange={(event) => setTaskId(event.target.value)}
          >
            <option value={NO_TASK}>{tx('Sin tarea (la asignas después)')}</option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {projects.get(task.proyecto_id)?.nombre} · {task.titulo}
                {task.origen === 'local' ? tx(' · Local') : ''}
              </option>
            ))}
          </SelectField>
          <InputField
            label={tx('Descripción del segundo tramo')}
            value={description}
            required={taskId === NO_TASK}
            hint={
              taskId === NO_TASK
                ? tx('Sin tarea no se enviará a Odoo hasta que le asignes una.')
                : undefined
            }
            placeholder={tx('¿En qué has trabajado?')}
            disabled={sequence.pending}
            onChange={(event) => setDescription(event.target.value)}
          />
          {error || cutError || (plan && !plan.ok) ? (
            <p role="alert" className="warning">
              {error || cutError || (plan && !plan.ok ? tx(plan.reason) : '')}
            </p>
          ) : null}
          <div className="actions">
            <Button disabled={sequence.pending} onClick={onClose}>
              {tx('Cancelar')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              icon="scissors"
              disabled={sequence.pending || !plan?.ok || !!cutError}
            >
              {sequence.pending ? tx('Guardando…') : tx('Dividir parte')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
