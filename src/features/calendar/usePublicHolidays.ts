import { useQuery } from '@tanstack/react-query';
import { validHolidayCountry } from '../../domain/holidayPreference';
import { fetchHolidays } from './holidayApi';
import { msg } from '../../i18n/tx.ts';

const spanishRegions: Record<string, string> = {
  'ES-AN': msg('Andalucía'),
  'ES-AR': msg('Aragón'),
  'ES-AS': msg('Asturias'),
  'ES-CB': msg('Cantabria'),
  'ES-CL': msg('Castilla y León'),
  'ES-CM': msg('Castilla-La Mancha'),
  'ES-CN': msg('Canarias'),
  'ES-CT': msg('Cataluña'),
  'ES-EX': msg('Extremadura'),
  'ES-GA': msg('Galicia'),
  'ES-IB': msg('Illes Balears'),
  'ES-MC': msg('Región de Murcia'),
  'ES-MD': msg('Comunidad de Madrid'),
  'ES-NC': msg('Navarra'),
  'ES-PV': msg('País Vasco'),
  'ES-RI': msg('La Rioja'),
  'ES-VC': msg('Comunitat Valenciana'),
  'ES-CE': msg('Ceuta'),
  'ES-ML': msg('Melilla'),
};

export function holidayRegionName(code: string) {
  return spanishRegions[code] ?? code;
}

export function usePublicHolidays(year: number, country: string, enabled = true) {
  const holidays = useQuery({
    queryKey: ['public-holidays', year, country],
    queryFn: ({ signal }) => fetchHolidays(year, country, signal),
    enabled: enabled && validHolidayCountry(country),
    retry: false,
    staleTime: 3600_000,
  });
  const regions = [...new Set(holidays.data?.flatMap((holiday) => holiday.counties ?? []))].sort();
  return { holidays, regions };
}
