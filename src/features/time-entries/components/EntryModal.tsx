import type { TimeEntry, WorkspaceData } from '../../../domain/models';
import { formatClock, roundDuration } from '../../../domain/time';
import { formatTaskName } from '../../../domain/taskAlias';
import { Modal } from '../../../shared/ui/Modal';
import { Button } from '../../../shared/ui/Button';
import { InputField, SelectField } from '../../../shared/ui/FormField';
import { Notice } from '../../../shared/ui/Panel';
import { useWorkspace } from '../../workspace/useWorkspace';
import { NO_TASK, useEntryEditor } from './useEntryEditor';
import { OdooLink } from '../../tasks/components/OdooLink';
import { localDateTimeToIso } from '../../../domain/time';
import { DayContextPanel, DayContextToggle } from '../../day-context/DayContextPanel';
import { dayContextSummary } from '../../day-context/dayContextSummary';
import { useDayContextVisibility } from '../../day-context/useDayContextVisibility';
import { describeAffected } from '../../../domain/overlap';
import { tx } from '../../../i18n/tx';

/** ISO instant of a date and time typed in the form; null while incomplete or invalid. */
function typedInstant(date: string, time: string, zone: string) {
  if (!date || !time) return null;
  try {
    return localDateTimeToIso(date, time, zone);
  } catch {
    return null;
  }
}

export type EntryModalProps = {
  open: boolean;
  onClose: () => void;
  entry?: TimeEntry | null;
  taskId?: string;
  date?: string;
};

export function EntryModal({ open, ...props }: EntryModalProps) {
  const { data } = useWorkspace();
  if (!open || !data) return null;
  return (
    <EntryEditor
      key={props.entry?.id ?? `new-${props.taskId ?? ''}-${props.date ?? ''}`}
      {...props}
      data={data}
    />
  );
}

function EntryEditor({
  data,
  entry,
  taskId,
  date,
  onClose,
}: Omit<EntryModalProps, 'open'> & { data: WorkspaceData }) {
  const editor = useEntryEditor({ data, entry, taskId, date, onClose });
  const dayPanel = useDayContextVisibility();
  const panelId = 'entry-day-context';
  const projects = data.projects.filter(
    (project) =>
      !project.eliminado_en &&
      editor.availableTasks.some((task) => task.proyecto_id === project.id),
  );
  return (
    <Modal
      open
      onClose={() => {
        if (!editor.pending) onClose();
      }}
      title={entry ? tx('Editar parte de horas') : tx('Nuevo parte manual')}
      description={tx(
        'Introduce horas exactas en {{0}}. El redondeo solo modifica la duración imputada.',
        { 0: editor.zone },
      )}
      aside={
        dayPanel.visible ? (
          <DayContextPanel
            id={panelId}
            data={data}
            date={editor.startDate}
            zone={editor.zone}
            excludeEntryId={entry?.id ?? null}
            draft={{
              start: typedInstant(editor.startDate, editor.startTime, editor.zone),
              end: typedInstant(editor.endDate, editor.endTime, editor.zone),
            }}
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
            : dayContextSummary(data, editor.startDate, editor.zone, entry?.id ?? null)
        }
      />
      {entry && !entry.fin_en ? (
        <Notice title={tx('Cronómetro activo')}>
          {tx('Detén el cronómetro antes de editar su intervalo.')}
        </Notice>
      ) : (
        <form className="page-stack" onSubmit={editor.submit}>
          <SelectField
            label={tx('Proyecto')}
            value={editor.projectId}
            onChange={(event) => editor.updateProject(event.target.value)}
            required
            disabled={editor.pending}
          >
            <option value={NO_TASK}>{tx('Sin tarea (la asignas después)')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.nombre}
                {project.archivado_en ? tx(' (archivado)') : ''}
                {project.origen === 'local' ? tx(' · Local') : ''}
              </option>
            ))}
          </SelectField>
          {editor.withoutTask ? (
            <p className="field__hint">
              {tx(
                'Se guarda sin tarea y no se enviará a Odoo hasta que le asignes una. Describe en qué has trabajado.',
              )}
            </p>
          ) : (
            <>
              <SelectField
                label={tx('Tarea')}
                value={editor.selectedTask}
                onChange={(event) => editor.setSelectedTask(event.target.value)}
                required
                disabled={editor.pending}
              >
                <option value="" disabled>
                  {tx('Selecciona una tarea')}
                </option>
                {editor.availableTasks
                  .filter((task) => task.proyecto_id === editor.projectId)
                  .map((task) => (
                    <option key={task.id} value={task.id}>
                      {formatTaskName(task)}
                      {task.odoo_id ? ` · ${task.odoo_id}` : ''}
                      {task.archivado_en ? tx(' (archivada)') : ''}
                      {task.origen === 'local' ? tx(' · Local') : ''}
                    </option>
                  ))}
              </SelectField>
              <OdooLink
                task={editor.availableTasks.find((task) => task.id === editor.selectedTask)}
              />
            </>
          )}
          <div className="form-grid">
            <InputField
              label={tx('Fecha de inicio')}
              type="date"
              value={editor.startDate}
              onChange={(event) => editor.updateStartDate(event.target.value)}
              required
              disabled={editor.pending}
            />
            <InputField
              label={tx('Fecha de fin')}
              type="date"
              value={editor.endDate}
              onChange={(event) => editor.setEndDate(event.target.value)}
              required
              disabled={editor.pending}
            />
            <InputField
              label={tx('Hora exacta de inicio')}
              type="time"
              step="1"
              value={editor.startTime}
              onChange={(event) => editor.setStartTime(event.target.value)}
              required
              disabled={editor.pending}
            />
            <InputField
              label={tx('Hora exacta de fin')}
              type="time"
              step="1"
              value={editor.endTime}
              onChange={(event) => editor.setEndTime(event.target.value)}
              required
              disabled={editor.pending}
            />
          </div>
          <InputField
            label={tx('Descripción')}
            value={editor.description}
            onChange={(event) => editor.setDescription(event.target.value)}
            placeholder={tx('¿En qué has trabajado?')}
            required={editor.withoutTask}
            disabled={editor.pending}
          />
          {editor.withoutTask ? null : (
            <div className="field">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={editor.imputedInOdoo}
                  onChange={(event) => editor.setImputedInOdoo(event.target.checked)}
                  disabled={editor.pending}
                />
                {tx('Ya imputado en Odoo')}
              </label>
              <span className="field__hint">
                {tx('Marca este parte cuando hayas registrado sus horas en Odoo.')}
              </span>
            </div>
          )}
          <Notice
            title={
              editor.interval
                ? tx('Duración redondeada a {{0}} minutos', { 0: editor.interval })
                : tx('Duración sin redondeo')
            }
          >
            {editor.duration !== null ? (
              <span className="mono">
                {tx('Real: {{0}} · Imputada:', { 0: formatClock(editor.duration) })}{' '}
                {formatClock(roundDuration(editor.duration, editor.interval))}
              </span>
            ) : (
              tx('El inicio y el fin se guardan exactamente como los introduces.')
            )}
            {entry ? (
              <p className="field__hint">
                {tx('Se conserva la regla de redondeo original del registro.')}
              </p>
            ) : null}
          </Notice>
          {editor.overlapPlan && !editor.overlapPlan.ok ? (
            <Notice title={tx('No se puede encajar este parte')}>
              {editor.overlapPlan.reason}
            </Notice>
          ) : editor.overlapPlan?.adjusted ? (
            <Notice title={tx('Se solapa con otros partes o descansos')}>
              <ul className="break-effects">
                {describeAffected(editor.overlapPlan).map((line) => (
                  <li key={line}>{line}</li>
                ))}
                {editor.overlapPlan.pieces.length === 1 && !editor.overlapPlan.affected.length ? (
                  <li>
                    {tx('Este parte se acortará para no pisar partes más cortos ni descansos.')}
                  </li>
                ) : null}
                {editor.overlapPlan.pieces.length > 1 ? (
                  <li>
                    {tx(
                      'Este parte se guardará en {{0}} tramos, alrededor de los descansos y partes más cortos.',
                      { 0: editor.overlapPlan.pieces.length },
                    )}
                  </li>
                ) : null}
              </ul>
              <p className="field__hint">
                {tx(
                  'La tarea más larga se divide y la más corta queda en medio; los descansos siempre tienen prioridad.',
                )}
              </p>
            </Notice>
          ) : null}
          {editor.targetZone ? (
            <label className="warning">
              <input
                type="checkbox"
                checked={editor.acceptZone}
                onChange={(event) => editor.setAcceptZone(event.target.checked)}
                disabled={editor.pending}
              />{' '}
              {tx(
                'Confirmo que el parte se trasladará a una jornada con zona {{0}}, conservando los instantes exactos.',
                { 0: editor.targetZone },
              )}
            </label>
          ) : null}
          {editor.error ? (
            <p role="alert" className="warning">
              {editor.error}
            </p>
          ) : null}
          {!editor.availableTasks.length && !editor.withoutTask ? (
            <p className="muted">
              {tx('Crea un proyecto y una tarea activos para registrar horas.')}
            </p>
          ) : null}
          <div className="actions">
            <Button onClick={onClose} disabled={editor.pending}>
              {tx('Cancelar')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={
                editor.pending ||
                (!editor.withoutTask && !editor.selectedTask) ||
                (!!editor.targetZone && !editor.acceptZone)
              }
            >
              {editor.pending ? tx('Guardando…') : tx('Guardar parte')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
