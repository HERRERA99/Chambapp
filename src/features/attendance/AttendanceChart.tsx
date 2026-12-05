import { DateTime } from 'luxon';
import type { AttendanceDay } from '../../domain/attendance';
import { BarChart } from '../../shared/ui/BarChart';
import type { BarSeries } from '../../shared/ui/BarChart';
import { formatHoursMinutes } from '../extension/protocol';
import './attendance.css';
import { msg, tx } from '../../i18n/tx';
import { currentLocale } from '../../i18n';

const series: readonly BarSeries[] = [
  { key: 'worked', label: msg('Fichado'), tone: 'neutral' },
  { key: 'imputed', label: msg('Imputado'), tone: 'accent' },
];

type ChartDay = Pick<AttendanceDay, 'date' | 'workedSeconds' | 'provisionalSeconds'> & {
  imputedSeconds: number;
  tone?: 'success' | 'warning' | 'danger' | null;
};

export function AttendanceChart({
  days,
  today,
  selected,
  onSelect,
}: {
  days: readonly ChartDay[];
  today: string;
  /** Day whose detail is open. */
  selected?: string | null;
  /** Clicking a day opens its detail. */
  onSelect?: (date: string) => void;
}) {
  const fmt = (seconds: number) => formatHoursMinutes(Math.floor(seconds / 60));
  const description = days
    .map(
      (day) =>
        `${day.date}: fichado exacto ${fmt(day.workedSeconds)}, imputado ${fmt(day.imputedSeconds)}${day.provisionalSeconds ? tx(', con {{0}} de fichaje provisional', { 0: fmt(day.provisionalSeconds) }) : ''}`,
    )
    .join('. ');
  return (
    <BarChart
      series={series}
      ariaLabel={tx('Horas fichadas e imputadas por día. {{0}}', { 0: description })}
      showProvisionalLegend={days.some((day) => day.provisionalSeconds > 0)}
      minColumnWidth={32}
      height={104}
      selected={selected}
      onSelect={onSelect}
      columns={days.map((day) => ({
        key: day.date,
        label: DateTime.fromISO(day.date, { zone: 'UTC' })
          .setLocale(currentLocale())
          .toFormat('ccc dd'),
        values: { worked: day.workedSeconds, imputed: day.imputedSeconds },
        colors: day.tone ? { imputed: `var(--${day.tone})` } : undefined,
        provisional: { worked: day.provisionalSeconds },
        active: day.date === today,
        badge: day.date === today ? tx('Hoy') : undefined,
        title: `${onSelect ? tx('Ver los partes del ') : ''}${day.date}: fichado exacto ${fmt(day.workedSeconds)}, imputado ${fmt(day.imputedSeconds)}${day.provisionalSeconds ? `; fichaje provisional ${fmt(day.provisionalSeconds)}` : ''}`,
      }))}
    />
  );
}
