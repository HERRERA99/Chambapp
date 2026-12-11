// Local (municipal) holidays of Spain from festivos.io: open data (CC BY 4.0) built from
// the BOE and the regional bulletins, with no key, keyed by the INE code of each of the
// 8,132 municipalities. Nager (holidayApi.ts) only has national and regional holidays.
import { validDateRange } from '../../domain/calendar.ts';
import { validMunicipality } from '../../domain/holidayPreference.ts';
import { tx } from '../../i18n/tx.ts';

export const LOCAL_HOLIDAYS_ORIGIN = 'https://festivos.io';
export const LOCAL_HOLIDAYS_ATTRIBUTION = 'festivos.io — CC BY 4.0';
/** Years festivos.io publishes; local holidays of a year appear as each region publishes them. */
export const LOCAL_HOLIDAY_YEARS = { from: 2024, to: 2027 };

export type Municipality = { ine: string; name: string; province: string; ccaa: string };

export type LocalHoliday = {
  date: string;
  name: string;
  /** Only some parts of the municipality (Illes Balears), or null for all of it. */
  localities: string[] | null;
};

const TIMEOUT_MS = 15_000;

async function getJson(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`${LOCAL_HOLIDAYS_ORIGIN}${path}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
  }).catch((cause: unknown) => {
    if (signal.aborted) throw cause;
    throw new Error(tx('El servicio de festivos locales no responde. Inténtalo más tarde.'));
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(tx('No se pudieron consultar los festivos locales.'));
  return response.json();
}

const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

/** The list of municipalities, checked entry by entry (bad entries are skipped). */
export function parseMunicipalities(value: unknown): Municipality[] {
  const list = (value as { municipalities?: unknown } | null)?.municipalities;
  if (!Array.isArray(list) || list.length > 20_000)
    throw new Error(tx('Respuesta de municipios inválida.'));
  const municipalities: Municipality[] = [];
  for (const item of list as Record<string, unknown>[]) {
    if (
      item &&
      typeof item.ine === 'string' &&
      validMunicipality(item.ine) &&
      text(item.name, 120) &&
      text(item.province, 120) &&
      typeof item.ccaa === 'string' &&
      /^ES-[A-Z]{2}$/.test(item.ccaa)
    )
      municipalities.push({
        ine: item.ine,
        name: String(item.name).trim(),
        province: String(item.province).trim(),
        ccaa: item.ccaa,
      });
  }
  return municipalities;
}

/**
 * The local holidays of one municipality's calendar for `year`, all checked before use:
 * one bad record and nothing is imported, like the national ones.
 */
export function parseLocalHolidays(value: unknown, year: number, ine: string): LocalHoliday[] {
  const calendar = value as {
    year?: unknown;
    municipality?: { ine?: unknown };
    holidays?: unknown;
  } | null;
  if (
    !calendar ||
    calendar.year !== year ||
    calendar.municipality?.ine !== ine ||
    !Array.isArray(calendar.holidays) ||
    calendar.holidays.length > 60
  )
    throw new Error(
      tx('El servicio devolvió festivos locales incompletos. No se ha importado nada.'),
    );
  const local: LocalHoliday[] = [];
  for (const item of calendar.holidays as Record<string, unknown>[]) {
    const name = (item?.name as Record<string, unknown> | undefined)?.es;
    if (
      !item ||
      typeof item.date !== 'string' ||
      !validDateRange(item.date, item.date) ||
      !item.date.startsWith(`${year}-`) ||
      typeof item.level !== 'string' ||
      !text(name, 200) ||
      (item.localities !== undefined &&
        (!Array.isArray(item.localities) ||
          item.localities.length > 50 ||
          !item.localities.every((place) => text(place, 120))))
    )
      throw new Error(
        tx('El servicio devolvió festivos locales incompletos. No se ha importado nada.'),
      );
    // National and regional ones already come from Nager: only the municipality's own.
    if (item.level !== 'local') continue;
    local.push({
      date: item.date,
      name: String(name).trim(),
      localities: Array.isArray(item.localities) ? (item.localities as string[]) : null,
    });
  }
  return local;
}

/** Rows for `sincronizar_festivos`: one per date, names joined, partial ones marked. */
export function selectedLocalHolidays(holidays: readonly LocalHoliday[]) {
  const dates = new Map<string, string[]>();
  for (const holiday of holidays) {
    const title = holiday.localities?.length
      ? `${holiday.name} (${holiday.localities.join(', ')})`
      : holiday.name;
    const titles = dates.get(holiday.date) ?? [];
    if (!titles.includes(title)) titles.push(title);
    dates.set(holiday.date, titles);
  }
  return [...dates]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, titles]) => ({ fecha, titulo: titles.join(' / ').slice(0, 200) }));
}

/**
 * The scope the local holidays are stored under: country, region and municipality
 * ("ES:ES-MD-28079"), so syncing again updates them without touching the regional ones.
 */
export function localHolidayScope(ccaa: string, ine: string) {
  return `ES:${ccaa}-${ine}`;
}

/** The municipality of a stored scope ("ES:ES-MD-28079" → "28079"), or null. */
export function municipalityOfScope(scope: string | null) {
  return /^ES:ES-[A-Z]{2}-(\d{5})$/.exec(scope ?? '')?.[1] ?? null;
}

export function localHolidaysCovered(year: number) {
  return year >= LOCAL_HOLIDAY_YEARS.from && year <= LOCAL_HOLIDAY_YEARS.to;
}

export async function fetchMunicipalities(signal: AbortSignal) {
  return parseMunicipalities(await getJson('/v1/ref/search.json', signal));
}

export async function fetchLocalHolidays(year: number, ine: string, signal: AbortSignal) {
  if (!localHolidaysCovered(year) || !validMunicipality(ine))
    throw new Error(
      tx('festivos.io solo tiene festivos locales de {{0}} a {{1}}.', {
        0: LOCAL_HOLIDAY_YEARS.from,
        1: LOCAL_HOLIDAY_YEARS.to,
      }),
    );
  const value = await getJson(`/v1/${year}/municipio/${ine}.json`, signal);
  if (value === null) return [];
  return parseLocalHolidays(value, year, ine);
}
