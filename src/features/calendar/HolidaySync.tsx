import { useState } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../../app/paths';
import type { HolidayPreference } from '../../domain/holidayPreference';
import { InputField, SelectField } from '../../shared/ui/FormField';
import { Button } from '../../shared/ui/Button';
import { Panel } from '../../shared/ui/Panel';
import { useCommand } from '../workspace/useCommand';
import { selectedHolidays } from './holidayApi';
import { holidayRegionName, usePublicHolidays } from './usePublicHolidays';
import {
  LOCAL_HOLIDAYS_ATTRIBUTION,
  LOCAL_HOLIDAYS_ORIGIN,
  LOCAL_HOLIDAY_YEARS,
  localHolidayScope,
  localHolidaysCovered,
  selectedLocalHolidays,
} from './localHolidays';
import { useLocalHolidays } from './useLocalHolidays';
import { Badge } from '../../shared/ui/Panel';
import { tx } from '../../i18n/tx';

const countryNames = new Intl.DisplayNames('es', { type: 'region' });

export function HolidaySync({
  year,
  preference,
}: {
  year: number;
  preference: HolidayPreference | null;
}) {
  const [manualCountry, setManualCountry] = useState('ES');
  const [manualRegion, setManualRegion] = useState('');
  const country = preference?.pais ?? manualCountry;
  const region = preference?.region ?? manualRegion;
  const [message, setMessage] = useState('');
  const { run, pending } = useCommand();
  const { holidays, regions } = usePublicHolidays(year, country);
  const selected = selectedHolidays(holidays.data ?? [], region);
  // The municipality's own holidays (festivos.io), saved under their own scope.
  const municipality = preference?.municipio;
  const local = useLocalHolidays(year, municipality);
  const localSelected = selectedLocalHolidays(local.data ?? []);
  const localDates = new Set(localSelected.map((holiday) => holiday.fecha));
  const preview = [
    ...selected
      .filter((holiday) => !localDates.has(holiday.fecha))
      .map((holiday) => ({ ...holiday, local: false })),
    ...localSelected.map((holiday) => ({ ...holiday, local: true })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));
  async function sync() {
    setMessage('');
    try {
      const result = await run<{ sincronizados: number }>('sincronizar_festivos', {
        ambito: region ? `${country}:${region}` : country,
        anio: year,
        festivos: selected,
      });
      let locals = 0;
      if (municipality && region && localSelected.length)
        locals = (
          await run<{ sincronizados: number }>('sincronizar_festivos', {
            ambito: localHolidayScope(region, municipality),
            anio: year,
            festivos: localSelected,
          })
        ).sincronizados;
      setMessage(
        locals
          ? tx(
              '{{0}} festivos sincronizados, {{1}} de ellos locales de {{2}}. Los registros manuales se conservan.',
              { 0: result.sincronizados + locals, 1: locals, 2: preference?.municipioNombre },
            )
          : tx('{{0}} festivos sincronizados. Los registros manuales se conservan.', {
              0: result.sincronizados,
            }),
      );
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : tx('No se pudo sincronizar.'));
    }
  }
  return (
    <Panel title={tx('Sincronizar festivos')} icon="globe">
      <p className="muted">
        {tx(
          'Consulta Nager para {{0}}: festivos nacionales y de la región seleccionada. Con un municipio elegido en Ajustes, añade sus fiestas locales desde festivos.io. Los ámbitos importados anteriormente se conservan; puedes eliminar sus fechas desde el calendario.',
          { 0: year },
        )}
      </p>
      {preference ? (
        <p className="muted">
          {tx('Festivos de')} {countryNames.of(country) ?? country}
          {region ? ` / ${holidayRegionName(region)}` : ''}
          {preference.municipioNombre ? ` / ${preference.municipioNombre}` : ''} ·{' '}
          <Link className="text-button" to={`${paths.settings}#perfil`}>
            {tx('Cambiar en Ajustes')}
          </Link>
        </p>
      ) : null}
      <div className="toolbar">
        {!preference ? (
          <>
            <InputField
              label={tx('País (código ISO, p. ej. ES, PT, FR)')}
              maxLength={2}
              value={country}
              disabled={pending}
              onChange={(e) => {
                setManualCountry(e.target.value.toUpperCase());
                setManualRegion('');
                setMessage('');
              }}
            />
            <SelectField
              label={tx('Región')}
              value={region}
              disabled={pending || holidays.isFetching}
              onChange={(e) => {
                setManualRegion(e.target.value);
                setMessage('');
              }}
            >
              <option value="">{tx('Solo nacionales')}</option>
              {regions.map((code) => (
                <option key={code} value={code}>
                  {holidayRegionName(code)}
                </option>
              ))}
            </SelectField>
          </>
        ) : null}
        <Button
          icon="activity"
          disabled={pending || holidays.isFetching}
          onClick={() => void holidays.refetch()}
        >
          {tx('Actualizar consulta')}
        </Button>
      </div>
      {holidays.isFetching ? <p role="status">{tx('Consultando festivos…')}</p> : null}
      {holidays.error ? (
        <p role="alert" className="form-error">
          {tx(holidays.error.message)}
        </p>
      ) : null}
      {holidays.data ? (
        <>
          <p className="muted">
            {tx(
              '{{0}} festivos para importar. Repetir la sincronización actualiza los nombres sin duplicar fechas del mismo ámbito.',
              { 0: selected.length + localSelected.length },
            )}
          </p>
          <div className="holiday-sync-preview">
            {preview.map((holiday) => (
              <div key={`${holiday.local ? 'l' : 'n'}${holiday.fecha}`}>
                <span className="mono">{holiday.fecha}</span>
                <span>
                  {holiday.titulo}
                  {holiday.local ? (
                    <>
                      {' '}
                      <Badge tone="accent">{tx('Local')}</Badge>
                    </>
                  ) : null}
                </span>
              </div>
            ))}
          </div>
          {country === 'ES' ? (
            <p className="muted">
              {!municipality ? (
                <>
                  {tx('¿Faltan las fiestas de tu municipio?')}{' '}
                  <Link className="text-button" to={`${paths.settings}#perfil`}>
                    {tx('Elige tu municipio en Ajustes')}
                  </Link>
                </>
              ) : !localHolidaysCovered(year) ? (
                tx('festivos.io solo tiene festivos locales de {{0}} a {{1}}.', {
                  0: LOCAL_HOLIDAY_YEARS.from,
                  1: LOCAL_HOLIDAY_YEARS.to,
                })
              ) : local.isFetching ? (
                tx('Consultando las fiestas locales…')
              ) : local.error ? (
                <span role="alert" className="form-error">
                  {tx(local.error.message)}
                </span>
              ) : localSelected.length ? (
                <>
                  {tx('Fiestas locales de {{0}}: datos de', { 0: preference?.municipioNombre })}{' '}
                  <a
                    className="text-button"
                    href={LOCAL_HOLIDAYS_ORIGIN}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {LOCAL_HOLIDAYS_ATTRIBUTION}
                  </a>
                  {tx(
                    ', a partir del BOE y los boletines autonómicos. Compruébalas si son importantes.',
                  )}
                </>
              ) : (
                tx(
                  'Aún no hay fiestas locales publicadas de {{0}} para {{1}}: cada comunidad las publica en su boletín.',
                  { 0: preference?.municipioNombre, 1: year },
                )
              )}
            </p>
          ) : null}
          <Button
            variant="primary"
            disabled={
              pending ||
              holidays.isFetching ||
              local.isFetching ||
              !selected.length ||
              !!holidays.error
            }
            onClick={() => void sync()}
          >
            {pending ? tx('Sincronizando…') : tx('Sincronizar estos festivos')}
          </Button>
        </>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
    </Panel>
  );
}
