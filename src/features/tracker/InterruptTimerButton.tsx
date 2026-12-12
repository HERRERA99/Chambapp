import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, IconButton } from '../../shared/ui/Button';
import { Modal } from '../../shared/ui/Modal';
import { InputField, SelectField } from '../../shared/ui/FormField';
import { useWorkspace } from '../workspace/useWorkspace';
import { useTracker } from './useTracker';
import { startableTasks } from './startableTasks';
import { tx } from '../../i18n/tx';
import { translateError } from '../../i18n/errors';

/**
 * «Me interrumpen»: closes the running task as an entry and starts the timer on the
 * task of the interruption. «Volver a …» (TimerDisplay) resumes the previous one.
 */
export function InterruptTimerButton({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const tracker = useTracker();
  const disabled = tracker.busy || tracker.pending || !tracker.active;
  return (
    <>
      {compact ? (
        <IconButton
          icon="zap"
          label={tx('Me interrumpen')}
          disabled={disabled}
          onClick={() => setOpen(true)}
        />
      ) : (
        <Button icon="zap" disabled={disabled} onClick={() => setOpen(true)}>
          {tx('Me interrumpen')}
        </Button>
      )}
      {open ? <InterruptForm onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function InterruptForm({ onClose }: { onClose: () => void }) {
  const { data } = useWorkspace();
  const tracker = useTracker();
  const current = tracker.active?.tarea_id ?? null;
  const currentTask = data!.tasks.find((task) => task.id === current);
  const tasks = startableTasks(data!).filter((task) => task.id !== current);
  const [selected, setSelected] = useState(tasks[0]?.id ?? '');
  const [description, setDescription] = useState(() => tx('Interrupción'));
  const [error, setError] = useState('');
  const busy = tracker.busy || tracker.pending;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError('');
    try {
      if (!tasks.some((task) => task.id === selected))
        throw new Error(tx('Elige la tarea de la interrupción.'));
      await tracker.interrupt(selected, description.trim() || null);
      onClose();
    } catch (cause) {
      setError(translateError(cause));
    }
  }

  return (
    <Modal
      open
      title={tx('Me interrumpen')}
      description={tx(
        'Se guarda lo que llevas de «{{0}}» y el cronómetro sigue con la interrupción. Al acabar, vuelves con un clic.',
        { 0: currentTask?.titulo ?? tx('Tarea') },
      )}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form className="page-stack" onSubmit={submit}>
        <SelectField
          label={tx('Tarea de la interrupción')}
          value={selected}
          disabled={busy}
          required
          onChange={(event) => setSelected(event.target.value)}
        >
          {tasks.map((task) => (
            <option key={task.id} value={task.id}>
              {data!.projects.find((project) => project.id === task.proyecto_id)?.nombre} ·{' '}
              {task.titulo}
              {task.origen === 'local' ? tx(' · Local') : ''}
            </option>
          ))}
        </SelectField>
        {!tasks.length ? (
          <p className="warning" role="status">
            {tx('No hay otra tarea activa. Crea o reabre una para registrar la interrupción.')}
          </p>
        ) : null}
        <InputField
          label={tx('Descripción')}
          value={description}
          disabled={busy}
          hint={tx('Así reconocerás la interrupción luego en el día.')}
          onChange={(event) => setDescription(event.target.value)}
        />
        {error ? (
          <p role="alert" className="warning">
            {error}
          </p>
        ) : null}
        <div className="actions">
          <Button disabled={busy} onClick={onClose}>
            {tx('Cancelar')}
          </Button>
          <Button type="submit" variant="primary" icon="zap" disabled={busy || !selected}>
            {busy ? tx('Guardando…') : tx('Empezar interrupción')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
