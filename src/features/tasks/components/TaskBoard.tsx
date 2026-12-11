import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, DragEvent, KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Project, Task } from '../../../domain/models';
import { formatClock, formatDuration } from '../../../domain/time';
import { Icon } from '../../../shared/ui/Icon';
import type { IconName } from '../../../shared/ui/Icon';
import { IconButton } from '../../../shared/ui/Button';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { executeCommand } from '../../../lib/supabase/workspace.repository';
import { translateError } from '../../../i18n/errors';
import { msg, tx } from '../../../i18n/tx';
import { useAuth } from '../../auth/useAuth';
import { useExtension } from '../../extension/useExtension';
import { useTracker } from '../../tracker/useTracker';
import { OriginBadge } from '../../local/OriginBadge';
import { taskStatusLabels } from '../taskLabels';
import { BOARD_COLUMNS, boardColumns, moveProblem } from '../taskStatus';
import type { TaskStatus } from '../taskStatus';
import '../task-board.css';

type Totals = (taskId: string) => { logged: number };

const COLUMN_ICONS: Record<TaskStatus, IconName> = {
  pendiente: 'flag',
  en_curso: 'timer',
  completada: 'check',
};

const COLUMN_HINTS: Record<TaskStatus, string> = {
  pendiente: msg('Arrastra aquí lo que aún no has empezado.'),
  en_curso: msg('Suelta una tarea para empezarla.'),
  completada: msg('Suelta una tarea terminada.'),
};

/** Completed tasks shown at first: the column would otherwise grow forever. */
const COMPLETED_PREVIEW = 8;

/** A stable hue per project, so its cards are recognised at a glance. */
function projectHue(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash) % 360;
}

const DRAG_TYPE = 'application/x-chambapp-task';

/**
 * Kanban of the active and completed tasks: drag a card (or use its arrows) to change
 * its status. Moves are shown at once and saved one after another; a move the app
 * refuses (task being sent to Odoo, completing the running task…) is explained.
 */
/** «Ana García» → «AG», for the owner's badge on a card. */
function initials(name: string) {
  const words = name.split(' ').filter(Boolean);
  return (
    (words[0]?.[0] ?? '') + (words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '')
  ).toLocaleUpperCase('es');
}

export function TaskBoard({
  tasks,
  projects,
  totals,
  onOpen,
}: {
  /** Tasks to show: not archived, matching the filters. */
  tasks: Task[];
  projects: Project[];
  totals: Totals;
  onOpen: (task: Task) => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const extension = useExtension();
  const tracker = useTracker();
  const notify = useFeedback();
  const [overrides, setOverrides] = useState<Map<string, TaskStatus>>(new Map());
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [landed, setLanded] = useState<string | null>(null);
  const [showAllDone, setShowAllDone] = useState(false);
  // The newest versions, for saves queued behind another one.
  const latest = useRef(tasks);
  useEffect(() => {
    latest.current = tasks;
  }, [tasks]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const runningId = tracker.active?.tarea_id ?? null;
  const columns = boardColumns(tasks, overrides);
  const total = tasks.length || 1;

  function problem(task: Task, to: TaskStatus) {
    const reason = moveProblem(task, to, {
      projects,
      runningTaskId: runningId,
      locked: extension.lockReason({ taskIds: [task.id] }),
    });
    return reason ? tx(reason) : null;
  }

  function move(task: Task, to: TaskStatus) {
    const from = overrides.get(task.id) ?? task.estado;
    if (from === to) return;
    const reason = problem(task, to);
    if (reason) {
      notify(reason);
      return;
    }
    setOverrides((current) => new Map(current).set(task.id, to));
    setLanded(task.id);
    // One save at a time, each with the task's current version (a card moved twice
    // quickly saves its second move after the first is stored).
    queue.current = queue.current.then(async () => {
      try {
        if (!user) throw new Error(tx('Inicia sesión antes de guardar los cambios.'));
        const current = latest.current.find((item) => item.id === task.id) ?? task;
        await executeCommand(
          'editar_tarea',
          { id: current.id, version: current.version, estado: to },
          undefined,
          user.id,
        );
        notify(
          tx('«{{0}}» pasa a {{1}}.', {
            0: task.titulo.length > 40 ? `${task.titulo.slice(0, 40)}…` : task.titulo,
            1: tx(taskStatusLabels[to]),
          }),
        );
      } catch (cause) {
        notify(tx('No se pudo mover la tarea: {{0}}', { 0: translateError(cause) }));
      } finally {
        if (user)
          await queryClient
            .invalidateQueries({ queryKey: ['workspace', user.id] })
            .catch(() => undefined);
        setOverrides((current) => {
          const next = new Map(current);
          if (next.get(task.id) === to) next.delete(task.id);
          return next;
        });
      }
    });
  }

  function onDragStart(event: DragEvent<HTMLElement>, task: Task) {
    event.dataTransfer.setData(DRAG_TYPE, task.id);
    event.dataTransfer.setData('text/plain', task.titulo);
    event.dataTransfer.effectAllowed = 'move';
    setDragging(task.id);
  }

  function onDrop(event: DragEvent<HTMLElement>, to: TaskStatus) {
    event.preventDefault();
    const id = event.dataTransfer.getData(DRAG_TYPE);
    setOver(null);
    setDragging(null);
    const task = tasks.find((item) => item.id === id);
    if (task) move(task, to);
  }

  function onCardKey(event: KeyboardEvent<HTMLElement>, task: Task, status: TaskStatus) {
    const index = BOARD_COLUMNS.indexOf(status);
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen(task);
    } else if (event.shiftKey && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      event.preventDefault();
      const next = BOARD_COLUMNS[index + (event.key === 'ArrowRight' ? 1 : -1)];
      if (next) move(task, next);
    }
  }

  async function startTimer(task: Task) {
    try {
      await tracker.start(task.id);
    } catch (cause) {
      notify(translateError(cause));
    }
  }

  const draggedTask = dragging ? tasks.find((task) => task.id === dragging) : undefined;

  return (
    <section className="task-board" aria-label={tx('Tablero de tareas')}>
      <div className="task-board__flow" aria-hidden="true">
        {BOARD_COLUMNS.map((status) => (
          <span
            key={status}
            className={`task-board__flow-part task-board__flow-part--${status}`}
            style={{ flexGrow: columns[status].length / total }}
          />
        ))}
      </div>
      <p className="task-board__help dim">
        {tx(
          'Arrastra las tarjetas entre columnas o usa Mayús + ← → con una tarjeta seleccionada. Al iniciar el cronómetro, una tarea pendiente pasa sola a En curso.',
        )}
      </p>
      <div className="task-board__columns">
        {BOARD_COLUMNS.map((status) => {
          const cards = columns[status];
          const visible =
            status === 'completada' && !showAllDone ? cards.slice(0, COMPLETED_PREVIEW) : cards;
          const logged = cards.reduce((sum, task) => sum + totals(task.id).logged, 0);
          const estimated = cards.reduce(
            (sum, task) => sum + (task.estimacion_minutos ?? 0) * 60,
            0,
          );
          const refused = draggedTask ? problem(draggedTask, status) : null;
          return (
            <section
              key={status}
              className={`task-board__column task-board__column--${status}`}
              data-over={over === status && !refused ? 'true' : undefined}
              data-refused={over === status && refused ? 'true' : undefined}
              aria-labelledby={`board-${status}`}
              onDragOver={(event) => {
                if (!dragging) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = refused ? 'none' : 'move';
                if (over !== status) setOver(status);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                  setOver((current) => (current === status ? null : current));
              }}
              onDrop={(event) => onDrop(event, status)}
            >
              <header className="task-board__head">
                <span className="task-board__icon" aria-hidden="true">
                  <Icon name={COLUMN_ICONS[status]} size={15} />
                </span>
                <h2 id={`board-${status}`}>{tx(taskStatusLabels[status])}</h2>
                <span className="task-board__count mono">{cards.length}</span>
                <span className="task-board__sum mono dim">
                  {formatDuration(logged)}
                  {estimated ? ` / ${formatDuration(estimated)}` : ''}
                </span>
              </header>
              <ul className="task-board__list">
                {/* Where the card will land: on top, where moved cards are easy to see. */}
                {over === status && !refused && draggedTask && draggedTask.estado !== status ? (
                  <li className="task-board__slot" aria-hidden="true">
                    {draggedTask.titulo}
                  </li>
                ) : null}
                {visible.map((task, index) => {
                  const project = projectById.get(task.proyecto_id);
                  const spent = totals(task.id).logged;
                  const estimate = (task.estimacion_minutos ?? 0) * 60;
                  const percent = estimate ? Math.min(100, (spent * 100) / estimate) : 0;
                  const over100 = estimate > 0 && spent > estimate;
                  const running = runningId === task.id;
                  const saving = overrides.has(task.id);
                  const position = BOARD_COLUMNS.indexOf(status);
                  const previous = BOARD_COLUMNS[position - 1];
                  const next = BOARD_COLUMNS[position + 1];
                  return (
                    <li
                      key={task.id}
                      className="task-card"
                      style={
                        {
                          '--hue': projectHue(task.proyecto_id),
                          '--i': Math.min(index, 12),
                        } as CSSProperties
                      }
                      data-running={running ? 'true' : undefined}
                      data-dragging={dragging === task.id ? 'true' : undefined}
                      data-saving={saving ? 'true' : undefined}
                      data-landed={landed === task.id ? 'true' : undefined}
                      draggable
                      tabIndex={0}
                      aria-label={tx('{{0}}, {{1}}. Intro para abrir.', {
                        0: task.titulo,
                        1: tx(taskStatusLabels[status]),
                      })}
                      onDragStart={(event) => onDragStart(event, task)}
                      onDragEnd={() => {
                        setDragging(null);
                        setOver(null);
                      }}
                      onAnimationEnd={() => setLanded((id) => (id === task.id ? null : id))}
                      onKeyDown={(event) => onCardKey(event, task, status)}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('button')) return;
                        onOpen(task);
                      }}
                    >
                      <div className="task-card__top">
                        <span className="task-card__project">
                          <span className="task-card__swatch" aria-hidden="true" />
                          {project?.nombre ?? tx('Proyecto')}
                        </span>
                        {task.origen === 'local' ? <OriginBadge origin="local" /> : null}
                        {task.odoo_id ? (
                          <span className="task-card__odoo mono" title={task.odoo_id}>
                            {task.odoo_id}
                          </span>
                        ) : null}
                      </div>
                      <strong className="task-card__title">{task.titulo}</strong>
                      {task.responsable ? (
                        <span
                          className="task-card__owner"
                          title={tx('Tarea de {{0}}', { 0: task.responsable })}
                        >
                          <span className="task-card__avatar" aria-hidden="true">
                            {initials(task.responsable)}
                          </span>
                          {task.responsable}
                        </span>
                      ) : null}
                      {estimate ? (
                        <div
                          className="task-card__progress"
                          data-over={over100 ? 'true' : undefined}
                          role="progressbar"
                          aria-label={tx('Imputado sobre lo estimado')}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(percent)}
                        >
                          <span style={{ width: `${percent}%` }} />
                        </div>
                      ) : null}
                      <div className="task-card__foot">
                        {running ? (
                          <span className="task-card__live mono">
                            <span className="task-card__pulse" aria-hidden="true" />
                            {formatClock(tracker.elapsedSeconds)}
                          </span>
                        ) : (
                          <span className={`task-card__time mono ${over100 ? 'is-over' : ''}`}>
                            {formatDuration(spent)}
                            {estimate ? ` / ${formatDuration(estimate)}` : ''}
                          </span>
                        )}
                        <span className="task-card__actions">
                          {status !== 'completada' && !running ? (
                            <IconButton
                              icon="play"
                              label={tx('Iniciar cronómetro en «{{0}}»', { 0: task.titulo })}
                              className="task-card__play"
                              disabled={!!tracker.active || tracker.busy || tracker.pending}
                              onClick={() => void startTimer(task)}
                            />
                          ) : null}
                          {previous ? (
                            <IconButton
                              icon="left"
                              label={tx('Mover a {{0}}', { 0: tx(taskStatusLabels[previous]) })}
                              className="task-card__move"
                              onClick={() => move(task, previous)}
                            />
                          ) : null}
                          {next ? (
                            <IconButton
                              icon="right"
                              label={tx('Mover a {{0}}', { 0: tx(taskStatusLabels[next]) })}
                              className="task-card__move"
                              onClick={() => move(task, next)}
                            />
                          ) : null}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {!cards.length && over !== status ? (
                <div className="task-board__empty">
                  <Icon name={COLUMN_ICONS[status]} size={20} />
                  <span>{tx(COLUMN_HINTS[status])}</span>
                </div>
              ) : null}
              {over === status && refused ? (
                <p className="task-board__refused" role="status">
                  {refused}
                </p>
              ) : null}
              {status === 'completada' && cards.length > COMPLETED_PREVIEW ? (
                <button
                  type="button"
                  className="task-board__more"
                  onClick={() => setShowAllDone((value) => !value)}
                >
                  {showAllDone
                    ? tx('Ver solo las últimas')
                    : tx('Ver las {{0}}', { 0: cards.length })}
                </button>
              ) : null}
            </section>
          );
        })}
      </div>
    </section>
  );
}
