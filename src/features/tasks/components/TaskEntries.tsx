import { OdooEntryStatus } from '../../time-entries/components/OdooEntryStatus';
import type { Task, TimeEntry } from '../../../domain/models';
import { formatDuration, formatTime } from '../../../domain/time';
import { Panel, Badge } from '../../../shared/ui/Panel';
import { Icon } from '../../../shared/ui/Icon';
import { Button, IconButton } from '../../../shared/ui/Button';
import { entryTotals } from '../../time-entries/entryTotals';
import { OdooLink } from './OdooLink';
import { tx } from '../../../i18n/tx';
import { formatDate } from '../../../i18n/format';

export function TaskEntries({
  task,
  entries,
  elapsedSeconds,
  canCreate,
  onCreate,
  onEdit,
}: {
  task: Task;
  entries: TimeEntry[];
  elapsedSeconds: number;
  canCreate: boolean;
  onCreate: () => void;
  onEdit: (entry: TimeEntry) => void;
}) {
  const grouped = new Map<string, TimeEntry[]>();
  for (const entry of entries) {
    const sessions = grouped.get(entry.fecha) ?? [];
    sessions.push(entry);
    grouped.set(entry.fecha, sessions);
  }
  const dates = [...grouped.keys()].sort().reverse();
  return (
    <Panel
      title={tx('Partes de horas por jornada')}
      icon="calendar"
      action={
        <Button icon="plus" disabled={!canCreate} onClick={onCreate}>
          {tx('Añadir parte manual')}
        </Button>
      }
    >
      {dates.length ? (
        dates.map((date) => {
          const sessions = (grouped.get(date) ?? []).sort((a, b) =>
            b.inicio_en.localeCompare(a.inicio_en),
          );
          const total = entryTotals(sessions);
          return (
            <div className="day-group" key={date}>
              <div className="day-group__header">
                <div>
                  <strong>{formatDate(date, sessions[0]?.zona_horaria)}</strong>
                  <span className="cell-detail">
                    {tx('{{0}} partes · {{1}}', {
                      0: sessions.length,
                      1: sessions[0]?.zona_horaria,
                    })}
                  </span>
                </div>
                <span className="mono">
                  {tx('{{0}} imputadas', { 0: formatDuration(total.logged) })}
                </span>
              </div>
              {sessions.map((entry) => (
                <div
                  className={`session-row ${entry.fin_en ? '' : 'session-row--active'}`}
                  key={entry.id}
                >
                  <Icon name={entry.fin_en ? 'clock' : 'timer'} />
                  <div>
                    <div className="actions">
                      <strong>{tx('Sesión de trabajo')}</strong>
                      <OdooEntryStatus entry={entry} />
                      <span className="mono dim">
                        {formatTime(entry.inicio_en, entry.zona_horaria)} –{' '}
                        {entry.fin_en
                          ? formatTime(entry.fin_en, entry.zona_horaria)
                          : tx('En curso')}
                      </span>
                    </div>
                    <p className="muted">{entry.descripcion || tx('Sin descripción')}</p>
                    <OdooLink task={task} className="odoo-entry-reference" />
                    {entry.fin_en ? (
                      <span className="field__hint">
                        {tx('Real: {{0}} ·', {
                          0: formatDuration(entry.duracion_real_segundos ?? 0),
                        })}{' '}
                        {entry.intervalo_redondeo_minutos
                          ? tx('Redondeo {{0}} min', { 0: entry.intervalo_redondeo_minutos })
                          : tx('Sin redondeo')}
                      </span>
                    ) : (
                      <Badge tone="accent">{tx('Cronómetro activo')}</Badge>
                    )}
                  </div>
                  <div className="session-row__duration">
                    <span className="eyebrow">
                      {entry.fin_en ? tx('Imputado') : tx('Provisional · real')}
                    </span>
                    <strong className="mono">
                      {formatDuration(
                        entry.fin_en ? (entry.duracion_imputada_segundos ?? 0) : elapsedSeconds,
                      )}
                    </strong>
                  </div>
                  {entry.fin_en ? (
                    <IconButton
                      icon="edit"
                      label={tx('Editar sesión del {{0}} a las {{1}}', {
                        0: date,
                        1: formatTime(entry.inicio_en, entry.zona_horaria),
                      })}
                      onClick={() => onEdit(entry)}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          );
        })
      ) : (
        <div className="empty-state">
          <Icon name="file" size={32} />
          <h3>{tx('Esta tarea aún no tiene partes')}</h3>
          <p className="muted">{tx('Inicia el cronómetro o registra un intervalo manual.')}</p>
        </div>
      )}
    </Panel>
  );
}
