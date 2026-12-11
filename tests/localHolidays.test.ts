import assert from 'node:assert/strict';
import test from 'node:test';
import {
  localHolidayScope,
  localHolidaysCovered,
  municipalityOfScope,
  parseLocalHolidays,
  parseMunicipalities,
  selectedLocalHolidays,
} from '../src/features/calendar/localHolidays.ts';
import { readHolidayPreference, validHolidayPreference } from '../src/domain/holidayPreference.ts';

// The shape festivos.io serves for /v1/2026/municipio/28079.json (trimmed).
const madrid = {
  year: 2026,
  municipality: { ine: '28079', name: 'Madrid' },
  holidays: [
    { date: '2026-01-01', name: { es: 'Año Nuevo' }, level: 'national', type: 'fixed' },
    { date: '2026-05-02', name: { es: 'Fiesta de la Comunidad' }, level: 'regional' },
    { date: '2026-05-15', name: { es: 'San Isidro Labrador' }, level: 'local' },
    { date: '2026-11-09', name: { es: 'Nuestra Señora de la Almudena' }, level: 'local' },
  ],
};

test('only the municipality’s own holidays are taken, checked before use', () => {
  const local = parseLocalHolidays(madrid, 2026, '28079');
  assert.deepEqual(selectedLocalHolidays(local), [
    { fecha: '2026-05-15', titulo: 'San Isidro Labrador' },
    { fecha: '2026-11-09', titulo: 'Nuestra Señora de la Almudena' },
  ]);
  // Another year, another municipality or a bad record: nothing is imported.
  assert.throws(() => parseLocalHolidays(madrid, 2027, '28079'), /incompletos/);
  assert.throws(() => parseLocalHolidays(madrid, 2026, '08019'), /incompletos/);
  assert.throws(
    () =>
      parseLocalHolidays(
        { ...madrid, holidays: [{ date: '2026-02-30', name: { es: 'X' }, level: 'local' }] },
        2026,
        '28079',
      ),
    /incompletos/,
  );
});

test('holidays of only some parts of a municipality say where', () => {
  const local = parseLocalHolidays(
    {
      year: 2026,
      municipality: { ine: '07040' },
      holidays: [
        {
          date: '2026-01-20',
          name: { es: 'Sant Sebastià' },
          level: 'local',
          localities: ['Palma'],
        },
      ],
    },
    2026,
    '07040',
  );
  assert.deepEqual(selectedLocalHolidays(local), [
    { fecha: '2026-01-20', titulo: 'Sant Sebastià (Palma)' },
  ]);
});

test('municipalities are read entry by entry and scopes carry the INE code', () => {
  const list = parseMunicipalities({
    municipalities: [
      { ine: '28065', name: 'Getafe', province: 'Madrid', ccaa: 'ES-MD' },
      { ine: 'bad', name: 'X', province: 'Y', ccaa: 'ES-MD' },
    ],
  });
  assert.deepEqual(list, [{ ine: '28065', name: 'Getafe', province: 'Madrid', ccaa: 'ES-MD' }]);
  assert.throws(() => parseMunicipalities({}), /inválida/);
  const scope = localHolidayScope('ES-MD', '28065');
  assert.equal(scope, 'ES:ES-MD-28065');
  // The database accepts it as a scope of its own (chambapp_calendario).
  assert.match(scope, /^[A-Z]{2}(:[A-Z0-9-]{1,12})?$/);
  assert.equal(municipalityOfScope(scope), '28065');
  assert.equal(municipalityOfScope('ES:ES-MD'), null);
  assert.equal(localHolidaysCovered(2026), true);
  assert.equal(localHolidaysCovered(2023), false);
});

test('the municipality is part of the holiday preference, for Spain only', () => {
  const getafe = { pais: 'ES', region: 'ES-MD', municipio: '28065', municipioNombre: 'Getafe' };
  assert.equal(validHolidayPreference(getafe), true);
  assert.equal(validHolidayPreference({ ...getafe, pais: 'PT', region: '' }), false);
  assert.equal(validHolidayPreference({ ...getafe, municipio: '2806' }), false);
  assert.deepEqual(readHolidayPreference({ festivos: getafe }), getafe);
  // A broken municipality keeps the country and region.
  assert.deepEqual(readHolidayPreference({ festivos: { ...getafe, municipioNombre: '' } }), {
    pais: 'ES',
    region: 'ES-MD',
  });
  assert.deepEqual(readHolidayPreference({ festivos: { pais: 'ES', region: '' } }), {
    pais: 'ES',
    region: '',
  });
});
