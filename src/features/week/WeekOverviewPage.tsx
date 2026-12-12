import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { DateTime } from 'luxon';
import { mondayForDate } from '../../domain/time';
import type { Break } from '../../domain/models';
import { Button, ButtonLink, IconButton } from '../../shared/ui/Button';
import { DataTable } from '../../shared/ui/DataTable';
import { Icon } from '../../shared/ui/Icon';
import { Notice, Panel } from '../../shared/ui/Panel';
import { StatGrid } from '../../shared/ui/StatGrid';
import { AttendanceChart } from '../attendance/AttendanceChart';
import { HeraDayBadge, HeraDayDetails } from '../attendance/AttendanceHeraRequests';
import { useAttendance } from '../attendance/useAttendance';
import type { HeraChangeRequest } from '../extension/heraRequests';
import { formatHoursMinutes } from '../extension/protocol';
import { useExtension } from '../extension/useExtension';
import { EntryModal } from '../time-entries/components/EntryModal';
import { BreakModal } from '../breaks/BreakModal';
import { TimesheetGroups } from '../timesheet/components/TimesheetGroups';
import { useTimesheetOdoo } from '../timesheet/useTimesheetOdoo';
import { useCommand } from '../workspace/useCommand';
import { useWorkspace } from '../workspace/useWorkspace';
import { WeekReport } from './components/WeekReport';
import { DayTimeline } from './components/DayTimeline';
import { buildDayTimeline, formatReadableDuration } from './components/dayTimeline.model';
import { exportWeekCsv } from './exportWeekCsv';
import { buildWeekOverview } from './weekOverview.model';
import '../timesheet/timesheet.css';
import './week.css';
import './weekOverview.css';
import { tx } from '../../i18n/tx';
import { currentLocale } from '../../i18n';

const percentFormat = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });

function percentLabel(value: number | null) {
  return value === null ? '—' : `${percentFormat.format(value)}%`;
}

function hoursMinutes(seconds: number) {
  return formatHoursMinutes(Math.floor(seconds / 60));
}

function formatClockShort(iso: string, zone: string) {
  return DateTime.fromISO(iso, { zone }).toFormat('HH:mm');
}

function weekLabel(monday: string) {
  const start = DateTime.fromISO(monday, { zone: 'UTC' }).setLocale(currentLocale());
  const end = start.plus({ days: 6 });
  const first = start.toFormat(
    start.year !== end.year ? 'd LLL yyyy' : start.month === end.month ? 'd' : 'd LLL',
  );
  return tx('Semana del {{0}} al {{1}}', { 0: first, 1: end.toFormat('d LLL') });
}

function useGenerateWeek(monday: string, missingDays: number) {
  const { run, pending } = useCommand();
  const opened = useRef({ monday, attempted: false });
  const [error, setError] = useState<{ monday: string; message: string } | null>(null);

  async function generate() {
    opened.current.attempted = true;
    try {
      await run('generar_semana', { lunes: monday });
      setError(null);
    } catch (cause) {
      setError({
        monday,
        message: cause instanceof Error ? cause.message : tx('No se pudo generar la semana.'),
      });
    }
  }

  useEffect(() => {
    if (opened.current.monday !== monday) opened.current = { monday, attempted: false };
    if (missingDays && !pending && !opened.current.attempted) void generate();
  });

  return {
    error: missingDays && !pending && error?.monday === monday ? tx(error.message) : null,
    retry: generate,
  };
}

export default function WeekOverviewPage() {
  const { data, isLoading, error, reload } = useWorkspace();
  const { now } = useAttendance();
  const { heraRequests } = useExtension();
  const [selectedMonday, setSelectedMonday] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>();
  const [entryDate, setEntryDate] = useState<string | null>(null);
  const [breakDate, setBreakDate] = useState<string | null>(null);
  // Task cards of the open day and the timeline share these.
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [hoveredGroup, setHoveredGroup] = useState<string | null>(null);
  function toggleGroup(key: string) {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  const [breakItem, setBreakItem] = useState<{ date: string; item: Break } | null>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const zone = data?.profile.zona_horaria ?? 'Europe/Madrid';
  const today = DateTime.fromISO(now, { zone }).toISODate()!;
  const currentMonday = mondayForDate(today);
  const monday = selectedMonday ?? currentMonday;
  const title = weekLabel(monday);
  const week = useMemo(
    () => (data ? buildWeekOverview(data, monday, today, now) : null),
    [data, monday, today, now],
  );
  const generation = useGenerateWeek(monday, week?.missingDays ?? 0);
  const odoo = useTimesheetOdoo(data, week?.timesheetDays ?? [], title);
  const requestsByDate = new Map<string, HeraChangeRequest[]>();
  for (const item of heraRequests?.items ?? []) {
    const items = requestsByDate.get(item.date) ?? [];
    items.push(item);
    requestsByDate.set(item.date, items);
  }

  function navigateWeek(next: string | null) {
    setSelectedMonday(next);
    setSelectedDay(undefined);
  }

  function moveWeek(weeks: number) {
    navigateWeek(DateTime.fromISO(monday, { zone: 'UTC' }).plus({ weeks }).toISODate()!);
  }

  function closeMenu() {
    if (menu.current) {
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    }
  }

  if (isLoading && !week) return <p role="status">{tx('Cargando tu semana…')}</p>;
  if (!week)
    return (
      <Notice title={tx('No se pudo cargar la semana')}>
        {error ? tx(error.message) : null}
        <Button onClick={() => void reload()}>{tx('Reintentar')}</Button>
      </Notice>
    );

  const openDay =
    selectedDay === undefined
      ? week.days.find((day) => day.isToday && day.hasData)?.date
      : selectedDay;
  const hasSendable = odoo.sendableMinutes > 0;
  const sendDisabledReason =
    odoo.weekSendDisabledReason ??
    (!hasSendable ? tx('No hay partes pendientes para enviar a Odoo.') : null);
  const totalEmpty = week.total.imputedPercent === null;
  const summaryDetail =
    week.total.workedSeconds > 0
      ? `Imputado ${hoursMinutes(week.total.imputedSeconds)} · Fichado ${hoursMinutes(week.total.workedSeconds)}${week.targetSeconds > 0 ? ` de ${hoursMinutes(week.targetSeconds)}` : ''}`
      : week.total.imputedSeconds > 0
        ? tx('Imputado {{0}} · Sin fichajes{{1}}', {
            0: hoursMinutes(week.total.imputedSeconds),
            1: week.targetSeconds > 0 ? ` · Objetivo ${hoursMinutes(week.targetSeconds)}` : '',
          })
        : tx('Sin fichajes ni partes esta semana{{0}}', {
            0: week.targetSeconds > 0 ? ` · Objetivo ${hoursMinutes(week.targetSeconds)}` : '',
          });

  return (
    <div className="page-stack week-page week-overview">
      {odoo.dialogs}
      <header className="page-header week-overview__header">
        <div>
          <p className="eyebrow">{tx('Operaciones / Semana')}</p>
          <h1>{title}</h1>
          <div className="dashboard-header__meta">
            <p className="page-description">{summaryDetail}</p>
            <div className="dashboard-day-nav" role="group" aria-label={tx('Cambiar de semana')}>
              <IconButton icon="left" label={tx('Semana anterior')} onClick={() => moveWeek(-1)} />
              <Button
                variant="ghost"
                disabled={monday === currentMonday}
                onClick={() => navigateWeek(null)}
              >
                {tx('Hoy')}
              </Button>
              <IconButton icon="right" label={tx('Semana siguiente')} onClick={() => moveWeek(1)} />
            </div>
          </div>
        </div>
        <div className="page-actions week-overview__tools">
          <Button
            icon="coffee"
            onClick={() => setBreakDate(openDay ?? (monday === currentMonday ? today : monday))}
          >
            {tx('Descanso')}
          </Button>
          <Button
            id="timesheet-send-week"
            icon="send"
            variant="primary"
            disabled={sendDisabledReason !== null}
            title={sendDisabledReason ?? tx('Revisar los partes pendientes de la semana')}
            onClick={odoo.openWeekSend}
          >
            {hasSendable
              ? tx('Enviar a Odoo ({{0}})', { 0: formatHoursMinutes(odoo.sendableMinutes) })
              : tx('Enviar a Odoo')}
          </Button>
          <details
            className="week-overview__menu"
            ref={menu}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                event.currentTarget.open = false;
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeMenu();
            }}
          >
            <summary
              className="icon-button"
              aria-label={tx('Más acciones')}
              title={tx('Más acciones')}
            >
              <Icon name="more" />
            </summary>
            <div className="week-overview__menu-items">
              <Button
                variant="ghost"
                icon="plus"
                disabled={!week.canAdd}
                onClick={() => {
                  closeMenu();
                  setEntryDate(openDay ?? (monday === currentMonday ? today : monday));
                }}
              >
                {tx('Nuevo parte')}
              </Button>
              <Button
                variant="ghost"
                icon="file"
                onClick={() => {
                  closeMenu();
                  window.print();
                }}
              >
                {tx('Imprimir / PDF')}
              </Button>
              <Button
                variant="ghost"
                icon="download"
                disabled={!week.entries.length}
                onClick={() => {
                  closeMenu();
                  exportWeekCsv(monday, week.entries);
                }}
              >
                {tx('Descargar CSV')}
              </Button>
            </div>
          </details>
        </div>
      </header>
      {odoo.batchProgress ? (
        <span className="timesheet__batch-progress" role="status">
          <Icon name="refresh" size={13} />
          {tx('Enviando a Odoo {{0}}/{{1}}…', {
            0: odoo.batchProgress.done,
            1: odoo.batchProgress.total,
          })}
        </span>
      ) : null}
      {error ? (
        <Notice title={tx('No se pudieron actualizar los datos')}>
          {tx(error.message)}
          <Button onClick={() => void reload()}>{tx('Reintentar')}</Button>
        </Notice>
      ) : null}
      {generation.error ? (
        <Notice title={tx('No se pudieron generar las jornadas')}>
          {generation.error}
          <Button variant="ghost" onClick={() => void generation.retry()}>
            {tx('Reintentar')}
          </Button>
        </Notice>
      ) : null}
      {odoo.actionError ? (
        <p role="alert" className="form-error">
          {odoo.actionError}
        </p>
      ) : null}
      <StatGrid
        stats={[
          {
            label: '% imputado',
            value: percentLabel(week.total.imputedPercent),
            detail: totalEmpty ? tx('Sin fichajes esta semana') : tx('Imputado sobre fichado'),
            icon: 'gauge',
            tone: week.total.tone,
          },
          {
            label: tx('Fichado'),
            value: hoursMinutes(week.total.workedSeconds),
            detail:
              week.targetSeconds > 0
                ? tx('de {{0}} de jornada{{1}}', {
                    0: hoursMinutes(week.targetSeconds),
                    1:
                      week.personalSeconds > 0
                        ? ` (−${hoursMinutes(week.personalSeconds)} asuntos propios)`
                        : '',
                  })
                : tx('Sin objetivo semanal'),
            icon: 'clock',
            ...(week.targetSeconds > 0
              ? {
                  progress: Math.min(100, (week.total.workedSeconds * 100) / week.targetSeconds),
                }
              : {}),
          },
          {
            label: tx('Imputado'),
            value: hoursMinutes(week.total.imputedSeconds),
            detail: tx('Redondeado por tarea y día, como en Odoo'),
            icon: 'wallet',
            accent: true,
          },
          {
            label: tx('Descansos'),
            value: hoursMinutes(week.breakSeconds),
            detail: hasSendable
              ? tx('{{0}} pendientes de enviar a Odoo', {
                  0: formatHoursMinutes(odoo.sendableMinutes),
                })
              : tx('Nada pendiente de enviar a Odoo'),
            icon: 'coffee',
          },
        ]}
      />
      <Panel className="week-overview__chart">
        <AttendanceChart
          days={week.days}
          today={today}
          selected={openDay ?? null}
          onSelect={(date) => {
            setSelectedDay(openDay === date ? null : date);
            // Bring the opened day into view (after it renders).
            requestAnimationFrame(() =>
              document
                .getElementById(`week-detail-${date}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
            );
          }}
        />
      </Panel>
      <Panel className="table-panel week-overview__days">
        <DataTable
          caption={tx('Balance de la semana por día')}
          headers={['Día', 'Fichado', 'Imputado', '%', 'Odoo']}
        >
          {week.days.map((day) => {
            const expanded = openDay === day.date;
            const detailId = `week-detail-${day.date}`;
            const requests = requestsByDate.get(day.date) ?? [];
            const toggle = () => setSelectedDay(expanded ? null : day.date);
            const dayNumber = Number(day.date.slice(-2));
            const groupOf = new Map(
              (day.sheetDay?.groups ?? []).flatMap((group) =>
                group.entries.map((entry) => [entry.id, group.key] as const),
              ),
            );
            const timeline = expanded
              ? buildDayTimeline({
                  attendance: day.attendance,
                  entries: (day.sheetDay?.items ?? []).map((item) => ({
                    id: item.entry.id,
                    task: item.alias ? `${item.alias} · ${item.title}` : item.title,
                    start: item.entry.inicio_en,
                    end: item.entry.fin_en,
                    group: groupOf.get(item.entry.id),
                    status: !item.entry.fin_en
                      ? ('running' as const)
                      : item.entry.imputacion_odoo_id
                        ? ('imputed' as const)
                        : ('pending' as const),
                  })),
                  breaks: day.breaks.map((item) => ({
                    id: item.id,
                    start: item.inicio_en,
                    end: item.fin_en,
                  })),
                  zone,
                  now,
                })
              : null;
            const unimputedSeconds = timeline?.unimputedSeconds ?? 0;
            const hasGroups = Boolean(day.sheetDay?.groups.length);
            return (
              <Fragment key={day.date}>
                <tr
                  className={`week-overview__day ${day.isToday ? 'week-overview__day--today' : ''}`}
                  tabIndex={0}
                  aria-current={day.isToday ? 'date' : undefined}
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={toggle}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      toggle();
                    }
                  }}
                >
                  <td className="week-overview__cell-day">
                    <div className="week-overview__day-label">
                      <span className="week-overview__day-name">
                        {day.name} {dayNumber}
                      </span>
                      <HeraDayBadge items={requests} />
                    </div>
                  </td>
                  <td className="week-overview__cell-worked mono" data-label={tx('Fichado')}>
                    <span>{hoursMinutes(day.workedSeconds)}</span>
                    {day.provisional ? <small className="muted">{tx('Provisional')}</small> : null}
                  </td>
                  <td className="week-overview__cell-imputed mono" data-label={tx('Imputado')}>
                    {hoursMinutes(day.imputedSeconds)}
                  </td>
                  <td className="week-overview__cell-percent" data-label="%">
                    {day.imputedPercent === null ? (
                      <span className="mono dim">—</span>
                    ) : (
                      <span
                        className="week-overview__pct-pill mono"
                        data-tone={day.tone ?? undefined}
                      >
                        {percentLabel(day.imputedPercent)}
                      </span>
                    )}
                  </td>
                  <td className="week-overview__cell-odoo" data-label={tx('Odoo')}>
                    <div className="week-overview__odoo">
                      <span className={day.odoo === '—' ? 'dim' : undefined}>{day.odoo}</span>
                      <Icon name="chevron" size={14} className="week-overview__chevron" />
                    </div>
                  </td>
                </tr>
                {expanded ? (
                  <tr className="week-overview__detail">
                    <td colSpan={5} id={detailId}>
                      <div className="week-overview__detail-content">
                        {timeline ? (
                          <DayTimeline
                            timeline={timeline}
                            activeGroups={openGroups}
                            hoveredGroup={hoveredGroup}
                            onHoverGroup={setHoveredGroup}
                            onSelectGroup={(key) => {
                              toggleGroup(key);
                              requestAnimationFrame(() =>
                                document
                                  .querySelector(`[data-group-key="${CSS.escape(key)}"]`)
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
                              );
                            }}
                          />
                        ) : null}
                        <div className="week-overview__detail-columns">
                          <section
                            className="week-overview__detail-block"
                            aria-labelledby={`week-jornada-${day.date}`}
                          >
                            <div className="week-overview__detail-header">
                              <h2 id={`week-jornada-${day.date}`}>{tx('Jornada')}</h2>
                              <ButtonLink
                                to={`/fichajes?fecha=${day.date}`}
                                variant="ghost"
                                icon="edit"
                                className="week-overview__detail-action"
                              >
                                {tx('Corregir')}
                              </ButtonLink>
                            </div>
                            {day.attendance.length ? (
                              <>
                                <ul className="week-overview__attendance">
                                  {day.attendance.map((record) => (
                                    <li key={record.id}>
                                      <span>
                                        {tx('Entrada')}{' '}
                                        <span className="mono">
                                          {formatClockShort(record.start, zone)}
                                        </span>
                                        {' · '}
                                        {record.end ? (
                                          <>
                                            {tx('Salida')}{' '}
                                            <span className="mono">
                                              {formatClockShort(record.end, zone)}
                                            </span>
                                          </>
                                        ) : (
                                          <span className="muted">{tx('Salida pendiente')}</span>
                                        )}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                                <p className="week-overview__attendance-total">
                                  <strong>{formatReadableDuration(day.workedSeconds)}</strong>{' '}
                                  {tx('fichadas')}
                                  {day.provisional ? (
                                    <span className="muted"> {tx('· provisional')}</span>
                                  ) : null}
                                </p>
                              </>
                            ) : (
                              <p className="muted">{tx('Sin fichajes')}</p>
                            )}
                            <ul className="week-overview__breaks" aria-label={tx('Descansos')}>
                              {day.breaks.map((item) => (
                                <li key={item.id}>
                                  <Icon name="coffee" size={13} />
                                  <span>
                                    {tx('Descanso')}{' '}
                                    <span className="mono">
                                      {formatClockShort(item.inicio_en, zone)}–
                                      {formatClockShort(item.fin_en, zone)}
                                    </span>
                                    {item.nota ? ` · ${item.nota}` : ''}
                                  </span>
                                  <IconButton
                                    icon="edit"
                                    label={tx('Editar descanso')}
                                    onClick={() => setBreakItem({ date: day.date, item })}
                                  />
                                </li>
                              ))}
                            </ul>
                            <Button
                              variant="ghost"
                              icon="coffee"
                              className="week-overview__detail-action"
                              onClick={() => setBreakDate(day.date)}
                            >
                              {tx('Añadir descanso')}
                            </Button>
                          </section>
                          <section
                            className="week-overview__detail-block"
                            aria-labelledby={`week-partes-${day.date}`}
                          >
                            <div className="week-overview__detail-header">
                              <h2 id={`week-partes-${day.date}`}>{tx('Partes')}</h2>
                              {hasGroups ? (
                                <Button
                                  variant="ghost"
                                  icon="plus"
                                  className="week-overview__detail-action"
                                  disabled={!week.canAdd}
                                  title={
                                    !week.canAdd
                                      ? tx(
                                          'Crea un proyecto y una tarea activos para registrar horas.',
                                        )
                                      : undefined
                                  }
                                  onClick={() => setEntryDate(day.date)}
                                >
                                  {tx('Nuevo parte')}
                                </Button>
                              ) : null}
                            </div>
                            {hasGroups && day.sheetDay ? (
                              <>
                                <TimesheetGroups
                                  days={[day.sheetDay]}
                                  openKeys={openGroups}
                                  onToggleOpen={toggleGroup}
                                  highlightKey={hoveredGroup}
                                  onHover={setHoveredGroup}
                                  {...odoo.groupActions}
                                />
                                {unimputedSeconds >= 60 ? (
                                  <p className="week-overview__unimputed">
                                    {tx('Fichado sin parte:')}{' '}
                                    <strong>{formatReadableDuration(unimputedSeconds)}</strong>
                                  </p>
                                ) : null}
                              </>
                            ) : (
                              <div className="week-overview__empty-parts">
                                {unimputedSeconds >= 60 ? (
                                  <p className="week-overview__unimputed">
                                    <strong>{formatReadableDuration(unimputedSeconds)}</strong>{' '}
                                    {tx('fichadas sin parte')}
                                  </p>
                                ) : (
                                  <p className="muted">{tx('Sin partes')}</p>
                                )}
                                <Button
                                  variant="secondary"
                                  icon="plus"
                                  className="week-overview__detail-action"
                                  disabled={!week.canAdd}
                                  title={
                                    !week.canAdd
                                      ? tx(
                                          'Crea un proyecto y una tarea activos para registrar horas.',
                                        )
                                      : undefined
                                  }
                                  onClick={() => setEntryDate(day.date)}
                                >
                                  {tx('Nuevo parte')}
                                </Button>
                              </div>
                            )}
                          </section>
                        </div>
                        <HeraDayDetails items={requests} workedSeconds={day.workedSeconds} />
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </DataTable>
      </Panel>
      <WeekReport days={week.reportDays} entries={week.entries} />
      {entryDate ? <EntryModal open date={entryDate} onClose={() => setEntryDate(null)} /> : null}
      {breakDate ? <BreakModal date={breakDate} onClose={() => setBreakDate(null)} /> : null}
      {breakItem ? (
        <BreakModal
          date={breakItem.date}
          item={breakItem.item}
          onClose={() => setBreakItem(null)}
        />
      ) : null}
    </div>
  );
}
