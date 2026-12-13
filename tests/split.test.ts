import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cutFromClock,
  cutFromDuration,
  parseSplitMinutes,
  planSplit,
  splitBlocked,
} from '../src/domain/split.ts';
import type { PlannedEntry } from '../src/domain/overlap.ts';

const zone = 'Europe/Madrid';
const at = (time: string, day = '2026-12-01') => Date.parse(`${day}T${time}:00.000Z`);
const iso = (time: string, day?: string) => new Date(at(time, day)).toISOString();

function entry(extra: Partial<PlannedEntry> = {}) {
  return {
    id: 'parte',
    version: 3,
    tarea_id: 'tarea-a',
    inicio_en: iso('09:00'),
    fin_en: iso('11:00'),
    descripcion: 'Revisión',
    imputado_en_odoo: false,
    label: 'A',
    ...extra,
  } satisfies PlannedEntry;
}

test('splitting shrinks the entry first and then creates the second piece', () => {
  const plan = planSplit({
    entry: entry(),
    cut: at('10:15'),
    second: { tarea_id: 'tarea-b', descripcion: 'Interrupción' },
  });
  assert.ok(plan.ok);
  assert.deepEqual(plan.steps, [
    { action: 'editar_parte', payload: { id: 'parte', version: 3, fin_en: iso('10:15') } },
    {
      action: 'crear_parte',
      payload: {
        tarea_id: 'tarea-b',
        inicio_en: iso('10:15'),
        fin_en: iso('11:00'),
        descripcion: 'Interrupción',
        imputado_en_odoo: false,
      },
    },
  ]);
  assert.deepEqual(plan.first, { start: at('09:00'), end: at('10:15') });
  assert.deepEqual(plan.second, { start: at('10:15'), end: at('11:00') });
});

test('the second piece keeps the exact original end, microseconds included', () => {
  const plan = planSplit({
    entry: entry({ fin_en: '2026-12-01T11:00:00.123456+00:00' }),
    cut: at('10:00'),
    second: { tarea_id: 'tarea-a', descripcion: null },
  });
  assert.ok(plan.ok);
  assert.equal(plan.steps[1]!.payload.fin_en, '2026-12-01T11:00:00.123456+00:00');
});

test('the cut must fall strictly inside the entry', () => {
  for (const cut of [at('09:00'), at('11:00'), at('08:00'), at('12:00')]) {
    const plan = planSplit({ entry: entry(), cut, second: { tarea_id: 'b', descripcion: null } });
    assert.equal(plan.ok, false);
    if (!plan.ok) assert.match(plan.reason, /dentro del parte/);
  }
  const missing = planSplit({
    entry: entry(),
    cut: null,
    second: { tarea_id: 'b', descripcion: null },
  });
  assert.equal(missing.ok, false);
});

test('entries sent to Odoo, running or being sent are not split, and say why', () => {
  const imputed = splitBlocked(entry({ imputado_en_odoo: true }));
  assert.match(imputed?.reason ?? '', /enviado a Odoo/);
  assert.match(splitBlocked(entry({ fin_en: null }))?.reason ?? '', /en curso/);
  assert.equal(splitBlocked(entry({ locked: 'Enviando a Odoo…' }))?.reason, 'Enviando a Odoo…');
  assert.equal(splitBlocked(entry()), null);
  const plan = planSplit({
    entry: entry({ imputado_en_odoo: true }),
    cut: at('10:00'),
    second: { tarea_id: 'b', descripcion: null },
  });
  assert.equal(plan.ok, false);
});

test('the second piece needs a live task', () => {
  const none = planSplit({
    entry: entry(),
    cut: at('10:00'),
    second: { tarea_id: '', descripcion: null },
  });
  assert.equal(none.ok, false);
  const archived = planSplit({
    entry: entry(),
    cut: at('10:00'),
    second: { tarea_id: 'b', descripcion: null, archived: true },
  });
  assert.equal(archived.ok, false);
  if (!archived.ok) assert.match(archived.reason, /archivada/);
});

test('a wall-clock cut is read in the entry zone, also across midnight', () => {
  // 09:00–11:00 UTC is 10:00–12:00 in Madrid (winter).
  assert.equal(
    cutFromClock({ inicio_en: iso('09:00'), fin_en: iso('11:00') }, '11:30', zone),
    at('10:30'),
  );
  assert.equal(
    cutFromClock({ inicio_en: iso('09:00'), fin_en: iso('11:00') }, '10:15:30', zone),
    Date.parse('2026-12-01T09:15:30.000Z'),
  );
  // 22:00 → 02:00 Madrid: 01:00 belongs to the next day.
  const night = { inicio_en: iso('21:00'), fin_en: iso('01:00', '2026-12-02') };
  assert.equal(cutFromClock(night, '01:00', zone), at('00:00', '2026-12-02'));
  assert.equal(cutFromClock(night, '23:00', zone), at('22:00'));
  // Outside the entry: the start-day candidate, so the plan explains it.
  assert.equal(
    cutFromClock({ inicio_en: iso('09:00'), fin_en: iso('11:00') }, '15:00', zone),
    at('14:00'),
  );
  assert.equal(cutFromClock({ inicio_en: iso('09:00'), fin_en: iso('11:00') }, '', zone), null);
});

test('the first piece can be given as a duration', () => {
  assert.equal(parseSplitMinutes('90'), 90);
  assert.equal(parseSplitMinutes(' 1:30 '), 90);
  assert.equal(parseSplitMinutes('0:05'), 5);
  for (const text of ['', '0', '1:75', 'abc', '-5', '1.5'])
    assert.equal(parseSplitMinutes(text), null);
  assert.equal(cutFromDuration({ inicio_en: iso('09:00') }, 45), at('09:45'));
  assert.equal(cutFromDuration({ inicio_en: iso('09:00') }, null), null);
});

test('the second piece may go without task: it needs a description and stays in its store', () => {
  const base = { entry: entry({ origen: 'local' }), cut: at('10:00') };
  const refused = planSplit({ ...base, second: { tarea_id: null, descripcion: '  ' } });
  assert.equal(refused.ok, false);
  const plan = planSplit({ ...base, second: { tarea_id: null, descripcion: 'Llamada' } });
  assert.ok(plan.ok);
  assert.deepEqual(plan.steps[1]!.payload, {
    tarea_id: null,
    inicio_en: iso('10:00'),
    fin_en: iso('11:00'),
    descripcion: 'Llamada',
    imputado_en_odoo: false,
    destino: 'local',
  });
  const noChoice = planSplit({ ...base, second: { tarea_id: '', descripcion: 'x' } });
  assert.deepEqual(noChoice, { ok: false, reason: 'Elige la tarea del segundo tramo.' });
  // An entry without task can be split too; its first piece keeps no task.
  const own = planSplit({
    entry: entry({ tarea_id: null }),
    cut: at('10:00'),
    second: { tarea_id: 'tarea-b', descripcion: null },
  });
  assert.ok(own.ok);
  assert.deepEqual(own.steps[0]!.payload, { id: 'parte', version: 3, fin_en: iso('10:00') });
});
