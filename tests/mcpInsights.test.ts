import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorkspaceData } from '../src/domain/models.ts';
import { gapsOfDay, previousWorkedDay, subtract, tasksOfDay } from '../tools/mcp/insights.ts';

const at = (date: string, time: string) => `${date}T${time}:00+01:00`;
const ms = (iso: string) => Date.parse(iso);

function workspace(): WorkspaceData {
  const day = '2026-12-03';
  const entry = (id: string, task: string, start: string, end: string | null, text: string) => ({
    id,
    tarea_id: task,
    fecha: day,
    inicio_en: at(day, start),
    fin_en: end ? at(day, end) : null,
    descripcion: text,
    eliminado_en: null,
  });
  return {
    fichajes: [
      {
        id: 'f1',
        fecha: day,
        inicio_en: at(day, '08:00'),
        fin_en: at(day, '14:00'),
        eliminado_en: null,
      },
      { id: 'f2', fecha: day, inicio_en: at(day, '15:00'), fin_en: null, eliminado_en: null },
    ],
    entries: [
      entry('e1', 'A', '08:00', '10:00', 'Revisión'),
      entry('e2', 'B', '10:30', '13:00', 'API'),
      entry('e3', 'B', '15:00', '16:00', 'API'),
      { ...entry('e4', 'A', '16:00', '17:00', 'Borrado'), eliminado_en: at(day, '17:00') },
      { ...entry('e5', 'C', '09:00', '10:00', 'Antes'), fecha: '2026-11-28' },
    ],
    breaks: [{ id: 'b1', inicio_en: at(day, '13:30'), fin_en: at(day, '14:00') }],
  } as unknown as WorkspaceData;
}

test('subtract: removes every hole, in any order', () => {
  assert.deepEqual(
    subtract(
      [{ start: 0, end: 100 }],
      [
        { start: 50, end: 60 },
        { start: 10, end: 20 },
        { start: 90, end: 120 },
      ],
    ),
    [
      { start: 0, end: 10 },
      { start: 20, end: 50 },
      { start: 60, end: 90 },
    ],
  );
  assert.deepEqual(subtract([{ start: 0, end: 10 }], [{ start: -5, end: 15 }]), []);
});

test('cuadrar_dia: attended time without entry or break, with a suggested task', () => {
  const day = '2026-12-03';
  const gaps = gapsOfDay(workspace(), day, ms(at(day, '16:30')));
  assert.deepEqual(
    gaps.map((gap) => [
      new Date(gap.start).toISOString(),
      new Date(gap.end).toISOString(),
      gap.suggestedTaskId,
    ]),
    [
      // 10:00–10:30 after task A, 13:00–13:30 after B (break 13:30–14:00), the open
      // record after the last entry until now.
      ['2026-12-03T09:00:00.000Z', '2026-12-03T09:30:00.000Z', 'A'],
      ['2026-12-03T12:00:00.000Z', '2026-12-03T12:30:00.000Z', 'B'],
      ['2026-12-03T15:00:00.000Z', '2026-12-03T15:30:00.000Z', 'B'],
    ],
  );
});

test('resumen_para_standup: time and distinct descriptions per task; previous worked day', () => {
  const day = '2026-12-03';
  const tasks = tasksOfDay(workspace(), day, ms(at(day, '16:30')));
  assert.deepEqual(
    tasks.map((item) => [item.taskId, item.seconds / 3600, item.descriptions, item.running]),
    [
      ['B', 3.5, ['API'], false],
      ['A', 2, ['Revisión'], false],
    ],
  );
  assert.equal(previousWorkedDay(workspace(), '2026-12-04'), '2026-12-03');
  assert.equal(previousWorkedDay(workspace(), '2026-12-03'), '2026-11-28');
  assert.equal(previousWorkedDay(workspace(), '2026-11-28'), null);
});
