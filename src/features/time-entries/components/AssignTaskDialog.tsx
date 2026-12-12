import { useState } from 'react';
import type { FormEvent } from 'react';
import type { TimeEntry } from '../../../domain/models';
import { assignableTasks, assignTaskPayloads, mixedStores } from '../../../domain/entryTask';
import { formatClock } from '../../../domain/time';
import { Modal } from '../../../shared/ui/Modal';
import { Button } from '../../../shared/ui/Button';
import { SelectField } from '../../../shared/ui/FormField';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { useWorkspace } from '../../workspace/useWorkspace';
import { useCommandSequence } from '../../workspace/useCommandSequence';
import { formatTaskName } from '../../../domain/taskAlias';
import { tx } from '../../../i18n/tx';

/**
 * Assigns one task to one or more entries without task. Only tasks of the same store
 * (cloud or this browser) are offered: an entry does not move between stores.
 */
export function AssignTaskDialog({
  entries,
  onClose,
  onAssigned,
}: {
  entries: readonly TimeEntry[];
  onClose: () => void;
  onAssigned?: () => void;
}) {
  const { data } = useWorkspace();
  const notify = useFeedback();
  const sequence = useCommandSequence();
  const pending = entries.filter((entry) => entry.tarea_id === null && !entry.eliminado_en);
  const tasks = data ? assignableTasks(data, pending) : [];
  const projects = (data?.projects ?? []).filter((project) =>
    tasks.some((task) => task.proyecto_id === project.id),
  );
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [taskId, setTaskId] = useState(
    tasks.find((task) => task.proyecto_id === projects[0]?.id)?.id ?? '',
  );
  const [error, setError] = useState('');
  const seconds = pending.reduce(
    (total, entry) => total + (entry.fin_en ? (entry.duracion_real_segundos ?? 0) : 0),
    0,
  );
  const mixed = mixedStores(pending);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      if (mixed) throw new Error(tx('Asigna por separado los partes locales y los de la nube.'));
      if (!taskId) throw new Error(tx('Selecciona una tarea.'));
      const steps = assignTaskPayloads(pending, taskId).map((payload) => ({
        action: 'editar_parte' as const,
        payload,
      }));
      if (!steps.length) throw new Error(tx('Estos partes ya tienen tarea.'));
      await sequence.runSteps(steps);
      const title = tasks.find((task) => task.id === taskId)?.titulo ?? '';
      notify(
        steps.length === 1
          ? tx('Parte asignado a {{0}}.', { 0: title })
          : tx('{{0}} partes asignados a {{1}}.', { 0: steps.length, 1: title }),
      );
      onAssigned?.();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudo asignar la tarea.'));
    }
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!sequence.pending) onClose();
      }}
      title={tx('Asignar tarea')}
      description={
        pending.length === 1
          ? tx('Elige la tarea de este parte. Después podrás enviarlo a Odoo.')
          : tx('Elige la tarea de estos {{0}} partes ({{1}}). Después podrás enviarlos a Odoo.', {
              0: pending.length,
              1: formatClock(seconds),
            })
      }
    >
      <form className="page-stack" onSubmit={submit}>
        {pending.length === 1 && pending[0]!.descripcion ? (
          <p className="muted">{pending[0]!.descripcion}</p>
        ) : null}
        <SelectField
          label={tx('Proyecto')}
          value={projectId}
          required
          disabled={sequence.pending}
          onChange={(event) => {
            setProjectId(event.target.value);
            setTaskId(tasks.find((task) => task.proyecto_id === event.target.value)?.id ?? '');
          }}
        >
          <option value="" disabled>
            {tx('Selecciona un proyecto')}
          </option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.nombre}
              {project.origen === 'local' ? tx(' · Local') : ''}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={tx('Tarea')}
          value={taskId}
          required
          disabled={sequence.pending}
          onChange={(event) => setTaskId(event.target.value)}
        >
          <option value="" disabled>
            {tx('Selecciona una tarea')}
          </option>
          {tasks
            .filter((task) => task.proyecto_id === projectId)
            .map((task) => (
              <option key={task.id} value={task.id}>
                {formatTaskName(task)}
                {task.odoo_id ? ` · ${task.odoo_id}` : ''}
              </option>
            ))}
        </SelectField>
        {!tasks.length ? (
          <p className="muted">
            {tx('No hay tareas activas donde guardar estos partes. Crea la tarea y vuelve aquí.')}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="warning">
            {error}
          </p>
        ) : null}
        <div className="actions">
          <Button onClick={onClose} disabled={sequence.pending}>
            {tx('Cancelar')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={sequence.pending || !taskId || mixed || !pending.length}
          >
            {sequence.pending ? tx('Guardando…') : tx('Asignar tarea')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
