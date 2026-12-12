import { OdooEntryStatus } from '../../time-entries/components/OdooEntryStatus';
import { formatDuration, formatTime } from '../../../domain/time';
import { DataTable } from '../../../shared/ui/DataTable';
import { Panel } from '../../../shared/ui/Panel';
import { OdooLink } from '../../tasks/components/OdooLink';
import type { CalendarDay, WeekBlock } from '../week.model';
import { tx } from '../../../i18n/tx';
import { TaskAnalyticAccount } from '../../tasks/components/TaskAnalyticAccount';
import { TaskAliasTag } from '../../tasks/components/TaskAliasTag';

export function WeekReport({
  days,
  entries,
}: {
  days: readonly CalendarDay[];
  entries: readonly WeekBlock[];
}) {
  return (
    <div className="week-print-report">
      <Panel title={tx('Detalle de jornadas')}>
        <DataTable
          caption={tx('Objetivos y horas fichadas por jornada')}
          headers={['Fecha', 'Objetivo', 'Fichado', tx('En curso')]}
        >
          {days.map((day) => (
            <tr key={day.date}>
              <td>
                {day.date}
                {day.absences.length ? (
                  <>
                    <br />
                    {day.absences.map((absence) => absence.titulo).join(' · ')}
                  </>
                ) : null}
              </td>
              <td>{formatDuration(day.targetSeconds)}</td>
              <td>{formatDuration(day.workedSeconds)}</td>
              <td>{formatDuration(day.provisionalSeconds)}</td>
            </tr>
          ))}
        </DataTable>
      </Panel>
      <Panel title={tx('Partes de la semana')}>
        <DataTable
          caption={tx('Inicio y fin exactos; el redondeo se aplica a la duración')}
          headers={[
            'Fecha',
            'Proyecto / tarea',
            'Inicio / fin',
            'Real',
            'Imputado',
            tx('Estado en Odoo'),
          ]}
        >
          {entries.map(({ entry, task, project }) => (
            <tr key={entry.id}>
              <td>{entry.fecha}</td>
              <td>
                {project?.nombre}
                <br />
                <TaskAliasTag alias={task?.alias} />
                {task?.titulo}
                <br />
                <TaskAnalyticAccount task={task} />
                <OdooLink task={task} />
              </td>
              <td>
                {formatTime(entry.inicio_en, entry.zona_horaria)} –{' '}
                {entry.fin_en ? formatTime(entry.fin_en, entry.zona_horaria) : tx('En curso')}
                <br />
                {entry.zona_horaria}
              </td>
              <td>
                {entry.fin_en
                  ? formatDuration(entry.duracion_real_segundos ?? 0)
                  : tx('Provisional')}
              </td>
              <td>
                {entry.fin_en
                  ? formatDuration(entry.duracion_imputada_segundos ?? 0)
                  : tx('Pendiente')}
              </td>
              <td>
                <OdooEntryStatus entry={entry} />
              </td>
            </tr>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}
