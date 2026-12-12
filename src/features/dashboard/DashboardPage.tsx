import { useMemo, useState } from 'react';
import { RemindersBanner } from '../reminders/RemindersBanner';
import { DateTime } from 'luxon';
import { Link, useSearchParams } from 'react-router-dom';
import type { TimeEntry } from '../../domain/models';
import { formatDuration, formatTime } from '../../domain/time';

import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { Button, ButtonLink, IconButton } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { Badge, Panel } from '../../shared/ui/Panel';
import { StatGrid } from '../../shared/ui/StatGrid';
import { BreakModal } from '../breaks/BreakModal';
import { AttendanceControls } from '../attendance/AttendanceControls';
import { useAttendance } from '../attendance/useAttendance';
import { formatHoursMinutes } from '../extension/protocol';
import { OdooLink } from '../tasks/components/OdooLink';
import { TaskAliasTag } from '../tasks/components/TaskAliasTag';
import { EntryModal } from '../time-entries/components/EntryModal';
import { OdooEntryStatus } from '../time-entries/components/OdooEntryStatus';
import { TimerDisplay } from '../tracker/TimerDisplay';
import { useTracker } from '../tracker/useTracker';
import { useWorkspace } from '../workspace/useWorkspace';
import type { DashboardExit, DashboardToday } from './dashboardSelectors';
import {
  dashboardSummary,
  formatDashboardPercent,
  isValidIsoDate,
  parseDashboardDate,
  shiftDashboardDate,
} from './dashboardSelectors';
import './dashboard.css';
import { tx } from '../../i18n/tx';
import { formatDate, formatDashboardDayTitle } from '../../i18n/format';
import { translateError } from '../../i18n/errors';

function hoursMinutes(seconds: number) {
  return formatHoursMinutes(Math.floor(seconds / 60));
}

/** The first card: what is clocked and what is left to clock for the day's target. */
function clockedStat(
  day: Pick<
    DashboardToday,
    'workedSeconds' | 'targetSeconds' | 'remainingSeconds' | 'extraSeconds' | 'provisional'
  >,
  past: boolean,
) {
  const base = {
    label: tx('Fichado'),
    value: hoursMinutes(day.workedSeconds),
    icon: 'clock' as const,
  };
  const target = hoursMinutes(day.targetSeconds);
  if (!day.targetSeconds)
    return {
      ...base,
      detail: day.provisional ? tx('Provisional: jornada abierta') : tx('Entradas y salidas'),
    };
  if (day.remainingSeconds > 0)
    return {
      ...base,
      detail: past
        ? tx('Faltaron {{0}} de {{1}}', { 0: hoursMinutes(day.remainingSeconds), 1: target })
        : tx('Te quedan {{0}} por fichar de {{1}}', {
            0: hoursMinutes(day.remainingSeconds),
            1: target,
          }),
    };
  return {
    ...base,
    detail:
      day.extraSeconds >= 60
        ? tx('Jornada de {{0}} completa · {{1}} de más', {
            0: target,
            1: hoursMinutes(day.extraSeconds),
          })
        : tx('Jornada de {{0}} completa', { 0: target }),
    tone: 'success' as const,
  };
}

/** «+2h 05min» / «−1h 10min»: the week's balance as shown in the exit card. */
function signedHoursMinutes(seconds: number) {
  return `${seconds < 0 ? '−' : '+'}${hoursMinutes(Math.abs(seconds))}`;
}

/**
 * The fourth card: when the workday is expected to end (see estimateExit). The target
 * already carries the week's balance, so a Friday after two extra hours ends earlier.
 */
function exitStat(exit: DashboardExit, zone: string) {
  const at = exit.at ? formatTime(exit.at, zone) : '—';
  const target = hoursMinutes(exit.targetSeconds);
  const base = { label: tx('Salida estimada'), icon: 'logout' as const };
  // Only worth mentioning once it moves the exit by a minute or more.
  const balanced = Math.abs(exit.balanceSeconds) >= 60;
  const withBalance = (detail: string) =>
    balanced
      ? `${detail} · ${tx('saldo semanal {{0}}', { 0: signedHoursMinutes(exit.balanceSeconds) })}`
      : detail;
  switch (exit.kind) {
    case 'estimated':
      return {
        ...base,
        value: at,
        detail: withBalance(
          balanced
            ? tx('Si sigues fichado · hoy {{0}}', { 0: target })
            : tx('Si sigues fichado · jornada de {{0}}', { 0: target }),
        ),
      };
    case 'paused':
      return {
        ...base,
        value: at,
        detail: withBalance(
          tx('Si vuelves a fichar ahora · quedan {{0}}', {
            0: hoursMinutes(exit.remainingSeconds),
          }),
        ),
      };
    case 'not-started':
      return {
        ...base,
        value: at,
        detail: withBalance(tx('Si entras ahora · objetivo {{0}}', { 0: target })),
      };
    case 'done':
      if (!exit.at)
        return {
          ...base,
          value: tx('Cubierta'),
          detail: tx('La semana ya cubre hoy · saldo semanal {{0}}', {
            0: signedHoursMinutes(exit.balanceSeconds),
          }),
          tone: 'success' as const,
        };
      return {
        ...base,
        value: at,
        detail: withBalance(tx('Objetivo de {{0}} cumplido', { 0: target })),
        tone: 'success' as const,
      };
    case 'past':
      return { ...base, label: tx('Salida'), value: at, detail: tx('Último fichaje del día') };
    default:
      return { ...base, value: '—', detail: tx('Sin objetivo para este día') };
  }
}

export default function DashboardPage() {
  const { data } = useWorkspace();
  const tracker = useTracker();
  const attendance = useAttendance();
  const notify = useFeedback();
  const [search, setSearch] = useSearchParams();
  const [editor, setEditor] = useState<TimeEntry | 'new' | null>(null);
  const [breakOpen, setBreakOpen] = useState(false);
  const zone = data?.profile.zona_horaria ?? 'Europe/Madrid';
  const today = DateTime.fromISO(attendance.now, { zone }).toISODate()!;
  const selectedDate = parseDashboardDate(search.get('fecha'), today);
  const isToday = selectedDate === today;
  // The running task counts towards the day's percentage before it is stopped.
  const liveSeconds =
    tracker.active && tracker.active.fecha === selectedDate ? tracker.elapsedSeconds : 0;
  const summary = useMemo(
    () => (data ? dashboardSummary(data, today, attendance.now, selectedDate, liveSeconds) : null),
    [data, today, attendance.now, selectedDate, liveSeconds],
  );
  if (!data || !summary) return null;

  const { profile, entries, tasks, projects } = data;
  const { today: daySummary, alerts } = summary;
  const dayTitle = formatDashboardDayTitle(selectedDate, today);
  const activeTask = tasks.find((task) => task.id === tracker.active?.tarea_id);
  const activeProject = projects.find((project) => project.id === activeTask?.proyecto_id);
  const available = tasks.filter(
    (task) =>
      !task.archivado_en &&
      task.estado !== 'completada' &&
      projects.some((project) => project.id === task.proyecto_id && !project.archivado_en),
  );
  const priority = [...available]
    .sort((a, b) => Number(b.id === activeTask?.id) - Number(a.id === activeTask?.id))
    .slice(0, 4);
  const taskTotals = new Map<string, number>();
  for (const entry of entries)
    if (!entry.eliminado_en && entry.fin_en && entry.tarea_id !== null)
      taskTotals.set(
        entry.tarea_id,
        (taskTotals.get(entry.tarea_id) ?? 0) + (entry.duracion_imputada_segundos ?? 0),
      );
  const dayEntries = entries.filter(
    (entry) => !entry.eliminado_en && entry.fecha === selectedDate && entry.fin_en,
  );

  function selectDate(value: string) {
    if (!isValidIsoDate(value)) return;
    const next = new URLSearchParams(search);
    if (value === today) next.delete('fecha');
    else next.set('fecha', value);
    if (next.toString() === search.toString()) return;
    setSearch(next);
  }

  function moveDay(days: number) {
    selectDate(shiftDashboardDate(selectedDate, days));
  }

  async function toggleTask(id: string) {
    try {
      if (tracker.active?.tarea_id === id) await tracker.stop();
      else await tracker.start(id);
    } catch (cause) {
      notify(translateError(cause));
    }
  }

  return (
    <div className="page-stack">
      <header className="page-header dashboard-header">
        <div>
          <p className="eyebrow">{tx('Tu jornada')}</p>
          <h1>
            {isToday
              ? tx('Hola, {{0}}', { 0: profile.nombre.split(' ')[0] || 'de nuevo' })
              : dayTitle}
          </h1>
          <div className="dashboard-header__meta">
            {isToday ? (
              <p className="page-description">{formatDate(selectedDate, profile.zona_horaria)}</p>
            ) : null}
            <div className="dashboard-day-nav" role="group" aria-label={tx('Cambiar de día')}>
              <IconButton icon="left" label={tx('Día anterior')} onClick={() => moveDay(-1)} />
              <Button variant="ghost" disabled={isToday} onClick={() => selectDate(today)}>
                {tx('Hoy')}
              </Button>
              <IconButton icon="right" label={tx('Día siguiente')} onClick={() => moveDay(1)} />
              <input
                type="date"
                className="dashboard-day-nav__input mono"
                aria-label={tx('Ir a fecha')}
                value={selectedDate}
                onChange={(event) => selectDate(event.target.value)}
              />
            </div>
          </div>
        </div>
        <div className="page-actions">
          <ButtonLink to="/semana" icon="calendarRange">
            {tx('Ver semana')}
          </ButtonLink>
          <Button icon="coffee" onClick={() => setBreakOpen(true)}>
            {tx('Descanso')}
          </Button>
          <Button icon="plus" variant="primary" onClick={() => setEditor('new')}>
            {tx('Nuevo registro')}
          </Button>
        </div>
      </header>
      {isToday ? <RemindersBanner /> : null}
      <Panel
        title={tx('Entrada y salida de jornada')}
        icon="clock"
        className="dashboard-attendance"
        action={
          !isToday ? (
            <span className="dashboard-live-note muted">
              {tx('Fichar y el cronómetro usan la hora actual')}
            </span>
          ) : undefined
        }
      >
        <AttendanceControls />
      </Panel>
      <StatGrid
        stats={[
          clockedStat(daySummary, selectedDate < today),
          {
            label: tx('Imputado'),
            value: hoursMinutes(daySummary.imputedSeconds),
            detail: tx('Redondeado por tarea, como en Odoo'),
            icon: 'wallet',
            accent: true,
          },
          {
            label: tx('% del día'),
            value: formatDashboardPercent(daySummary.imputedPercent),
            detail: daySummary.liveSeconds
              ? tx('Imputado sobre fichado, con la tarea en curso')
              : tx('Imputado sobre fichado'),
            icon: 'gauge',
            tone: daySummary.tone,
          },
          exitStat(daySummary.exit, zone),
        ]}
      />
      {alerts.length ? (
        <ul className="dashboard-alerts" aria-label={tx('Avisos de la semana')}>
          {alerts.map((alert) => (
            <li key={alert.id}>
              <Link to="/semana" className="dashboard-alert" data-tone={alert.tone}>
                <Icon name={alert.kind === 'odoo' ? 'send' : 'gauge'} size={15} />
                <span>{tx(alert.label)}</span>
                <Icon name="arrow" size={14} className="dashboard-alert__arrow" />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <section className="tracker-hero">
        <div className="tracker-hero__details">
          <Badge tone={tracker.active ? 'accent' : 'neutral'}>
            {tracker.active ? (
              <>
                <span className="status-dot" /> {tx('En curso')}
              </>
            ) : tracker.pausedTaskId ? (
              'Pausado'
            ) : (
              tx('Listo para empezar')
            )}
          </Badge>
          <p className="eyebrow">{activeProject?.nombre ?? tx('Tu espacio de trabajo')}</p>
          <TaskAliasTag alias={activeTask?.alias} block />
          <h2>{activeTask?.titulo ?? tx('Selecciona una tarea y registra tu tiempo')}</h2>
          <OdooLink task={activeTask} />
          <p className="mono muted">
            <Icon name="clock" size={13} />{' '}
            {tracker.active
              ? tx('Inicio exacto: {{0}}', {
                  0: formatTime(tracker.active.inicio_en, tracker.active.zona_horaria),
                })
              : tx('Cada sesión conserva su inicio y fin exactos.')}
          </p>
        </div>
        <TimerDisplay />
      </section>
      <div className="two-columns">
        <Panel
          title={tx('Tareas pendientes')}
          icon="tasks"
          action={<span className="mono dim">{tx('{{0}} tareas', { 0: available.length })}</span>}
        >
          <div className="task-list">
            {priority.length ? (
              priority.map((task) => (
                <div className="task-row" key={task.id}>
                  <IconButton
                    icon={task.id === activeTask?.id ? 'stop' : 'play'}
                    label={`${task.id === activeTask?.id ? 'Detener' : 'Iniciar'}: ${task.titulo}`}
                    disabled={
                      tracker.busy ||
                      tracker.pending ||
                      (!!tracker.active && task.id !== activeTask?.id)
                    }
                    onClick={() => void toggleTask(task.id)}
                    className={task.id === activeTask?.id ? 'icon-button--accent' : ''}
                  />
                  <div className="task-row__text">
                    {task.id === activeTask?.id ? (
                      <span className="eyebrow accent">{tx('En curso')}</span>
                    ) : null}
                    <Link to="/tareas">
                      <TaskAliasTag alias={task.alias} />
                      <strong>{task.titulo}</strong>
                    </Link>
                    <OdooLink task={task} />
                    <span className="muted mono">
                      {projects.find((project) => project.id === task.proyecto_id)?.nombre}
                    </span>
                  </div>
                  <span className="mono">{formatDuration(taskTotals.get(task.id) ?? 0)}</span>
                </div>
              ))
            ) : (
              <div className="empty-state">
                <Icon name="tasks" size={30} />
                <p className="muted">{tx('Crea un proyecto y una tarea para empezar.')}</p>
                <ButtonLink to="/tareas">{tx('Abrir tareas')}</ButtonLink>
              </div>
            )}
          </div>
          <Link className="text-link" to="/tareas">
            {tx('Ver todas las tareas')} <Icon name="arrow" size={14} />
          </Link>
        </Panel>
        <Panel
          title={isToday ? tx('Partes registrados hoy') : tx('Partes del día')}
          icon="clock"
          action={
            <span className="mono accent">
              {tx('Total: {{0}}', { 0: formatDuration(daySummary.imputedSeconds) })}
            </span>
          }
        >
          {dayEntries.length ? (
            dayEntries.slice(0, 4).map((entry) => {
              const entryTask =
                entry.tarea_id === null
                  ? undefined
                  : tasks.find((task) => task.id === entry.tarea_id);
              return (
                <div className="entry-summary" key={entry.id}>
                  <div>
                    <strong className="mono">
                      {formatTime(entry.inicio_en, entry.zona_horaria)} —{' '}
                      {formatTime(entry.fin_en!, entry.zona_horaria)}
                    </strong>
                    <span className="muted">
                      {projects.find((project) => project.id === entry.proyecto_id)?.nombre}
                    </span>
                    <p>
                      <TaskAliasTag alias={entryTask?.alias} />
                      {entry.tarea_id === null ? tx('Sin tarea') : entryTask?.titulo}
                    </p>
                    <OdooEntryStatus entry={entry} />
                    <OdooLink task={entryTask} />
                    <span className="mono dim entry-summary__duration">
                      {tx('Real: {{0}}', { 0: formatDuration(entry.duracion_real_segundos ?? 0) })}{' '}
                      <span className="accent">
                        {tx('· Imputado: {{0}}', {
                          0: formatDuration(entry.duracion_imputada_segundos ?? 0),
                        })}
                      </span>
                    </span>
                  </div>
                  <IconButton
                    icon="edit"
                    label={tx('Editar parte')}
                    onClick={() => setEditor(entry)}
                  />
                </div>
              );
            })
          ) : (
            <p className="muted section-intro">
              {isToday
                ? tx('Todavía no hay partes cerrados hoy.')
                : tx('No hay partes cerrados este día.')}
            </p>
          )}
          {tracker.active && tracker.active.fecha === selectedDate ? (
            <div className="entry-summary entry-summary--live">
              <span className="status-dot" />
              <div>
                <strong>{tx('Tramo en curso')}</strong>
                <OdooEntryStatus entry={tracker.active} />
                <p className="muted">{tx('Duración provisional; se consolida al detener.')}</p>
              </div>
              <Badge tone="accent">{formatDuration(tracker.elapsedSeconds)}</Badge>
            </div>
          ) : null}
          <Link className="text-link" to="/partes-de-horas">
            {tx('Abrir partes de horas')} <Icon name="arrow" size={14} />
          </Link>
        </Panel>
      </div>
      {breakOpen ? <BreakModal date={selectedDate} onClose={() => setBreakOpen(false)} /> : null}
      <EntryModal
        open={editor !== null}
        entry={editor && editor !== 'new' ? editor : null}
        date={editor === 'new' ? selectedDate : undefined}
        onClose={() => setEditor(null)}
      />
    </div>
  );
}
