import type { Project, Task } from '../../../domain/models';
import { formatTaskName } from '../../../domain/taskAlias';
import { formatDuration } from '../../../domain/time';
import { Button } from '../../../shared/ui/Button';
import { SelectField } from '../../../shared/ui/FormField';
import { SearchSuggest } from '../../../shared/ui/SearchSuggest';
import { taskStatusLabels } from '../taskLabels';
import { isArchivedTask } from '../taskQueue';
import { OriginBadge } from '../../local/OriginBadge';
import { TaskAliasTag } from './TaskAliasTag';
import '../task-queue.css';
import { tx } from '../../../i18n/tx';

/** Hidden matches shown in the queue while searching with the archive switch off. */
export const hiddenPreviewSize = 5;

type Totals = (taskId: string) => { logged: number };

export function TaskQueue({
  inProgress,
  pending,
  hidden,
  projects,
  focusId,
  activeTaskId,
  query,
  projectId,
  allMatches,
  totals,
  onQuery,
  onProject,
  onShowHidden,
  onSelect,
  onOpen,
}: {
  inProgress: Task[];
  pending: Task[];
  /** Completed/archived matches; empty unless the user is searching. */
  hidden: Task[];
  projects: Project[];
  focusId: string | undefined;
  activeTaskId: string | null;
  query: string;
  projectId: string | null;
  /** Every task matching the search (active and hidden), for the suggestions. */
  allMatches: Task[];
  totals: Totals;
  onQuery: (value: string) => void;
  onProject: (value: string | null) => void;
  /** Switches to the «Finalizadas y archivadas» tab. */
  onShowHidden: () => void;
  /** Active task: becomes the focused task. */
  onSelect: (task: Task) => void;
  /** Hidden task: opens the task popup. */
  onOpen: (task: Task) => void;
}) {
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const groups = [
    { id: 'in-progress', label: tx('En curso'), tasks: inProgress, total: inProgress.length },
    { id: 'pending', label: tx('Pendientes'), tasks: pending, total: pending.length },
    {
      id: 'hidden',
      label: tx('Finalizadas y archivadas'),
      tasks: hidden.slice(0, hiddenPreviewSize),
      total: hidden.length,
    },
  ];
  const shown = inProgress.length + pending.length + hidden.length;
  const suggestions = allMatches.map((task) => ({
    id: task.id,
    title: formatTaskName(task),
    detail: [
      projectById.get(task.proyecto_id)?.nombre ?? 'Proyecto',
      isArchivedTask(task, projects) ? 'Archivada' : taskStatusLabels[task.estado],
      task.odoo_id,
    ]
      .filter(Boolean)
      .join(' · '),
  }));

  function row(task: Task, isHidden: boolean) {
    const logged = totals(task.id).logged;
    return (
      <li key={task.id}>
        <button
          type="button"
          className={`task-queue__row ${activeTaskId === task.id ? 'task-queue__row--active' : ''}`}
          aria-current={focusId === task.id ? 'true' : undefined}
          aria-haspopup={isHidden ? 'dialog' : undefined}
          onClick={() => (isHidden ? onOpen(task) : onSelect(task))}
        >
          <span className={`task-queue__dot task-queue__dot--${task.estado}`} aria-hidden="true" />
          <span className="task-queue__main">
            <TaskAliasTag alias={task.alias} block />
            <strong title={task.titulo}>{task.titulo}</strong>
            <span className="dim">
              {projectById.get(task.proyecto_id)?.nombre ?? tx('Proyecto')}
              {task.responsable ? ` · ${tx('De {{0}}', { 0: task.responsable })}` : ''}
              {isHidden
                ? ` · ${isArchivedTask(task, projects) ? 'Archivada' : taskStatusLabels[task.estado]}`
                : ''}
            </span>
          </span>
          <span className="task-queue__side">
            {task.origen === 'local' ? <OriginBadge origin="local" /> : null}
            {task.odoo_id ? (
              <span className="task-queue__odoo mono" title={task.odoo_id}>
                {task.odoo_id}
              </span>
            ) : null}
            <span className="mono dim">
              {formatDuration(logged)}
              {task.estimacion_minutos ? ` / ${formatDuration(task.estimacion_minutos * 60)}` : ''}
            </span>
          </span>
        </button>
      </li>
    );
  }

  return (
    <aside className="task-queue" aria-label={tx('Siguientes tareas')}>
      <div className="task-queue__filters">
        <SearchSuggest
          label={tx('Buscar tarea')}
          value={query}
          onChange={onQuery}
          placeholder={tx('Título, alias, proyecto o ID de Odoo…')}
          hint={tx('Incluye tareas finalizadas y archivadas.')}
          suggestions={suggestions}
          emptyText={tx('Ninguna tarea coincide.')}
          onPick={(suggestion) => {
            const task = allMatches.find((item) => item.id === suggestion.id);
            if (task) onOpen(task);
          }}
        />
        <SelectField
          label={tx('Proyecto')}
          value={projectId ?? ''}
          onChange={(event) => onProject(event.target.value || null)}
        >
          <option value="">{tx('Todos los proyectos')}</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.nombre}
              {project.archivado_en ? tx(' (archivado)') : ''}
              {project.origen === 'local' ? tx(' · Local') : ''}
            </option>
          ))}
        </SelectField>
      </div>
      {groups.map((group) =>
        group.tasks.length ? (
          <section
            key={group.id}
            className="task-queue__group"
            aria-labelledby={`queue-${group.id}`}
          >
            <h2 id={`queue-${group.id}`} className="task-queue__heading">
              {tx(group.label)} <span className="dim">{group.total}</span>
            </h2>
            <ul>{group.tasks.map((task) => row(task, group.id === 'hidden'))}</ul>
            {group.id === 'hidden' && group.total > group.tasks.length ? (
              <Button variant="ghost" className="task-queue__more" onClick={onShowHidden}>
                {tx('Ver las {{0}}', { 0: group.total })}
              </Button>
            ) : null}
          </section>
        ) : null,
      )}
      {!shown ? (
        <p className="task-queue__note dim">
          {query || projectId
            ? tx('Ninguna otra tarea coincide.')
            : tx('No hay más tareas en curso ni pendientes.')}
        </p>
      ) : null}
    </aside>
  );
}
