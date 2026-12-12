import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { paletteState } from '../command-palette/paletteState';
import type { TimeEntry } from '../../domain/models';
import { formatDuration, formatTime } from '../../domain/time';
import { downloadCsv } from '../../lib/export';
import { PageHeader } from '../../shared/ui/PageHeader';
import { Button } from '../../shared/ui/Button';
import { StatGrid } from '../../shared/ui/StatGrid';
import { Panel, Notice } from '../../shared/ui/Panel';
import { InputField, SelectField } from '../../shared/ui/FormField';
import { SegmentedControl } from '../../shared/ui/SegmentedControl';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { useWorkspace } from '../workspace/useWorkspace';
import { useCommand } from '../workspace/useCommand';
import { useTracker } from '../tracker/useTracker';
import { EntryModal } from './components/EntryModal';
import { EntriesTable } from './components/EntriesTable';
import { AssignTaskDialog } from './components/AssignTaskDialog';
import { entriesWithoutTask, mixedStores } from '../../domain/entryTask';
import { SplitEntryModal } from './components/SplitEntryModal';
import { useExtension } from '../extension/useExtension';
import { entryTotals } from './entryTotals';
import { normalizeNoteSearch } from '../notes/notes.model';
import { tx } from '../../i18n/tx';

type StatusFilter = 'all' | 'live' | 'finished';
type OdooFilter = 'all' | 'pending' | 'imputed';

const PAGE_SIZE = 5;
/** Value of the project filter that shows the entries without task. */
const WITHOUT_TASK = 'sin-tarea';
const FILTERS_HIDDEN_KEY = 'chambapp:entries-filters-hidden';

function readFiltersHidden() {
  try {
    return localStorage.getItem(FILTERS_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

export default function EntriesPage() {
  const extension = useExtension();
  const { data, isLoading, error, reload } = useWorkspace();
  const { run, pending } = useCommand();
  const tracker = useTracker();
  const notify = useFeedback();
  const [query, setQuery] = useState('');
  const [project, setProject] = useState('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [odooStatus, setOdooStatus] = useState<OdooFilter>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [modal, setModal] = useState<TimeEntry | 'new' | null>(null);
  // Arriving from the command palette («Nuevo parte de horas»): open the form once.
  const location = useLocation();
  const [arrival, setArrival] = useState<string | null>(null);
  if (arrival !== location.key) {
    setArrival(location.key);
    if (paletteState(location.state).nuevoParte) setModal('new');
  }
  const [deleting, setDeleting] = useState<TimeEntry | null>(null);
  const [assigning, setAssigning] = useState<TimeEntry[] | null>(null);
  const [splitting, setSplitting] = useState<TimeEntry | null>(null);
  const [actionError, setActionError] = useState('');
  const [pageIndex, setPageIndex] = useState(1);
  const [filtersHidden, setFiltersHidden] = useState(readFiltersHidden);
  const projects = data?.projects.filter((item) => !item.eliminado_en) ?? [];
  const tasks = data?.tasks.filter((item) => !item.eliminado_en) ?? [];
  const entries = data?.entries.filter((item) => !item.eliminado_en) ?? [];
  const projectById = new Map(projects.map((item) => [item.id, item]));
  const taskById = new Map(tasks.map((item) => [item.id, item]));
  const withoutTask = entriesWithoutTask(entries);
  const taskOf = (entry: TimeEntry) =>
    entry.tarea_id === null ? undefined : taskById.get(entry.tarea_id);
  const projectOf = (entry: TimeEntry) =>
    entry.proyecto_id === null ? undefined : projectById.get(entry.proyecto_id);
  const visible = entries
    .filter(
      (entry) =>
        (project === 'all' ||
          (project === WITHOUT_TASK ? entry.tarea_id === null : project === entry.proyecto_id)) &&
        (status === 'all' || (status === 'finished') === !!entry.fin_en) &&
        (odooStatus === 'all' || (odooStatus === 'imputed') === entry.imputado_en_odoo) &&
        (!from || entry.fecha >= from) &&
        (!to || entry.fecha <= to) &&
        normalizeNoteSearch(
          `${projectOf(entry)?.nombre ?? ''} ${taskOf(entry)?.titulo ?? ''} ${taskOf(entry)?.alias ?? ''} ${taskOf(entry)?.odoo_id ?? ''} ${entry.descripcion ?? ''}`,
        ).includes(normalizeNoteSearch(query)),
    )
    .sort((a, b) => b.inicio_en.localeCompare(a.inicio_en));
  const totals = entryTotals(visible);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const page = Math.min(pageIndex, pages);
  const pageEntries = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const activeFilters = [
    query !== '',
    project !== 'all',
    status !== 'all',
    odooStatus !== 'all',
    from !== '',
    to !== '',
  ].filter(Boolean).length;

  function toggleFilters() {
    const next = !filtersHidden;
    setFiltersHidden(next);
    try {
      localStorage.setItem(FILTERS_HIDDEN_KEY, next ? '1' : '0');
    } catch {
      /* The preference just is not remembered. */
    }
  }
  function clearFilters() {
    setQuery('');
    setProject('all');
    setStatus('all');
    setOdooStatus('all');
    setFrom('');
    setTo('');
    setPageIndex(1);
  }
  const liveCount = visible.filter((entry) => !entry.fin_en).length;
  const busy = pending || tracker.busy || tracker.pending;
  // Without an active task the entry is saved without task and assigned later.
  const canCreate = !!data;
  const visibleWithoutTask = visible.filter((entry) => entry.tarea_id === null);

  async function stop() {
    setActionError('');
    try {
      await tracker.stop();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : tx('No se pudo detener el cronómetro.'),
      );
    }
  }

  async function remove() {
    if (!deleting) return;
    const locked = extension.lockReason({ entryIds: [deleting.id] });
    if (locked) throw new Error(locked);
    await run('eliminar_parte', { id: deleting.id, version: deleting.version });
    notify(tx('Parte eliminado de los informes.'));
    setDeleting(null);
  }

  async function updateOdoo(entry: TimeEntry, checked: boolean) {
    if (busy) return;
    setActionError('');
    const locked = extension.lockReason({ entryIds: [entry.id] });
    if (locked) {
      setActionError(locked);
      return;
    }
    try {
      await run('editar_parte', {
        id: entry.id,
        version: entry.version,
        imputado_en_odoo: checked,
      });
      notify(
        checked
          ? tx('Parte marcado como imputado en Odoo.')
          : tx('Parte marcado como pendiente en Odoo.'),
      );
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : tx('No se pudo guardar la marca de Odoo.'),
      );
    }
  }

  function exportEntries() {
    downloadCsv(
      'partes-de-horas.csv',
      [
        'Fecha jornada',
        'Zona horaria',
        'Proyecto',
        'Tarea',
        tx('ID de Odoo'),
        tx('Enlace de Odoo'),
        tx('Imputado en Odoo'),
        'Inicio exacto (ISO)',
        'Fin exacto (ISO)',
        tx('Duración real (s)'),
        tx('Duración imputada (s)'),
        'Redondeo (min)',
        'Descripción',
      ],
      visible.map((entry) => [
        entry.fecha,
        entry.zona_horaria,
        projectOf(entry)?.nombre ?? '',
        entry.tarea_id === null ? tx('Sin tarea') : (taskOf(entry)?.titulo ?? ''),
        taskOf(entry)?.odoo_id ?? '',
        taskOf(entry)?.odoo_url ?? '',
        entry.imputado_en_odoo ? 'Sí' : 'No',
        entry.inicio_en,
        entry.fin_en,
        entry.duracion_real_segundos,
        entry.duracion_imputada_segundos,
        entry.intervalo_redondeo_minutos,
        entry.descripcion,
      ]),
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow={tx('Operaciones / Registro temporal / Partes de horas')}
        title={tx('Registro & Partes de Horas')}
        description={tx(
          'Consulta instantes exactos y compara el tiempo real con la duración imputada de cada parte.',
        )}
        actions={
          <>
            <Button icon="download" onClick={exportEntries} disabled={!visible.length}>
              {tx('Exportar CSV')}
            </Button>
            <Button
              variant="primary"
              icon="plus"
              disabled={!canCreate || busy}
              onClick={() => setModal('new')}
            >
              {tx('Nuevo parte manual')}
            </Button>
          </>
        }
      />
      {error ? (
        <Notice title={tx('No se pudieron cargar los partes')}>
          <p role="alert">{tx(error.message)}</p>
          <Button onClick={() => void reload()}>{tx('Reintentar')}</Button>
        </Notice>
      ) : null}
      {actionError ? (
        <p role="alert" className="warning">
          {actionError}
        </p>
      ) : null}
      {withoutTask.length && project !== WITHOUT_TASK ? (
        <Notice title={tx('Partes sin tarea')} icon="tasks">
          <p>
            {withoutTask.length === 1
              ? tx('Tienes 1 parte sin tarea. No se enviará a Odoo hasta que le asignes una.')
              : tx(
                  'Tienes {{0}} partes sin tarea. No se enviarán a Odoo hasta que les asignes una.',
                  { 0: withoutTask.length },
                )}
          </p>
          <Button
            onClick={() => {
              setProject(WITHOUT_TASK);
              setPageIndex(1);
              if (filtersHidden) toggleFilters();
            }}
          >
            {tx('Ver partes sin tarea')}
          </Button>
        </Notice>
      ) : null}
      {project === WITHOUT_TASK && visibleWithoutTask.length > 1 ? (
        <div className="filters-bar">
          <Button
            icon="tasks"
            disabled={busy || mixedStores(visibleWithoutTask)}
            title={
              mixedStores(visibleWithoutTask)
                ? tx('Asigna por separado los partes locales y los de la nube.')
                : undefined
            }
            onClick={() => setAssigning(visibleWithoutTask)}
          >
            {tx('Asignar una tarea a los {{0}} partes', { 0: visibleWithoutTask.length })}
          </Button>
        </div>
      ) : null}
      <StatGrid
        stats={[
          {
            label: tx('Tiempo real'),
            value: formatDuration(totals.real),
            detail: tx('Partes finalizados con los filtros actuales'),
            icon: 'timer',
          },
          {
            label: tx('Tiempo imputado'),
            value: formatDuration(totals.logged),
            detail: tx('Redondeo histórico de cada sesión'),
            icon: 'wallet',
            accent: true,
          },
          {
            label: tx('Partes registrados'),
            value: String(visible.length),
            detail: tx('{{0}} en curso · {{1}} finalizados', { 0: liveCount, 1: totals.count }),
            icon: 'tasks',
          },
          {
            label: tx('Diferencial de cómputo'),
            value: `+${formatDuration(totals.logged - totals.real)}`,
            detail: tx('Diferencia entre duración real e imputada'),
            icon: 'activity',
          },
        ]}
      />
      <div className="filters-bar">
        <Button
          icon="search"
          variant="ghost"
          aria-expanded={!filtersHidden}
          aria-controls="entries-filters"
          onClick={toggleFilters}
        >
          {filtersHidden ? tx('Mostrar filtros') : tx('Ocultar filtros')}
          {activeFilters ? <span className="filters-bar__count">{activeFilters}</span> : null}
        </Button>
        {activeFilters ? (
          <Button variant="ghost" icon="close" onClick={clearFilters}>
            {tx('Limpiar filtros')}
          </Button>
        ) : null}
      </div>
      <Panel className="filters-panel" id="entries-filters" hidden={filtersHidden}>
        <div className="form-grid">
          <InputField
            label={tx('Buscar en partes')}
            placeholder={tx('Buscar tarea, alias, ID de Odoo, proyecto o nota…')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPageIndex(1);
            }}
          />
          <SelectField
            label={tx('Proyecto / Cliente')}
            value={project}
            onChange={(event) => {
              setProject(event.target.value);
              setPageIndex(1);
            }}
          >
            <option value="all">{tx('Todos los proyectos')}</option>
            <option value={WITHOUT_TASK}>
              {tx('Partes sin tarea ({{0}})', { 0: withoutTask.length })}
            </option>
            {projects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.nombre}
                {item.archivado_en ? tx(' (archivado)') : ''}
                {item.origen === 'local' ? tx(' · Local') : ''}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={tx('Imputación en Odoo')}
            value={odooStatus}
            onChange={(event) => {
              setOdooStatus(event.target.value as OdooFilter);
              setPageIndex(1);
            }}
          >
            <option value="all">{tx('Todos los partes')}</option>
            <option value="pending">{tx('Pendientes en Odoo')}</option>
            <option value="imputed">{tx('Imputados en Odoo')}</option>
          </SelectField>
          <InputField
            label={tx('Desde')}
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setPageIndex(1);
            }}
          />
          <InputField
            label={tx('Hasta')}
            type="date"
            min={from || undefined}
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setPageIndex(1);
            }}
          />
        </div>
        <div className="toolbar toolbar--flat">
          <SegmentedControl<StatusFilter>
            label={tx('Estado del parte')}
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPageIndex(1);
            }}
            options={[
              { value: 'all', label: tx('Todos') },
              { value: 'live', label: tx('En curso') },
              { value: 'finished', label: tx('Finalizados') },
            ]}
          />
          <span className="field__hint">
            {tx('Las fechas siguen la jornada y la zona histórica de cada parte.')}
          </span>
        </div>
      </Panel>
      <Panel className="table-panel">
        {isLoading && !data ? (
          <p role="status">{tx('Cargando partes…')}</p>
        ) : (
          <EntriesTable
            entries={pageEntries}
            projects={projects}
            tasks={tasks}
            elapsedSeconds={tracker.elapsedSeconds}
            busy={busy}
            lockReason={(entry) => extension.lockReason({ entryIds: [entry.id] })}
            onStop={() => void stop()}
            onEdit={setModal}
            onDelete={setDeleting}
            onSplit={setSplitting}
            onOdooChange={(entry, checked) => void updateOdoo(entry, checked)}
            onAssign={(entry) => setAssigning([entry])}
          />
        )}
        {!isLoading && !visible.length ? (
          <div className="empty-state">
            <h3>
              {entries.length
                ? tx('No hay partes con estos filtros')
                : tx('Todavía no has registrado horas')}
            </h3>
            <p className="muted">
              {tx('Inicia una tarea o añade un intervalo de trabajo manual.')}
            </p>
            {entries.length ? (
              <Button onClick={clearFilters}>{tx('Limpiar filtros')}</Button>
            ) : null}
          </div>
        ) : null}
        <div className="table-footer">
          <span className="mono dim">
            {visible.length
              ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, visible.length)}`
              : '0'}{' '}
            {tx('de {{0}} partes filtrados · {{1}} en total', {
              0: visible.length,
              1: entries.length,
            })}
          </span>
          <div className="actions">
            <Button disabled={page <= 1} onClick={() => setPageIndex(page - 1)}>
              {tx('Anterior')}
            </Button>
            <span className="mono dim">{tx('Página {{0}} de {{1}}', { 0: page, 1: pages })}</span>
            <Button disabled={page >= pages} onClick={() => setPageIndex(page + 1)}>
              {tx('Siguiente')}
            </Button>
          </div>
        </div>
      </Panel>
      {assigning ? (
        <AssignTaskDialog entries={assigning} onClose={() => setAssigning(null)} />
      ) : null}
      {modal ? (
        <EntryModal
          open
          entry={modal === 'new' ? undefined : modal}
          onClose={() => setModal(null)}
        />
      ) : null}
      {splitting ? <SplitEntryModal entry={splitting} onClose={() => setSplitting(null)} /> : null}
      <ConfirmDialog
        key={deleting?.id ?? 'closed'}
        open={deleting !== null}
        title={tx('Eliminar parte de horas')}
        description={
          deleting
            ? tx(
                'Se eliminará la sesión del {{0}}, de {{1}} a {{2}}. Sus horas dejarán de aparecer en los informes.',
                {
                  0: deleting.fecha,
                  1: formatTime(deleting.inicio_en, deleting.zona_horaria),
                  2: formatTime(deleting.fin_en ?? deleting.inicio_en, deleting.zona_horaria),
                },
              )
            : ''
        }
        danger
        busy={pending}
        confirmLabel={tx('Eliminar parte')}
        onClose={() => {
          if (!pending) setDeleting(null);
        }}
        onConfirm={remove}
      />
    </div>
  );
}
