import assert from 'node:assert/strict';
import test from 'node:test';
import {
  describeAffected,
  planBreak,
  planEntry,
  subtractIntervals,
} from '../src/domain/overlap.ts';
import type { PlannedEntry } from '../src/domain/overlap.ts';

const at = (time: string) => Date.parse(`2026-12-01T${time}:00.000Z`);
const iso = (time: string) => new Date(at(time)).toISOString();
const now = at('20:00');

function entry(id: string, start: string, end: string | null, extra: Partial<PlannedEntry> = {}) {
  return {
    id,
    version: 1,
    tarea_id: `task-${id}`,
    inicio_en: iso(start),
    fin_en: end ? iso(end) : null,
    descripcion: null,
    imputado_en_odoo: false,
    label: id,
    ...extra,
  } satisfies PlannedEntry;
}

test('subtractIntervals splits, trims and drops covered pieces', () => {
  assert.deepEqual(subtractIntervals({ start: 0, end: 10 }, [{ start: 3, end: 5 }]), [
    { start: 0, end: 3 },
    { start: 5, end: 10 },
  ]);
  assert.deepEqual(subtractIntervals({ start: 0, end: 10 }, [{ start: -1, end: 4 }]), [
    { start: 4, end: 10 },
  ]);
  assert.deepEqual(subtractIntervals({ start: 0, end: 10 }, [{ start: 0, end: 10 }]), []);
});

test('a shorter new entry splits the longer one in two and sits in the middle', () => {
  const plan = planEntry({
    draft: { start: at('10:00'), end: at('11:00') },
    draftPayload: { tarea_id: 'nueva', descripcion: null, imputado_en_odoo: false },
    entries: [entry('larga', '09:00', '13:00')],
    breaks: [],
    now,
  });
  assert.ok(plan.ok);
  assert.deepEqual(
    plan.steps.map((step) => [step.action, step.payload.inicio_en, step.payload.fin_en]),
    [
      ['editar_parte', iso('09:00'), iso('10:00')],
      ['crear_parte', iso('10:00'), iso('11:00')],
      ['crear_parte', iso('11:00'), iso('13:00')],
    ],
  );
  assert.equal(plan.steps[2].payload.tarea_id, 'task-larga');
  assert.deepEqual(describeAffected(plan), ['«larga» se dividirá en dos']);
});

test('a longer new entry yields to a shorter existing one', () => {
  const plan = planEntry({
    draft: { start: at('09:00'), end: at('13:00') },
    draftPayload: { tarea_id: 'nueva', descripcion: null, imputado_en_odoo: false },
    entries: [entry('corta', '10:00', '11:00')],
    breaks: [],
    now,
  });
  assert.ok(plan.ok);
  assert.equal(plan.affected.length, 0);
  assert.deepEqual(
    plan.steps.map((step) => [step.action, step.payload.inicio_en, step.payload.fin_en]),
    [
      ['crear_parte', iso('09:00'), iso('10:00')],
      ['crear_parte', iso('11:00'), iso('13:00')],
    ],
  );
});

test('breaks always win over a new entry', () => {
  const plan = planEntry({
    draft: { start: at('12:00'), end: at('15:00') },
    draftPayload: { tarea_id: 'nueva', descripcion: null, imputado_en_odoo: false },
    entries: [],
    breaks: [{ id: 'comida', inicio_en: iso('13:00'), fin_en: iso('14:00') }],
    now,
  });
  assert.ok(plan.ok);
  assert.deepEqual(plan.pieces, [
    { start: at('12:00'), end: at('13:00') },
    { start: at('14:00'), end: at('15:00') },
  ]);
});

test('editing an entry keeps its id for the first piece and orders shrinks first', () => {
  const plan = planEntry({
    draft: { start: at('10:30'), end: at('11:00') },
    draftId: 'editada',
    draftVersion: 4,
    draftPayload: { tarea_id: 'x', descripcion: 'd', imputado_en_odoo: false, confirmar_zona: 'Z' },
    entries: [entry('editada', '15:00', '15:30'), entry('larga', '10:00', '12:00')],
    breaks: [],
    now,
  });
  assert.ok(plan.ok);
  assert.deepEqual(
    plan.steps.map((step) => [step.action, step.payload.id ?? null]),
    [
      ['editar_parte', 'larga'],
      ['editar_parte', 'editada'],
      ['crear_parte', null],
    ],
  );
  assert.equal(plan.steps[1].payload.version, 4);
});

test('imputed entries are never cut', () => {
  const imputed = planEntry({
    draft: { start: at('10:00'), end: at('10:30') },
    draftPayload: { tarea_id: 'nueva' },
    entries: [entry('enviada', '09:00', '12:00', { imputado_en_odoo: true })],
    breaks: [],
    now,
  });
  assert.equal(imputed.ok, false);
  // A running timer the extension is sending is not touched either.
  const locked = planBreak({
    pause: { start: at('19:00'), end: at('19:30') },
    entries: [entry('crono', '18:00', null, { locked: 'Enviando a Odoo' })],
    now,
  });
  assert.deepEqual(locked, { ok: false, reason: 'Enviando a Odoo' });
});

test('a running timer goes on after an entry placed over its past', () => {
  // Timer since 18:00, it is 20:00: a meeting from 18:30 to 19:00 of another task.
  const plan = planEntry({
    draft: { start: at('18:30'), end: at('19:00') },
    draftPayload: { tarea_id: 'reunion', descripcion: null, imputado_en_odoo: false },
    entries: [entry('crono', '18:00', null)],
    breaks: [],
    now,
  });
  assert.ok(plan.ok);
  assert.deepEqual(
    plan.steps.map((step) => [step.action, step.payload.inicio_en, step.payload.fin_en]),
    [
      // First the timer moves its start past the meeting (it keeps running)…
      ['editar_parte', iso('19:00'), undefined],
      // …then the meeting and what the timer had counted before it.
      ['crear_parte', iso('18:30'), iso('19:00')],
      ['crear_parte', iso('18:00'), iso('18:30')],
    ],
  );
  assert.equal(plan.affected[0]!.result, 'continua');
  assert.match(describeAffected(plan)[0]!, /seguirá con el cronómetro en marcha/);
});

test('an entry reaching the present stops the running timer where it starts', () => {
  // It is 20:00; a call that started at 19:30 and ends at 20:30 (in the future).
  const plan = planEntry({
    draft: { start: at('19:30'), end: at('20:30') },
    draftPayload: { tarea_id: 'llamada', descripcion: null, imputado_en_odoo: false },
    entries: [entry('crono', '18:00', null)],
    breaks: [],
    now,
  });
  assert.ok(plan.ok);
  assert.deepEqual(plan.steps[0], {
    action: 'editar_parte',
    payload: { id: 'crono', version: 1, inicio_en: iso('18:00'), fin_en: iso('19:30') },
  });
  assert.equal(plan.steps[1]!.action, 'crear_parte');
  assert.equal(plan.affected[0]!.result, 'detenido');
  // Covering the whole timer removes it (discarding the running entry).
  const covered = planEntry({
    draft: { start: at('17:00'), end: at('21:00') },
    draftPayload: { tarea_id: 'llamada' },
    entries: [entry('crono', '18:00', null)],
    breaks: [],
    now,
  });
  assert.ok(covered.ok);
  assert.deepEqual(covered.steps[0], {
    action: 'eliminar_parte',
    payload: { id: 'crono', version: 1, descartar_activo: true },
  });
});

test('a break over a running timer: it goes on after it, or stops when it has begun', () => {
  const lunch = planBreak({
    pause: { start: at('19:00'), end: at('19:30') },
    entries: [entry('crono', '18:00', null)],
    now,
  });
  assert.ok(lunch.ok);
  assert.deepEqual(
    lunch.steps.map((step) => [step.action, step.payload.inicio_en, step.payload.fin_en]),
    [
      ['editar_parte', iso('19:30'), undefined],
      ['crear_parte', iso('18:00'), iso('19:00')],
    ],
  );
  const now_ = planBreak({
    pause: { start: at('19:50'), end: at('20:30') },
    entries: [entry('crono', '18:00', null)],
    now,
  });
  assert.ok(now_.ok);
  assert.deepEqual(now_.steps, [
    {
      action: 'editar_parte',
      payload: { id: 'crono', version: 1, inicio_en: iso('18:00'), fin_en: iso('19:50') },
    },
  ]);
  // A break later today does not touch the timer yet (it is cut when it stops).
  const later = planBreak({
    pause: { start: at('21:00'), end: at('21:30') },
    entries: [entry('crono', '18:00', null)],
    now,
  });
  assert.ok(later.ok);
  assert.deepEqual(later.steps, []);
});

test('a break cuts, splits or removes every entry it touches', () => {
  const plan = planBreak({
    pause: { start: at('13:00'), end: at('14:00') },
    entries: [
      entry('mañana', '09:00', '13:30'),
      entry('dentro', '13:10', '13:50'),
      entry('cruza', '13:55', '16:00'),
      entry('lejos', '17:00', '18:00'),
    ],
    now,
  });
  assert.ok(plan.ok);
  assert.deepEqual(
    plan.affected.map((item) => [item.id, item.result]),
    [
      ['mañana', 'recortado'],
      ['dentro', 'eliminado'],
      ['cruza', 'recortado'],
    ],
  );
  assert.deepEqual(
    plan.steps.map((step) => step.action),
    ['editar_parte', 'eliminar_parte', 'editar_parte'],
  );
});

test('personal-matter hours lower the day target; holidays cancel it', async () => {
  const { dayTargetSeconds, personalMinutesInYear } = await import('../src/domain/calendar.ts');
  const absence = (
    tipo: 'festivo' | 'asuntos_propios',
    minutos: number | null,
    inicio = '2026-12-01',
  ) => ({
    id: tipo,
    usuario_id: 'u',
    titulo: tipo,
    tipo,
    inicio,
    fin: inicio,
    minutos,
    fuente: 'manual' as const,
    ambito: null,
    creado_en: '',
    actualizado_en: '',
    version: 1,
  });
  assert.deepEqual(dayTargetSeconds(8 * 3600, [absence('asuntos_propios', 150)]), {
    targetSeconds: 8 * 3600 - 150 * 60,
    personalSeconds: 150 * 60,
  });
  assert.deepEqual(dayTargetSeconds(2 * 3600, [absence('asuntos_propios', 180)]), {
    targetSeconds: 0,
    personalSeconds: 2 * 3600,
  });
  assert.deepEqual(
    dayTargetSeconds(8 * 3600, [absence('asuntos_propios', 60), absence('festivo', null)]),
    { targetSeconds: 0, personalSeconds: 0 },
  );
  assert.equal(
    personalMinutesInYear(
      [absence('asuntos_propios', 60), absence('asuntos_propios', 30, '2025-05-02')],
      2026,
    ),
    60,
  );
});

test('a stopped timer that crossed a break is cut around it', async () => {
  const { planAroundBreaks } = await import('../src/domain/overlap.ts');
  const steps = planAroundBreaks(entry('crono', '12:00', '15:00'), [
    { id: 'b', inicio_en: iso('13:00'), fin_en: iso('14:00') },
  ]);
  assert.deepEqual(
    steps.map((step) => [step.action, step.payload.inicio_en, step.payload.fin_en]),
    [
      ['editar_parte', iso('12:00'), iso('13:00')],
      ['crear_parte', iso('14:00'), iso('15:00')],
    ],
  );
  assert.deepEqual(planAroundBreaks(entry('lejos', '16:00', '17:00'), []), []);
});

test('a draft trimmed at one end by a shorter entry is still saved as the trimmed piece', () => {
  const plan = planEntry({
    draft: { start: at('09:00'), end: at('11:00') },
    draftPayload: { tarea_id: 'nueva' },
    entries: [entry('corta', '10:30', '11:00')],
    breaks: [],
    now,
  });
  assert.ok(plan.ok);
  assert.equal(plan.steps.length, 1);
  assert.equal(plan.adjusted, true);
  assert.equal(plan.steps[0]!.payload.fin_en, iso('10:30'));
  const clean = planEntry({
    draft: { start: at('09:00'), end: at('10:00') },
    draftPayload: { tarea_id: 'nueva' },
    entries: [entry('lejos', '12:00', '13:00')],
    breaks: [],
    now,
  });
  assert.ok(clean.ok);
  assert.equal(clean.adjusted, false);
});

test('an archived entry may shrink but is never split (its remainder could not be created)', () => {
  const split = planEntry({
    draft: { start: at('10:00'), end: at('11:00') },
    draftPayload: { tarea_id: 'nueva' },
    entries: [entry('archivada', '09:00', '13:00', { archived: true })],
    breaks: [],
    now,
  });
  assert.equal(split.ok, false);
  const trim = planBreak({
    pause: { start: at('12:30'), end: at('14:00') },
    entries: [entry('archivada', '09:00', '13:00', { archived: true })],
    now,
  });
  assert.ok(trim.ok);
  assert.deepEqual(
    trim.steps.map((step) => step.action),
    ['editar_parte'],
  );
});

test('pieces of an entry without task keep it without task and in its own store', () => {
  const plan = planEntry({
    draft: { start: at('10:00'), end: at('11:00') },
    draftPayload: { tarea_id: 'nueva', descripcion: null, imputado_en_odoo: false },
    entries: [
      entry('suelta', '09:00', '13:00', {
        tarea_id: null,
        descripcion: 'Reunión',
        origen: 'local',
      }),
    ],
    breaks: [],
    now,
  });
  assert.ok(plan.ok);
  const tail = plan.steps[2]!;
  assert.equal(tail.action, 'crear_parte');
  assert.equal(tail.payload.tarea_id, null);
  assert.equal(tail.payload.descripcion, 'Reunión');
  assert.equal(tail.payload.destino, 'local');
});
