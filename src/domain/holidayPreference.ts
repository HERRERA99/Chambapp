import type { Profile } from './models';

export type HolidayPreference = {
  pais: string;
  region: string;
  /** INE code of the municipality (Spain only, 5 digits), for its local holidays. */
  municipio?: string;
  /** Its name, shown without downloading the list of municipalities again. */
  municipioNombre?: string;
};

export function validHolidayCountry(country: string) {
  return /^[A-Z]{2}$/.test(country);
}

export function validMunicipality(code: string) {
  return /^\d{5}$/.test(code);
}

export function validHolidayPreference({
  pais,
  region,
  municipio,
  municipioNombre,
}: HolidayPreference) {
  return (
    validHolidayCountry(pais) &&
    (region === '' || (region.startsWith(`${pais}-`) && /^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(region))) &&
    // Local holidays come from festivos.io, which covers Spain's municipalities.
    (!municipio ||
      (pais === 'ES' &&
        validMunicipality(municipio) &&
        (municipioNombre ?? '').trim().length > 0 &&
        (municipioNombre ?? '').length <= 120))
  );
}

export function readHolidayPreference(
  preferences: Profile['preferencias'],
): HolidayPreference | null {
  const value = preferences.festivos;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const { pais, region, municipio, municipioNombre } = value;
    if (typeof pais === 'string' && typeof region === 'string') {
      const preference: HolidayPreference = { pais, region };
      if (typeof municipio === 'string' && typeof municipioNombre === 'string' && municipio) {
        preference.municipio = municipio;
        preference.municipioNombre = municipioNombre;
      }
      if (validHolidayPreference(preference)) return preference;
      // An unusable municipality never hides the country and region.
      if (validHolidayPreference({ pais, region })) return { pais, region };
    }
  }
  return null;
}
