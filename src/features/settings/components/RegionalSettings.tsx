import { useState } from 'react';
import { DateTime } from 'luxon';
import { validHolidayCountry } from '../../../domain/holidayPreference';
import { Panel, Badge } from '../../../shared/ui/Panel';
import { InputField, SelectField } from '../../../shared/ui/FormField';
import { holidayRegionName, usePublicHolidays } from '../../calendar/usePublicHolidays';
import { useMunicipalities } from '../../calendar/useLocalHolidays';
import type { Municipality } from '../../calendar/localHolidays';
import type { ProfileDraft } from '../settingsDraft';
import { tx } from '../../../i18n/tx';
import i18next from 'i18next';
import { LANGUAGES, isLanguage } from '../../../i18n/languages';

const zones = [
  'Europe/Madrid',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Mexico_City',
  'America/Bogota',
  'America/Argentina/Buenos_Aires',
  'Asia/Tokyo',
  'UTC',
];

export function RegionalSettings({
  active,
  value,
  onChange,
  disabled,
}: {
  active: boolean;
  value: ProfileDraft;
  onChange: (value: ProfileDraft) => void;
  disabled: boolean;
}) {
  const options = zones.includes(value.zonaHoraria) ? zones : [value.zonaHoraria, ...zones];
  const { pais, region } = value.holidays;
  const year = DateTime.now().setZone(value.zonaHoraria).year;
  const { holidays, regions } = usePublicHolidays(year, pais, active);
  const missingRegion = region && !regions.includes(region);
  // Local holidays: Spain only (festivos.io). The list loads when the field is used.
  const [municipalityText, setMunicipalityText] = useState<string | null>(null);
  const spain = pais === 'ES';
  const municipalities = useMunicipalities(active && spain && municipalityText !== null);
  const choices = (municipalities.data ?? []).filter((item) => !region || item.ccaa === region);
  const choiceLabel = (item: Municipality) => `${item.name} · ${item.province}`;
  // Only what matches the text typed (accents ignored): a few dozen options, not 8,000.
  const fold = (text: string) =>
    text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es').trim();
  const typed = fold(municipalityText ?? '');
  const suggestions =
    typed.length < 2
      ? []
      : choices
          .filter((item) => fold(choiceLabel(item)).includes(typed))
          .sort(
            (a, b) =>
              Number(!fold(a.name).startsWith(typed)) - Number(!fold(b.name).startsWith(typed)),
          )
          .slice(0, 50);
  const shownMunicipality = municipalityText ?? value.holidays.municipioNombre ?? '';
  function pickMunicipality(text: string) {
    setMunicipalityText(text);
    const wanted = fold(text);
    if (!wanted) {
      onChange({ ...value, holidays: { pais, region } });
      return;
    }
    const found = choices.find(
      (item) =>
        fold(choiceLabel(item)) === wanted ||
        // A unique name is enough, without the province.
        (fold(item.name) === wanted &&
          choices.filter((other) => fold(other.name) === wanted).length === 1),
    );
    if (found)
      onChange({
        ...value,
        holidays: {
          pais,
          // The municipality fixes the region: its regional holidays come with it.
          region: found.ccaa,
          municipio: found.ine,
          municipioNombre: found.name,
        },
      });
    else if (value.holidays.municipio) onChange({ ...value, holidays: { pais, region } });
  }
  return (
    <Panel
      id="perfil"
      title={tx('Perfil y zona horaria')}
      icon="globe"
      action={<Badge>{value.zonaHoraria.replaceAll('_', ' ')}</Badge>}
    >
      <div className="form-grid">
        <InputField
          label={tx('Nombre completo')}
          value={value.nombre}
          onChange={(event) => onChange({ ...value, nombre: event.target.value })}
          autoComplete="name"
          maxLength={200}
          required
          disabled={disabled}
        />
        <InputField
          label={tx('Nombre del Workspace')}
          value={value.workspace}
          onChange={(event) => onChange({ ...value, workspace: event.target.value })}
          maxLength={200}
          required
          disabled={disabled}
        />
        <InputField
          label={tx('Especialidad')}
          value={value.especialidad}
          onChange={(event) => onChange({ ...value, especialidad: event.target.value })}
          maxLength={200}
          disabled={disabled}
        />
        <SelectField
          label={tx('Idioma de la interfaz')}
          value={value.idioma || (isLanguage(i18next.language) ? i18next.language : 'es')}
          onChange={(event) =>
            onChange({ ...value, idioma: isLanguage(event.target.value) ? event.target.value : '' })
          }
          disabled={disabled}
        >
          {LANGUAGES.map((language) => (
            <option key={language.code} value={language.code} lang={language.code}>
              {language.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={tx('Huso horario operativo')}
          hint={tx('Se aplica a las jornadas nuevas; las existentes conservan su zona.')}
          value={value.zonaHoraria}
          onChange={(event) => onChange({ ...value, zonaHoraria: event.target.value })}
          disabled={disabled}
        >
          {options.map((zone) => (
            <option key={zone} value={zone}>
              {zone.replaceAll('_', ' ')}
            </option>
          ))}
        </SelectField>
        <InputField
          label={tx('País de los festivos')}
          hint={tx('Código ISO de dos letras, p. ej. ES.')}
          value={pais}
          maxLength={2}
          aria-invalid={pais !== '' && !validHolidayCountry(pais)}
          onChange={(event) => {
            const country = event.target.value.trim().toUpperCase();
            if (country !== pais) {
              setMunicipalityText(null);
              onChange({ ...value, holidays: { pais: country, region: '' } });
            }
          }}
          disabled={disabled}
        />
        <SelectField
          label={tx('Región')}
          hint={holidays.isFetching ? tx('Consultando regiones…') : holidays.error?.message}
          value={region}
          onChange={(event) => {
            // Another region: its municipalities differ, so the one chosen goes.
            setMunicipalityText(null);
            onChange({ ...value, holidays: { pais, region: event.target.value } });
          }}
          disabled={disabled || !validHolidayCountry(pais) || holidays.isFetching}
        >
          <option value="">{tx('Solo nacionales')}</option>
          {missingRegion ? <option value={region}>{holidayRegionName(region)}</option> : null}
          {regions.map((code) => (
            <option key={code} value={code}>
              {holidayRegionName(code)}
            </option>
          ))}
        </SelectField>
        {spain ? (
          <>
            <InputField
              label={tx('Municipio (festivos locales)')}
              hint={
                municipalities.isFetching
                  ? tx('Cargando municipios…')
                  : municipalities.error
                    ? municipalities.error.message
                    : value.holidays.municipio
                      ? tx('Se importarán sus fiestas locales desde festivos.io (INE {{0}}).', {
                          0: value.holidays.municipio,
                        })
                      : municipalityText
                        ? tx('Elige uno de la lista.')
                        : tx('Opcional: añade las dos fiestas locales de tu municipio.')
              }
              list="municipality-options"
              autoComplete="off"
              placeholder={tx('Escribe tu municipio…')}
              value={shownMunicipality}
              aria-invalid={!!municipalityText && !value.holidays.municipio}
              onFocus={() => setMunicipalityText((text) => text ?? shownMunicipality)}
              onChange={(event) => pickMunicipality(event.target.value)}
              disabled={disabled}
            />
            <datalist id="municipality-options">
              {suggestions.map((item) => (
                <option key={item.ine} value={choiceLabel(item)} />
              ))}
            </datalist>
          </>
        ) : null}
      </div>
    </Panel>
  );
}
