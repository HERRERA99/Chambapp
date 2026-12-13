import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Project, Task } from '../../../domain/models';
import { normalizeOdooId, normalizeOdooUrl } from '../../../domain/odoo';
import { MAX_TASK_ALIAS_LENGTH, normalizeTaskAlias } from '../../../domain/taskAlias';
import { Button } from '../../../shared/ui/Button';
import { InputField, SelectField } from '../../../shared/ui/FormField';
import { SegmentedControl } from '../../../shared/ui/SegmentedControl';
import {
  MAX_ASSIGNEES,
  MAX_PERSON_NAME,
  cleanPersonName,
  parseAssignees,
} from '../../../domain/taskOwner';
import { useTracker } from '../../tracker/useTracker';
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
  people = [],
  onClose,
}: {
  task?: Task;
  projects: Project[];
  projectId?: string | null;
  /** Names already used as owners or assignees, suggested in the owner field. */
  people?: readonly string[];
  onClose: () => void;
}) {
  const { run, pending } = useCommand();
  const tracker = useTracker();
  // The task can be edited while its timer runs; it only cannot be completed then.
  const running = !!task && tracker.active?.tarea_id === task.id;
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
  const [owner, setOwner] = useState<'mia' | 'otra'>(task?.responsable ? 'otra' : 'mia');
  const [ownerName, setOwnerName] = useState(task?.responsable ?? '');
  const [assignees, setAssignees] = useState((task?.asignados ?? []).join(', '));
  const [error, setError] = useState('');
  const suggestions = [
    ...new Set([...(task?.asignados ?? []), ...people].map(cleanPersonName).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, 'es'));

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
    const responsable = owner === 'otra' ? cleanPersonName(ownerName) : '';
    if (owner === 'otra' && !responsable) {
      setError(tx('Escribe de quién es la tarea.'));
      return;
    }
    const assigned = parseAssignees(assignees);
    if (
      responsable.length > MAX_PERSON_NAME ||
      assigned.length > MAX_ASSIGNEES ||
      assigned.some((name) => name.length > MAX_PERSON_NAME)
    ) {
      setError(
        tx('Hasta {{0}} asignados, de {{1}} caracteres como mucho cada nombre.', {
          0: MAX_ASSIGNEES,
          1: MAX_PERSON_NAME,
        }),
      );
      return;
    }
    if (running && status === 'completada') {
      setError(tx('Detén el cronómetro antes de completar la tarea.'));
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
        responsable: responsable || null,
        asignados: assigned,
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
              <option key={value} value={value} disabled={running && value === 'completada'}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="task-owner-fields">
          <div className="field">
            <span className="field__label">{tx('¿De quién es la tarea?')}</span>
            <SegmentedControl
              label={tx('¿De quién es la tarea?')}
              options={[
                { value: 'mia', label: tx('Mía') },
                { value: 'otra', label: tx('De otra persona') },
              ]}
              value={owner}
              onChange={setOwner}
            />
            <span className="field__hint">
              {owner === 'mia'
                ? tx('Aparece en «Mis tareas».')
                : tx('Imputas horas en una tarea ajena: aparece en «De otros».')}
            </span>
          </div>
          {owner === 'otra' ? (
            <InputField
              label={tx('Responsable')}
              value={ownerName}
              onChange={(event) => setOwnerName(event.target.value)}
              list="task-people"
              placeholder={tx('Nombre de la persona')}
              maxLength={MAX_PERSON_NAME}
              autoComplete="off"
              required
              disabled={pending}
            />
          ) : null}
          <InputField
            label={tx('Asignados en Odoo')}
            value={assignees}
            onChange={(event) => setAssignees(event.target.value)}
            list="task-people"
            placeholder={tx('Ana García, Luis Pérez')}
            hint={tx('Separados por comas. La extensión los rellena al importar desde Odoo.')}
            autoComplete="off"
            disabled={pending}
          />
          <datalist id="task-people">
            {suggestions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        {running ? (
          <p className="field__hint">
            {tx(
              'El cronómetro de esta tarea está en marcha: puedes editarla o moverla, pero no completarla hasta detenerlo.',
            )}
          </p>
        ) : null}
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
