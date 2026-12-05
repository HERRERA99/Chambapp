import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Project } from '../../domain/models';
import { downloadCsv } from '../../lib/export';
import { formatDuration } from '../../domain/time';
import { PageHeader } from '../../shared/ui/PageHeader';
import { StatGrid } from '../../shared/ui/StatGrid';
import { Button, IconButton } from '../../shared/ui/Button';
import { Badge, Notice } from '../../shared/ui/Panel';
import { SegmentedControl } from '../../shared/ui/SegmentedControl';
import { SearchSuggest } from '../../shared/ui/SearchSuggest';
import { normalizeNoteSearch } from '../notes/notes.model';
import { DataTable } from '../../shared/ui/DataTable';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { useWorkspace } from '../workspace/useWorkspace';
import { useCommand } from '../workspace/useCommand';
import { useExtension } from '../extension/useExtension';
import { entryTotals, entryTotalsBy } from '../time-entries/entryTotals';
import { useAuth } from '../auth/useAuth';
import { loadCredentials } from '../../lib/supabase/vault.repository';
import { deleteLocalProjectCredentials } from '../local/localData';
import { MoveProjectDialog } from '../local/MoveProjectDialog';
import { isLocalEdition } from '../../lib/edition';
import { OriginBadge } from '../local/OriginBadge';
import { usesLocalData } from '../local/origin';
import { ProjectCard } from './components/ProjectCard';
import { ProjectForm } from './components/ProjectForm';
import { ProjectDetails } from './components/ProjectDetails';
import { tx } from '../../i18n/tx';

type StatusFilter = 'all' | 'active' | 'archived';
type OriginFilter = 'todos' | 'nube' | 'local';
type ProjectAction = { kind: 'archive' | 'delete'; project: Project };

export default function ProjectsPage() {
  const { data, isLoading, error, reload } = useWorkspace();
  const { run, pending } = useCommand();
  const extension = useExtension();
  const notify = useFeedback();
  const [status, setStatus] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [form, setForm] = useState<Project | 'new' | null>(null);
  const [selected, setSelected] = useState<Project | null>(null);
  const [action, setAction] = useState<ProjectAction | null>(null);
  const [origin, setOrigin] = useState<OriginFilter>('todos');
  const [moving, setMoving] = useState<Project | null>(null);
  const { user } = useAuth();
  const showOrigin = usesLocalData(data);
  const localOpen = data?.local?.estado === 'abierto' || data?.local?.estado === 'sin-datos';
  const projects = data?.projects.filter((project) => !project.eliminado_en) ?? [];
  const tasks = data?.tasks.filter((task) => !task.eliminado_en) ?? [];
  const entries = data?.entries.filter((entry) => !entry.eliminado_en) ?? [];
  const visible = projects.filter(
    (project) =>
      (status === 'all' || (status === 'archived') === !!project.archivado_en) &&
      (origin === 'todos' || (project.origen ?? 'nube') === origin) &&
      normalizeNoteSearch(`${project.nombre} ${project.cliente ?? ''}`).includes(
        normalizeNoteSearch(query),
      ),
  );
  const totals = entryTotals(entries);
  const projectTotals = entryTotalsBy(entries, 'proyecto_id');
  const projectTotal = (id: string) => projectTotals.get(id)?.logged ?? 0;
  const taskCounts = new Map<string, number>();
  for (const task of tasks)
    taskCounts.set(task.proyecto_id, (taskCounts.get(task.proyecto_id) ?? 0) + 1);
  const hasActive = (id: string) =>
    entries.some((entry) => entry.proyecto_id === id && !entry.fin_en);
  const activeCount = projects.filter((project) => !project.archivado_en).length;

  async function confirmAction() {
    if (!action) return;
    const locked = extension.lockReason({
      taskIds: tasks
        .filter((task) => task.proyecto_id === action.project.id)
        .map((task) => task.id),
    });
    if (locked) throw new Error(locked);
    await run(action.kind === 'delete' ? 'eliminar_proyecto' : 'editar_proyecto', {
      id: action.project.id,
      version: action.project.version,
      ...(action.kind === 'delete'
        ? { confirmar_cascada: true }
        : { archivado: !action.project.archivado_en }),
    });
    // The cloud deletes the credentials of its own projects; a local project's are
    // removed here.
    if (action.kind === 'delete' && action.project.origen === 'local' && user)
      await deleteLocalProjectCredentials(
        user.id,
        action.project.id,
        await loadCredentials(user.id).catch(() => []),
      );
    notify(
      action.kind === 'delete'
        ? tx('Proyecto y registros asociados eliminados.')
        : action.project.archivado_en
          ? tx('Proyecto restaurado.')
          : tx('Proyecto archivado.'),
    );
    setAction(null);
    setSelected(null);
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow={tx('Cartera de clientes & operaciones / CRM')}
        title={tx('Proyectos y Clientes')}
        description={tx('Organiza entregables, presupuestos y horas imputadas de tus proyectos.')}
        actions={
          <>
            <Button
              icon="download"
              disabled={!data || !visible.length}
              onClick={() =>
                downloadCsv(
                  'proyectos.csv',
                  ['Proyecto', 'Cliente', 'Estado', 'Presupuesto (min)', 'Imputado (s)', 'Tareas'],
                  visible.map((project) => [
                    project.nombre,
                    project.cliente,
                    project.archivado_en ? 'Archivado' : 'Activo',
                    project.presupuesto_minutos,
                    projectTotal(project.id),
                    taskCounts.get(project.id) ?? 0,
                  ]),
                )
              }
            >
              {tx('Exportar CSV')}
            </Button>
            <Button
              variant="primary"
              icon="plus"
              disabled={!data || pending}
              onClick={() => setForm('new')}
            >
              {tx('Nuevo proyecto')}
            </Button>
          </>
        }
      />
      {error ? (
        <Notice title={tx('No se pudieron cargar los proyectos')}>
          <p role="alert">{tx(error.message)}</p>
          <Button onClick={() => void reload()}>{tx('Reintentar')}</Button>
        </Notice>
      ) : null}
      <StatGrid
        stats={[
          {
            label: tx('Proyectos activos'),
            value: String(activeCount),
            detail: tx('{{0}} proyectos en total', { 0: projects.length }),
            icon: 'folder',
          },
          {
            label: tx('Horas imputadas'),
            value: formatDuration(totals.logged),
            detail: tx('Partes finalizados de todos los proyectos'),
            icon: 'timer',
            accent: true,
          },
          {
            label: tx('Tareas pendientes'),
            value: String(
              tasks.filter((task) => task.estado !== 'completada' && !task.archivado_en).length,
            ),
            detail: `${tasks.length} tareas registradas`,
            icon: 'tasks',
          },
          {
            label: tx('Proyectos archivados'),
            value: String(projects.length - activeCount),
            detail: tx('Conservan sus horas y su historial'),
            icon: 'file',
          },
        ]}
      />
      <div className="toolbar">
        <div className="search-field">
          <SearchSuggest
            label={tx('Buscar proyectos')}
            placeholder={tx('Buscar por proyecto o cliente…')}
            value={query}
            onChange={setQuery}
            emptyText={tx('Ningún proyecto coincide.')}
            suggestions={projects
              .filter((project) =>
                normalizeNoteSearch(`${project.nombre} ${project.cliente ?? ''}`).includes(
                  normalizeNoteSearch(query),
                ),
              )
              .map((project) => ({
                id: project.id,
                title: project.nombre,
                detail: [project.cliente, project.archivado_en ? 'Archivado' : 'Activo']
                  .filter(Boolean)
                  .join(' · '),
              }))}
            onPick={(suggestion) =>
              setSelected(projects.find((project) => project.id === suggestion.id) ?? null)
            }
          />
        </div>
        <SegmentedControl<StatusFilter>
          label={tx('Estado de proyectos')}
          value={status}
          onChange={setStatus}
          options={[
            { value: 'all', label: `Todos (${projects.length})` },
            { value: 'active', label: `Activos (${activeCount})` },
            { value: 'archived', label: `Archivados (${projects.length - activeCount})` },
          ]}
        />
        {showOrigin ? (
          <SegmentedControl<OriginFilter>
            label={tx('Dónde se guardan')}
            value={origin}
            onChange={setOrigin}
            options={[
              { value: 'todos', label: tx('Todos') },
              { value: 'nube', label: tx('Nube') },
              { value: 'local', label: tx('Este navegador') },
            ]}
          />
        ) : null}
        <div className="view-switch" role="group" aria-label={tx('Vista de proyectos')}>
          <IconButton
            icon="grid"
            label={tx('Vista de tarjetas')}
            aria-pressed={view === 'grid'}
            onClick={() => setView('grid')}
          />
          <IconButton
            icon="tasks"
            label={tx('Vista de tabla')}
            aria-pressed={view === 'table'}
            onClick={() => setView('table')}
          />
        </div>
      </div>
      {isLoading && !data ? (
        <p role="status">{tx('Cargando proyectos…')}</p>
      ) : visible.length ? (
        view === 'grid' ? (
          <div className="project-grid">
            {visible.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                totalSeconds={projectTotal(project.id)}
                taskCount={taskCounts.get(project.id) ?? 0}
                onDetails={setSelected}
                showOrigin={showOrigin}
              />
            ))}
          </div>
        ) : (
          <DataTable
            caption={tx('Cartera de proyectos')}
            headers={[
              'Proyecto / Cliente',
              'Estado',
              'Imputado / Presupuesto',
              'Tareas',
              'Acciones',
            ]}
          >
            {visible.map((project) => (
              <tr key={project.id}>
                <td>
                  <Link to={`/tareas?proyecto=${project.id}`}>
                    <strong>{project.nombre}</strong>
                  </Link>
                  <span className="cell-detail">{project.cliente || tx('Sin cliente')}</span>
                </td>
                <td>
                  <Badge tone={project.archivado_en ? 'neutral' : 'accent'}>
                    {project.archivado_en ? tx('Archivado') : tx('Activo')}
                  </Badge>{' '}
                  {showOrigin ? <OriginBadge origin={project.origen} /> : null}
                </td>
                <td className="mono">
                  {formatDuration(projectTotal(project.id))} /{' '}
                  {project.presupuesto_minutos !== null
                    ? formatDuration(project.presupuesto_minutos * 60)
                    : tx('Sin presupuesto')}
                </td>
                <td className="mono">{taskCounts.get(project.id) ?? 0}</td>
                <td>
                  <IconButton
                    icon="more"
                    label={tx('Detalles de {{0}}', { 0: project.nombre })}
                    onClick={() => setSelected(project)}
                  />
                </td>
              </tr>
            ))}
          </DataTable>
        )
      ) : (
        <div className="empty-state">
          <h2>
            {projects.length
              ? tx('No hay proyectos con estos filtros')
              : tx('Crea tu primer proyecto')}
          </h2>
          <p className="muted">
            {projects.length
              ? tx('Prueba otro nombre o selecciona todos los estados.')
              : tx('Agrupa tus tareas y empieza a registrar las horas de trabajo.')}
          </p>
          {projects.length ? (
            <Button
              onClick={() => {
                setQuery('');
                setStatus('all');
                setOrigin('todos');
              }}
            >
              {tx('Limpiar filtros')}
            </Button>
          ) : (
            <Button disabled={!data} onClick={() => setForm('new')}>
              {tx('Nuevo proyecto')}
            </Button>
          )}
        </div>
      )}
      <Notice title={tx('Archivo e historial')}>
        {tx(
          'Archivar conserva tareas y horas. Eliminar un proyecto también elimina sus tareas, sus partes de los informes y las contraseñas guardadas en él.',
        )}
      </Notice>
      {form ? (
        <ProjectForm
          key={typeof form === 'string' ? 'new' : form.id}
          project={form === 'new' ? undefined : form}
          onClose={() => setForm(null)}
        />
      ) : null}
      {selected ? (
        <ProjectDetails
          project={selected}
          totalSeconds={projectTotal(selected.id)}
          hasActive={hasActive(selected.id)}
          busy={pending}
          onClose={() => setSelected(null)}
          onEdit={() => {
            setForm(selected);
            setSelected(null);
          }}
          onArchive={() => {
            setAction({ kind: 'archive', project: selected });
            setSelected(null);
          }}
          onDelete={() => {
            setAction({ kind: 'delete', project: selected });
            setSelected(null);
          }}
          onMove={
            localOpen && !isLocalEdition
              ? () => {
                  setMoving(selected);
                  setSelected(null);
                }
              : undefined
          }
          canMove={
            !extension.lockReason({
              taskIds: tasks
                .filter((task) => task.proyecto_id === selected.id)
                .map((task) => task.id),
            })
          }
        />
      ) : null}
      {moving ? (
        <MoveProjectDialog
          project={moving}
          taskCount={tasks.filter((task) => task.proyecto_id === moving.id).length}
          entryCount={entries.filter((entry) => entry.proyecto_id === moving.id).length}
          onClose={() => setMoving(null)}
        />
      ) : null}
      <ConfirmDialog
        key={action ? `${action.project.id}-${action.kind}` : 'closed'}
        open={action !== null}
        onClose={() => {
          if (!pending) setAction(null);
        }}
        onConfirm={confirmAction}
        busy={pending}
        danger={action?.kind === 'delete'}
        title={
          action?.kind === 'delete'
            ? tx('Eliminar proyecto y su historial')
            : action?.project.archivado_en
              ? tx('Desarchivar proyecto')
              : tx('Archivar proyecto')
        }
        description={
          action?.kind === 'delete'
            ? tx(
                'Se eliminarán «{{0}}», sus {{1}} tareas y sus {{2}} partes de todos los informes. También se borrarán para siempre las contraseñas guardadas en este proyecto.',
                {
                  0: action.project.nombre,
                  1: tasks.filter((task) => task.proyecto_id === action.project.id).length,
                  2: entries.filter((entry) => entry.proyecto_id === action.project.id).length,
                },
              )
            : tx('El historial de horas se conserva. Podrás desarchivar el proyecto más adelante.')
        }
        confirmLabel={
          action?.kind === 'delete'
            ? tx('Eliminar proyecto e historial')
            : action?.project.archivado_en
              ? tx('Desarchivar')
              : tx('Archivar')
        }
      />
    </div>
  );
}
