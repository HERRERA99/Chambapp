import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Project, Task } from '../../../domain/models';
import { normalizeOdooId, normalizeOdooUrl } from '../../../domain/odoo';
import { MAX_TASK_ALIAS_LENGTH, normalizeTaskAlias } from '../../../domain/taskAlias';
import { Button } from '../../../shared/ui/Button';
import { InputField, SelectField } from '../../../shared/ui/FormField';
import { Modal } from '../../../shared/ui/Modal';
import { MarkdownField } from '../../../shared/ui/MarkdownField';
import { MAX_TASK_DESCRIPTION_LENGTH, cleanTaskDescription } from '../../../domain/taskDescription';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { useCommand } from '../../workspace/useCommand';
import { useExtension } from '../../extension/useExtension';
import { taskStatusLabels } from '../taskLabels';
import { tx } from '../../../i18n/tx';

export function TaskForm({
  task,
  projects,
  projectId,
  onClose,
}: {
  task?: Task;
  projects: Project[];
  projectId?: string | null;
  onClose: () => void;
}) {
  const { run, pending } = useCommand();
  const notify = useFeedback();
  const extension = useExtension();
  const available = projects.filter(
    (project) =>
      !project.eliminado_en && (!project.archivado_en || project.id === task?.proyecto_id),
  );
  const [project, setProject] = useState(
    task?.proyecto_id ??
      available.find((item) => item.id === projectId)?.id ??
      available[0]?.id ??
      '',
  );
  const [title, setTitle] = useState(task?.titulo ?? '');
  const [alias, setAlias] = useState(task?.alias ?? '');
  const [description, setDescription] = useState(task?.descripcion ?? '');
  const [odooId, setOdooId] = useState(task?.odoo_id ?? '');
  const [odooUrl, setOdooUrl] = useState(task?.odoo_url ?? '');
  const [status, setStatus] = useState<Task['estado']>(task?.estado ?? 'pendiente');
  const [estimate, setEstimate] = useState(
    task?.estimacion_minutos != null ? String(task.estimacion_minutos / 60) : '',
  );
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const locked = task ? extension.lockReason({ taskIds: [task.id] }) : null;
    if (locked) {
      setError(locked);
      return;
    }
    const minutes = estimate === '' ? null : Math.round(Number(estimate) * 60);
    if (!title.trim() || !project) {
      setError(tx('Selecciona un proyecto y escribe el nombre de la tarea.'));
      return;
    }
    if (minutes !== null && (!Number.isFinite(minutes) || minutes < 0)) {
      setError(tx('La estimación debe ser igual o mayor que cero.'));
      return;
    }
    try {
      await run(task ? 'editar_tarea' : 'crear_tarea', {
        ...(task ? { id: task.id, version: task.version } : {}),
        proyecto_id: project,
        titulo: title.trim(),
        alias: normalizeTaskAlias(alias),
        descripcion: cleanTaskDescription(description),
        odoo_id: normalizeOdooId(odooId),
        odoo_url: normalizeOdooUrl(odooUrl),
        estado: status,
        estimacion_minutos: minutes,
      });
      notify(task ? tx('Tarea actualizada.') : tx('Tarea creada.'));
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudo guardar la tarea.'));
    }
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!pending) onClose();
      }}
      title={task ? tx('Editar o mover tarea') : tx('Nueva tarea')}
    >
      <form className="page-stack" onSubmit={submit}>
        <InputField
          label={tx('Nombre de la tarea')}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={300}
          required
          disabled={pending}
        />
        <InputField
          label={tx('Alias personal (opcional)')}
          value={alias}
          onChange={(event) => setAlias(event.target.value)}
          placeholder={tx('Nombre propio, p. ej. «lo del login»')}
          hint={tx('Solo para ti en Chambapp; nunca se envía a Odoo.')}
          maxLength={MAX_TASK_ALIAS_LENGTH}
          disabled={pending}
        />
        <SelectField
          label={tx('Proyecto')}
          value={project}
          onChange={(event) => setProject(event.target.value)}
          required
          disabled={pending}
          hint={
            task
              ? tx(
                  'Cambiar el proyecto también mueve la atribución de todas las horas históricas de esta tarea.',
                )
              : undefined
          }
        >
          <option value="" disabled>
            {tx('Selecciona un proyecto')}
          </option>
          {available.map((item) => (
            <option key={item.id} value={item.id}>
              {item.nombre}
              {item.archivado_en ? tx(' (archivado)') : ''}
              {item.origen === 'local' ? tx(' · Local') : ''}
            </option>
          ))}
        </SelectField>
        <MarkdownField
          label={tx('Descripción')}
          value={description}
          onChange={setDescription}
          maxLength={MAX_TASK_DESCRIPTION_LENGTH}
          placeholder={tx('Qué hay que hacer, criterios, enlaces… (admite Markdown)')}
          disabled={pending}
        />
        <div className="form-grid">
          <InputField
            label={tx('ID de Odoo (opcional)')}
            value={odooId}
            onChange={(event) => setOdooId(event.target.value)}
            onBlur={() => setOdooId(odooId.trim().toUpperCase())}
            placeholder={tx('T443212')}
            hint={tx('T seguida de números. Puedes dejarlo vacío.')}
            maxLength={64}
            autoCapitalize="characters"
            spellCheck={false}
            disabled={pending}
          />
          <InputField
            label={tx('Enlace a la tarea de Odoo (opcional)')}
            type="url"
            value={odooUrl}
            onChange={(event) => setOdooUrl(event.target.value)}
            placeholder="https://odoo.example.com/…"
            hint={tx('Se mostrará también en sus partes de horas.')}
            maxLength={2048}
            spellCheck={false}
            disabled={pending}
          />
        </div>
        <div className="form-grid">
          <InputField
            label={tx('Estimación (horas)')}
            type="number"
            min="0"
            step="any"
            value={estimate}
            onChange={(event) => setEstimate(event.target.value)}
            disabled={pending}
          />
          <SelectField
            label={tx('Estado')}
            value={status}
            onChange={(event) => setStatus(event.target.value as Task['estado'])}
            disabled={pending}
          >
            {Object.entries(taskStatusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
        {task && project !== task.proyecto_id ? (
          <p className="warning">
            {tx('Al guardar, todas las horas registradas se asociarán al nuevo proyecto.')}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="warning">
            {error}
          </p>
        ) : null}
        <div className="actions">
          <Button onClick={onClose} disabled={pending}>
            {tx('Cancelar')}
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !project}>
            {pending ? tx('Guardando…') : tx('Guardar tarea')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
