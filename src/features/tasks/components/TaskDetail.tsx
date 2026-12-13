import { OdooEntryStatus } from '../../time-entries/components/OdooEntryStatus';
import { StartTimerButton } from '../../tracker/StartTimerButton';
import { useState } from 'react';
import type { Project, Task, TimeEntry } from '../../../domain/models';
import { formatDuration, formatTime, formatClock } from '../../../domain/time';
import { Panel, Badge, Progress } from '../../../shared/ui/Panel';
import { OriginBadge } from '../../local/OriginBadge';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { useCommand } from '../../workspace/useCommand';
import { useExtension } from '../../extension/useExtension';
import { useTracker } from '../../tracker/useTracker';
import { entryTotals } from '../../time-entries/entryTotals';
import { EntryModal } from '../../time-entries/components/EntryModal';
import { TaskForm } from './TaskForm';
import { TaskEntries } from './TaskEntries';
import { TemporaryNotes } from './TemporaryNotes';
import { useWorkspace } from '../../workspace/useWorkspace';
import { OdooLink } from './OdooLink';
import { taskStatusLabels } from '../taskLabels';
import { tx } from '../../../i18n/tx';
import { TaskDescription } from './TaskDescription';
import { TaskAnalyticAccount } from './TaskAnalyticAccount';
import { TaskAliasEditor } from './TaskAliasEditor';
import { knownPeople } from '../../../domain/taskOwner';

export function TaskDetail({
  task,
  projects,
  entries,
}: {
  task: Task;
  projects: Project[];
  entries: TimeEntry[];
}) {
  const { run, pending } = useCommand();
  const { data } = useWorkspace();
  const zone = data?.profile.zona_horaria ?? 'Europe/Madrid';
  const extension = useExtension();
  const sending = extension.lockReason({ taskIds: [task.id] });
  const tracker = useTracker();
  const notify = useFeedback();
  const [editing, setEditing] = useState<Task | null>(null);
  const [entryForm, setEntryForm] = useState<TimeEntry | 'new' | null>(null);
  const [confirmation, setConfirmation] = useState<{
    kind: 'archive' | 'delete';
    task: Task;
  } | null>(null);
  const [error, setError] = useState('');
  const project = projects.find((item) => item.id === task.proyecto_id);
  const totals = entryTotals(entries);
  const estimate = (task.estimacion_minutos ?? 0) * 60;
  const progress = estimate > 0 ? (totals.logged / estimate) * 100 : 0;
  const active = tracker.active?.tarea_id === task.id ? tracker.active : null;
  const blocked = !!task.archivado_en || !!project?.archivado_en;
  const busy = pending || tracker.busy || tracker.pending;

  async function updateStatus(estado: Task['estado']) {
    setError('');
    const locked = extension.lockReason({ taskIds: [task.id] });
    if (locked) {
      setError(locked);
      return;
    }
    try {
      await run('editar_tarea', { id: task.id, version: task.version, estado });
      notify(
        estado === 'completada'
          ? tx('Tarea completada.')
          : estado === 'en_curso'
            ? tx('Tarea en curso.')
            : tx('Tarea reabierta.'),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudo actualizar el estado.'));
    }
  }

  async function controlTimer() {
    setError('');
    try {
      if (active) await tracker.stop();
      else await tracker.start(task.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudo actualizar el cronómetro.'));
    }
  }

  async function confirm() {
    if (!confirmation) return;
    const locked = extension.lockReason({ taskIds: [confirmation.task.id] });
    if (locked) throw new Error(locked);
    await run(confirmation.kind === 'delete' ? 'eliminar_tarea' : 'editar_tarea', {
      id: confirmation.task.id,
      version: confirmation.task.version,
      ...(confirmation.kind === 'delete'
        ? { confirmar_cascada: true }
        : { archivado: !confirmation.task.archivado_en }),
    });
    notify(
      confirmation.kind === 'delete'
        ? tx('Tarea y sus partes eliminados.')
        : confirmation.task.archivado_en
          ? tx('Tarea restaurada.')
          : tx('Tarea archivada.'),
    );
    setConfirmation(null);
  }

  return (
    <div className="page-stack">
      <Panel className="task-detail">
        <div className="actions">
          <Badge tone={task.estado === 'completada' ? 'success' : 'accent'}>
            {tx(taskStatusLabels[task.estado])}
          </Badge>
          {task.archivado_en ? <Badge>{tx('Archivada')}</Badge> : null}
          {task.origen === 'local' ? <OriginBadge origin="local" /> : null}
          {project?.archivado_en ? <Badge>{tx('Proyecto archivado')}</Badge> : null}
          {task.responsable ? (
            <Badge tone="warning">{tx('De {{0}}', { 0: task.responsable })}</Badge>
          ) : (
            <Badge>{tx('Mía')}</Badge>
          )}
        </div>
        <h2 className="task-detail__title">{task.titulo}</h2>
        <TaskAliasEditor task={task} disabled={pending || !!sending} lockReason={sending} />
        <p className="muted">{project?.nombre ?? tx('Proyecto no disponible')}</p>
        <TaskAnalyticAccount task={task} />
        <OdooLink task={task} />
        {task.asignados?.length ? (
          <p className="task-detail__assignees muted">
            <span className="eyebrow">{tx('Asignados en Odoo')}</span> {task.asignados.join(', ')}
          </p>
        ) : null}
        {task.descripcion ? <TaskDescription content={task.descripcion} /> : null}
        <div className="task-detail__actions">
          <Button
            icon={active ? 'stop' : 'play'}
            variant="primary"
            disabled={
              busy || (!active && (blocked || !!tracker.active || task.estado === 'completada'))
            }
            onClick={() => void controlTimer()}
          >
            {active ? tx('Detener') : tx('Iniciar cronómetro')}
          </Button>
          <StartTimerButton
            taskId={task.id}
            disabled={busy || blocked || task.estado === 'completada'}
          />
          {task.estado === 'pendiente' ? (
            <Button
              icon="arrow"
              disabled={busy || blocked || !!sending}
              title={sending ?? tx('Pasa la tarea de Pendiente a En curso')}
              onClick={() => void updateStatus('en_curso')}
            >
              {tx('Pasar a En curso')}
            </Button>
          ) : null}
          <Button
            icon="check"
            disabled={busy || !!active || blocked || !!sending}
            title={sending ?? undefined}
            onClick={() =>
              void updateStatus(task.estado === 'completada' ? 'pendiente' : 'completada')
            }
          >
            {task.estado === 'completada' ? tx('Reabrir') : tx('Completar')}
          </Button>
          <Button
            icon="edit"
            disabled={busy || !!sending}
            title={sending ?? undefined}
            onClick={() => setEditing(task)}
          >
            {tx('Editar / Mover')}
          </Button>
          <Button
            icon="folder"
            disabled={
              busy || !!active || !!sending || (!task.archivado_en && !!project?.archivado_en)
            }
            onClick={() => setConfirmation({ kind: 'archive', task })}
          >
            {task.archivado_en ? tx('Desarchivar') : tx('Archivar')}
          </Button>
          <Button
            icon="trash"
            variant="danger"
            disabled={busy || !!active || !!sending}
            title={sending ?? undefined}
            onClick={() => setConfirmation({ kind: 'delete', task })}
          >
            {tx('Eliminar')}
          </Button>
        </div>
        {error ? (
          <p role="alert" className="warning">
            {error}
          </p>
        ) : null}
        {tracker.active && !active ? (
          <p className="field__hint">
            {tx('Detén el cronómetro de la otra tarea antes de iniciar esta.')}
          </p>
        ) : null}
        <div className="task-metrics">
          <div>
            <span className="eyebrow">{tx('Estimación')}</span>
            <strong>
              {task.estimacion_minutos !== null ? formatDuration(estimate) : tx('Sin estimar')}
            </strong>
            <span className="dim">{tx('Objetivo de la tarea')}</span>
          </div>
          <div>
            <span className="eyebrow">{tx('Tiempo real')}</span>
            <strong>{formatDuration(totals.real)}</strong>
            <span className="dim">{tx('Partes finalizados')}</span>
          </div>
          <div>
            <span className="eyebrow">{tx('Tiempo imputado')}</span>
            <strong className="accent">{formatDuration(totals.logged)}</strong>
            <span className="dim">{tx('Duraciones redondeadas')}</span>
          </div>
          <div>
            <span className="eyebrow">{tx('Consumo estimado')}</span>
            <strong>{estimate > 0 ? `${Math.round(progress)}%` : '—'}</strong>
            <span className="dim">{tx('{{0}} partes finalizados', { 0: totals.count })}</span>
          </div>
        </div>
        {estimate > 0 ? (
          <>
            <div className="split-label">
              <span>{tx('Tiempo imputado frente a la estimación')}</span>
              <span className="mono">{Math.round(progress)}%</span>
            </div>
            <Progress
              value={progress}
              label={tx('Estimación consumida de {{0}}', { 0: task.titulo })}
              tone={progress > 100 ? 'warning' : 'accent'}
            />
          </>
        ) : null}
        {active ? (
          <div className="task-live">
            <span className="status-dot" />
            <div>
              <strong>{tx('Cronómetro en esta tarea')}</strong>
              <OdooEntryStatus entry={active} />
              <p className="muted">
                {tx('Inicio exacto: {{0}}', {
                  0: formatTime(active.inicio_en, active.zona_horaria),
                })}
              </p>
            </div>
            <strong className="mono accent">{formatClock(tracker.elapsedSeconds)}</strong>
          </div>
        ) : null}
      </Panel>
      <TemporaryNotes task={task} zone={tracker.active?.zona_horaria ?? zone} />
      <TaskEntries
        task={task}
        entries={entries}
        elapsedSeconds={tracker.elapsedSeconds}
        canCreate={!blocked && !busy}
        onCreate={() => setEntryForm('new')}
        onEdit={setEntryForm}
      />
      {editing ? (
        <TaskForm
          task={editing}
          projects={projects}
          people={knownPeople(data?.tasks ?? [])}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {entryForm ? (
        <EntryModal
          open
          entry={entryForm === 'new' ? undefined : entryForm}
          taskId={task.id}
          onClose={() => setEntryForm(null)}
        />
      ) : null}
      <ConfirmDialog
        key={confirmation ? `${confirmation.task.id}-${confirmation.kind}` : 'closed'}
        open={confirmation !== null}
        title={
          confirmation?.kind === 'delete'
            ? tx('Eliminar tarea y sus partes')
            : task.archivado_en
              ? tx('Desarchivar tarea')
              : tx('Archivar tarea')
        }
        description={
          confirmation?.kind === 'delete'
            ? tx('Se eliminarán «{{0}}» y sus {{1}} partes de todos los informes.', {
                0: task.titulo,
                1: entries.length,
              })
            : tx('El historial se conserva. Una tarea archivada no admite nuevas sesiones.')
        }
        danger={confirmation?.kind === 'delete'}
        busy={pending}
        confirmLabel={
          confirmation?.kind === 'delete'
            ? tx('Eliminar tarea y partes')
            : task.archivado_en
              ? tx('Desarchivar')
              : tx('Archivar')
        }
        onClose={() => {
          if (!pending) setConfirmation(null);
        }}
        onConfirm={confirm}
      />
    </div>
  );
}
