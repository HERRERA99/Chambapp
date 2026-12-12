import { useState } from 'react';
import type { FormEvent } from 'react';
import { DateTime } from 'luxon';
import { Button } from '../../shared/ui/Button';
import { Modal } from '../../shared/ui/Modal';
import { InputField, SelectField } from '../../shared/ui/FormField';
import { SegmentedControl } from '../../shared/ui/SegmentedControl';
import { formatTime, localDateTimeToIso } from '../../domain/time';
import { useWorkspace } from '../workspace/useWorkspace';
import { useTracker } from './useTracker';

import { DayContextPanel, DayContextToggle } from '../day-context/DayContextPanel';
import { dayContextSummary } from '../day-context/dayContextSummary';
import { useDayContextVisibility } from '../day-context/useDayContextVisibility';
import { tx } from '../../i18n/tx';
import { formatDate } from '../../i18n/format';
import { translateError } from '../../i18n/errors';

type When = 'now' | 'other';

export function StartTimerButton({
  taskId,
  disabled = false,
  label = 'Iniciar a otra hora',
  defaultWhen = 'other',
  variant = 'secondary',
  className,
}: {
  taskId?: string;
  disabled?: boolean;
  label?: string;
  /** Option preselected in the popup: start right now or at another time. */
  defaultWhen?: When;
  variant?: 'primary' | 'secondary';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const tracker = useTracker();
  return (
    <>
      <Button
        icon={defaultWhen === 'now' ? 'play' : 'clock'}
        variant={variant}
        className={className}
        disabled={disabled || tracker.busy || tracker.pending || !!tracker.active}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open ? (
        <StartTimerForm taskId={taskId} defaultWhen={defaultWhen} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function StartTimerForm({
  taskId,
  defaultWhen,
  onClose,
}: {
  taskId?: string;
  defaultWhen: When;
  onClose: () => void;
}) {
  const { data } = useWorkspace();
  const tracker = useTracker();
  const zone = data!.profile.zona_horaria;
  const [now] = useState(() =>
    DateTime.fromISO(data!.serverTime)
      .plus({ milliseconds: Date.now() - data!.receivedAt })
      .setZone(zone),
  );
  const tasks = data!.tasks.filter(
    (task) =>
      !task.eliminado_en &&
      !task.archivado_en &&
      task.estado !== 'completada' &&
      data!.projects.some(
        (project) =>
          project.id === task.proyecto_id && !project.archivado_en && !project.eliminado_en,
      ),
  );
  // '' starts the timer without task (it needs a description; the task is assigned later).
  const [selected, setSelected] = useState(taskId ?? tasks[0]?.id ?? '');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(now.toISODate()!);
  const [time, setTime] = useState(now.toFormat('HH:mm:ss'));
  const [lastEnd, setLastEnd] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [when, setWhen] = useState<When>(defaultWhen);
  const last = data!.entries
    .filter((entry) => entry.fin_en && !entry.eliminado_en)
    .sort((a, b) => Date.parse(b.fin_en!) - Date.parse(a.fin_en!))[0];
  const busy = tracker.busy || tracker.pending;
  const selectedTask = tasks.find((task) => task.id === selected);
  const dayPanel = useDayContextVisibility();
  const panelId = 'timer-day-context';
  // The instant the new timer would start, for the day panel (null while invalid).
  let draftStart: string | null = now.toISO();
  if (when === 'other') {
    try {
      draftStart = lastEnd ?? localDateTimeToIso(date, time, zone);
    } catch {
      draftStart = null;
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError('');
    try {
      if (selected && !selectedTask)
        throw new Error(tx('Selecciona una tarea activa para iniciar el parte.'));
      if (!selected && !description.trim())
        throw new Error(
          tx('Describe en qué has trabajado: un parte sin tarea necesita descripción.'),
        );
      const taskOrNone = selected || null;
      if (when === 'now') await tracker.start(taskOrNone, undefined, description);
      else
        await tracker.start(
          taskOrNone,
          lastEnd ?? localDateTimeToIso(date, time, zone),
          description,
        );
      onClose();
    } catch (cause) {
      setError(translateError(cause));
    }
  }
  return (
    <Modal
      open
      title={tx('Iniciar cronómetro')}
      description={
        when === 'now'
          ? tx('El parte empieza en este momento.')
          : tx('Elige la hora exacta de inicio en {{0}}.', { 0: zone })
      }
      onClose={() => {
        if (!busy) onClose();
      }}
      aside={
        dayPanel.visible ? (
          <DayContextPanel
            id={panelId}
            data={data!}
            date={when === 'other' ? date : now.toISODate()!}
            zone={zone}
            draft={{ start: draftStart, end: null }}
          />
        ) : null
      }
    >
      <DayContextToggle
        visible={dayPanel.visible}
        onToggle={dayPanel.toggle}
        controls={panelId}
        summary={
          dayPanel.visible
            ? null
            : dayContextSummary(data!, when === 'other' ? date : now.toISODate()!, zone)
        }
      />
      <form className="page-stack" onSubmit={submit}>
        <SelectField
          label={tx('Tarea')}
          value={selected}
          disabled={busy || !!taskId}
          onChange={(event) => setSelected(event.target.value)}
        >
          {taskId ? null : <option value="">{tx('Sin tarea (la asignas después)')}</option>}
          {tasks.map((task) => (
            <option key={task.id} value={task.id}>
              {data!.projects.find((project) => project.id === task.proyecto_id)?.nombre} ·{' '}
              {task.titulo}
              {task.origen === 'local' ? tx(' · Local') : ''}
            </option>
          ))}
        </SelectField>
        {selected ? null : (
          <InputField
            label={tx('Descripción')}
            value={description}
            required
            disabled={busy}
            placeholder={tx('¿En qué has trabajado?')}
            hint={tx('Sin tarea no se enviará a Odoo hasta que le asignes una.')}
            onChange={(event) => setDescription(event.target.value)}
          />
        )}
        <SegmentedControl<When>
          label={tx('Cuándo empieza')}
          value={when}
          onChange={setWhen}
          options={[
            { value: 'now', label: `Ahora mismo (${now.toFormat('HH:mm')})` },
            { value: 'other', label: tx('Otra hora') },
          ]}
        />
        {when === 'other' ? (
          <>
            <div className="form-grid">
              <InputField
                label={tx('Fecha de inicio')}
                type="date"
                required
                value={date}
                max={now.toISODate()!}
                disabled={busy}
                onChange={(event) => {
                  setDate(event.target.value);
                  setLastEnd(null);
                }}
              />
              <InputField
                label={tx('Hora de inicio')}
                type="time"
                step="1"
                required
                value={time}
                disabled={busy}
                onChange={(event) => {
                  setTime(event.target.value);
                  setLastEnd(null);
                }}
              />
            </div>
            <Button
              icon="clock"
              disabled={busy || !last}
              onClick={() => {
                const end = DateTime.fromISO(last!.fin_en!, { zone });
                setDate(end.toISODate()!);
                setTime(end.toFormat('HH:mm:ss'));
                setLastEnd(last!.fin_en!);
              }}
            >
              {tx('Usar fin del último parte')}
            </Button>
            {last ? (
              <p className="field__hint">
                {tx('Último fin: {{0}} · {{1}}', {
                  0: formatDate(last.fin_en!, zone),
                  1: formatTime(last.fin_en!, zone),
                })}
              </p>
            ) : (
              <p className="field__hint">{tx('Todavía no hay partes finalizados.')}</p>
            )}
          </>
        ) : null}
        {error ? (
          <p role="alert" className="warning">
            {error}
          </p>
        ) : null}
        <div className="actions">
          <Button disabled={busy} onClick={onClose}>
            {tx('Cancelar')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || (selected ? !selectedTask : !description.trim())}
          >
            {busy ? tx('Guardando…') : when === 'now' ? tx('Iniciar ahora') : tx('Iniciar parte')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
