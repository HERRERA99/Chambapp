import type { Project, Task, TimeEntry } from '../../../domain/models';
import { DateTime } from 'luxon';
import { formatClock, formatTime } from '../../../domain/time';
import { Button, IconButton } from '../../../shared/ui/Button';
import { DataTable } from '../../../shared/ui/DataTable';
import { Badge } from '../../../shared/ui/Panel';
import { OdooLink } from '../../tasks/components/OdooLink';
import { tx } from '../../../i18n/tx';
import { formatDate } from '../../../i18n/format';
import { TaskAnalyticAccount } from '../../tasks/components/TaskAnalyticAccount';
import { TaskAliasTag } from '../../tasks/components/TaskAliasTag';

export function EntriesTable({
  entries,
  projects,
  tasks,
  elapsedSeconds,
  busy,
  onStop,
  onEdit,
  onDelete,
  onSplit,
  onOdooChange,
  onAssign,
  lockReason = () => null,
}: {
  entries: TimeEntry[];
  projects: Project[];
  tasks: Task[];
  elapsedSeconds: number;
  busy: boolean;
  onStop: () => void;
  onEdit: (entry: TimeEntry) => void;
  onDelete: (entry: TimeEntry) => void;
  /** Split a finished entry in two (the dialog explains when it cannot). */
  onSplit?: (entry: TimeEntry) => void;
  onOdooChange: (entry: TimeEntry, checked: boolean) => void;
  /** Opens the task picker of an entry without task. */
  onAssign?: (entry: TimeEntry) => void;
  /** Why an entry cannot change now (being sent to Odoo); null when it can. */
  lockReason?: (entry: TimeEntry) => string | null;
}) {
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  return (
    <DataTable
      caption={tx('Partes de horas registrados')}
      headers={[
        'Fecha / Zona',
        'Proyecto & Tarea',
        'Inicio exacto',
        'Fin exacto',
        'Dur. real',
        'Dur. imputada',
        'Descripción',
        'Estado',
        tx('Imputado en Odoo'),
        'Acciones',
      ]}
    >
      {entries.map((entry) => {
        const locked = lockReason(entry);
        const task = entry.tarea_id === null ? undefined : taskById.get(entry.tarea_id);
        const withoutTask = entry.tarea_id === null;
        return (
          <tr key={entry.id} className={!entry.fin_en ? 'data-table__live' : ''}>
            <td>
              <strong>{formatDate(entry.fecha, entry.zona_horaria)}</strong>
              <span className="cell-detail">{entry.zona_horaria}</span>
            </td>
            <td>
              {withoutTask ? (
                <>
                  <Badge tone="warning">{tx('Sin tarea')}</Badge>
                  {onAssign ? (
                    <Button
                      variant="ghost"
                      icon="tasks"
                      disabled={busy}
                      onClick={() => onAssign(entry)}
                    >
                      {tx('Asignar tarea')}
                    </Button>
                  ) : null}
                </>
              ) : (
                <>
                  <strong>
                    {(entry.proyecto_id && projectById.get(entry.proyecto_id)?.nombre) ??
                      tx('Proyecto no disponible')}
                  </strong>
                  <span className="cell-detail">
                    <TaskAliasTag alias={task?.alias} />
                    {task?.titulo ?? tx('Tarea no disponible')}
                  </span>
                  <TaskAnalyticAccount task={task} />
                  <OdooLink task={task} className="odoo-entry-reference" />
                </>
              )}
            </td>
            <td className="mono nowrap">{formatTime(entry.inicio_en, entry.zona_horaria)}</td>
            <td className="mono nowrap">
              {entry.fin_en ? formatTime(entry.fin_en, entry.zona_horaria) : tx('En curso')}
              {entry.fin_en &&
              DateTime.fromISO(entry.fin_en, { zone: entry.zona_horaria }).toISODate() !==
                entry.fecha ? (
                <span className="cell-detail">{formatDate(entry.fin_en, entry.zona_horaria)}</span>
              ) : null}
            </td>
            <td className="mono nowrap">
              {formatClock(entry.fin_en ? (entry.duracion_real_segundos ?? 0) : elapsedSeconds)}
              {!entry.fin_en ? <span className="cell-detail">{tx('Provisional')}</span> : null}
            </td>
            <td className="mono nowrap accent">
              {entry.fin_en ? formatClock(entry.duracion_imputada_segundos ?? 0) : tx('Pendiente')}
              <span className="cell-detail">
                {entry.intervalo_redondeo_minutos
                  ? tx('R{{0}} · duración', { 0: entry.intervalo_redondeo_minutos })
                  : tx('Sin redondeo')}
              </span>
            </td>
            <td className="cell-notes">{entry.descripcion || '—'}</td>
            <td>
              <Badge tone={entry.fin_en ? 'neutral' : 'accent'}>
                {entry.fin_en ? tx('Finalizado') : tx('En curso')}
              </Badge>
            </td>
            <td>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={entry.imputado_en_odoo}
                  disabled={busy || !entry.fin_en || !!locked || withoutTask}
                  aria-label={tx('Imputado en Odoo: parte del {{0}} a las {{1}}', {
                    0: entry.fecha,
                    1: formatTime(entry.inicio_en, entry.zona_horaria),
                  })}
                  onChange={(event) => onOdooChange(entry, event.target.checked)}
                />
                {entry.imputado_en_odoo ? tx('Imputado') : tx('Pendiente')}
              </label>
              {!entry.fin_en ? (
                <span className="cell-detail">{tx('Finaliza el parte para marcarlo')}</span>
              ) : withoutTask ? (
                <span className="cell-detail">{tx('Asigna una tarea para marcarlo')}</span>
              ) : null}
              {locked ? <span className="cell-detail">{tx('Enviando a Odoo…')}</span> : null}
            </td>
            <td>
              {entry.fin_en ? (
                <div className="actions">
                  <IconButton
                    icon="edit"
                    label={tx('Editar parte del {{0}} a las {{1}}', {
                      0: entry.fecha,
                      1: formatTime(entry.inicio_en, entry.zona_horaria),
                    })}
                    disabled={busy || !!locked}
                    title={locked ?? undefined}
                    onClick={() => onEdit(entry)}
                  />
                  {onSplit ? (
                    <IconButton
                      icon="scissors"
                      label={tx('Dividir parte del {{0}} a las {{1}}', {
                        0: entry.fecha,
                        1: formatTime(entry.inicio_en, entry.zona_horaria),
                      })}
                      disabled={busy || !!locked}
                      title={locked ?? undefined}
                      onClick={() => onSplit(entry)}
                    />
                  ) : null}
                  <IconButton
                    icon="trash"
                    label={tx('Eliminar parte del {{0}} a las {{1}}', {
                      0: entry.fecha,
                      1: formatTime(entry.inicio_en, entry.zona_horaria),
                    })}
                    disabled={busy || !!locked}
                    title={locked ?? undefined}
                    onClick={() => onDelete(entry)}
                  />
                </div>
              ) : (
                <Button variant="primary" disabled={busy} onClick={onStop}>
                  {tx('Detener')}
                </Button>
              )}
            </td>
          </tr>
        );
      })}
    </DataTable>
  );
}
