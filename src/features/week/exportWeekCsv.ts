import { downloadCsv } from '../../lib/export';
import { groupRounding } from '../timesheet/timesheet.model';
import type { WeekBlock } from './week.model';
import { tx } from '../../i18n/tx.ts';

/**
 * One row per entry. «Imputado Odoo» is what the app shows and sends: each Odoo
 * imputation rounded on its own sum, and the pending entries of one task and day
 * rounded together (timesheet.model.ts). It is written on the first row of each of
 * those groups, so the column adds up to the week's imputed total.
 */
function groupKey(entry: WeekBlock['entry']) {
  return `${entry.fecha}|${entry.tarea_id}|${entry.imputacion_odoo_id ?? 'pendiente'}`;
}

export function exportWeekCsv(monday: string, entries: readonly WeekBlock[]) {
  const groups = new Map<string, WeekBlock['entry'][]>();
  for (const { entry } of entries) {
    const key = groupKey(entry);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const written = new Set<string>();
  downloadCsv(
    `chambapp-semana-${monday}.csv`,
    [
      'Fecha',
      'Proyecto',
      'Cliente',
      'Tarea',
      'ID Odoo',
      'Enlace Odoo',
      'Inicio exacto',
      'Fin exacto',
      'Zona horaria',
      'Real (s)',
      tx('Imputado por parte (s)'),
      'Imputado Odoo (s)',
      'Redondeo (min)',
      'Descripción',
      'Estado',
    ],
    entries.map(({ entry, project, task }) => {
      const key = groupKey(entry);
      const first = !written.has(key);
      written.add(key);
      return [
        entry.fecha,
        project?.nombre ?? '',
        project?.cliente ?? null,
        entry.tarea_id === null ? tx('Sin tarea') : (task?.titulo ?? ''),
        task?.odoo_id ?? null,
        task?.odoo_url ?? null,
        entry.inicio_en,
        entry.fin_en,
        entry.zona_horaria,
        entry.duracion_real_segundos,
        entry.duracion_imputada_segundos,
        first ? groupRounding(groups.get(key) ?? []).loggedSeconds : null,
        entry.intervalo_redondeo_minutos,
        entry.descripcion,
        entry.fin_en ? 'Finalizado' : tx('En curso'),
      ];
    }),
  );
}
