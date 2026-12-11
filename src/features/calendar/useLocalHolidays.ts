import { useQuery } from '@tanstack/react-query';
import { validMunicipality } from '../../domain/holidayPreference';
import { fetchLocalHolidays, fetchMunicipalities, localHolidaysCovered } from './localHolidays';

/** Spain's municipalities (about 600 KB, fetched once per session and only when needed). */
export function useMunicipalities(enabled: boolean) {
  return useQuery({
    queryKey: ['municipalities'],
    queryFn: ({ signal }) => fetchMunicipalities(signal),
    enabled,
    retry: false,
    staleTime: Infinity,
    gcTime: 3600_000,
  });
}

export function useLocalHolidays(year: number, municipality: string | undefined) {
  return useQuery({
    queryKey: ['local-holidays', year, municipality],
    queryFn: ({ signal }) => fetchLocalHolidays(year, municipality!, signal),
    enabled: !!municipality && validMunicipality(municipality) && localHolidaysCovered(year),
    retry: false,
    staleTime: 3600_000,
  });
}
