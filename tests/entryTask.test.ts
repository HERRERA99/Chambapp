import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assignableTasks,
  assignTaskPayloads,
  entriesWithoutTask,
  hasTask,
  inTasks,
  mixedStores,
} from '../src/domain/entryTask.ts';
import type { Project, Task, TimeEntry } from '../src/domain/models.ts';

function entry(id: string, extra: Partial<TimeEntry> = {}) {
  return {
    id,
    version: 1,
    tarea_id: null,
    proyecto_id: null,
    inicio_en: `2026-12-0${id.length}T08:00:00Z`,
    eliminado_en: null,
    ...extra,
  } as TimeEntry;
}
const project = (id: string, extra: Partial<Project> = {}) =>
  ({ id, eliminado_en: null, archivado_en: null, ...extra }) as Project;
const task = (id: string, proyecto_id: string, extra: Partial<Task> = {}) =>
  ({ id, proyecto_id, eliminado_en: null, archivado_en: null, ...extra }) as Task;

test('entries without task: listed newest first, never matched by a task filter', () => {
  const entries = [
    entry('a', { tarea_id: 't1' }),
    entry('bb'),
    entry('ccc'),
    entry('dddd', { eliminado_en: '2026-12-05T00:00:00Z' }),
  ];
  assert.deepEqual(
    entriesWithoutTask(entries).map((item) => item.id),
    ['ccc', 'bb'],
  );
  assert.deepEqual(
    entries.filter(hasTask).map((item) => item.id),
    ['a'],
  );
  assert.deepEqual(
    entries.filter(inTasks(new Set(['t1', 'other']))).map((item) => item.id),
    ['a'],
  );
});

test('assignable tasks are active and live in the same store as the entries', () => {
  const data = {
    projects: [
      project('cloud'),
      project('local', { origen: 'local' }),
      project('old', { archivado_en: '2026-01-01T00:00:00Z' }),
    ],
    tasks: [
      task('c1', 'cloud'),
      task('c2', 'cloud', { archivado_en: '2026-01-01T00:00:00Z' }),
      task('l1', 'local', { origen: 'local' }),
      task('o1', 'old'),
      task('gone', 'missing'),
    ],
  };
  const ids = (tasks: Task[]) => tasks.map((item) => item.id);
  assert.deepEqual(ids(assignableTasks(data, [entry('a')])), ['c1']);
  assert.deepEqual(ids(assignableTasks(data, [entry('a', { origen: 'local' })])), ['l1']);
  assert.deepEqual(ids(assignableTasks(data, [])), ['c1', 'l1']);
  const mixed = [entry('a'), entry('b', { origen: 'local' })];
  assert.equal(mixedStores(mixed), true);
  assert.equal(mixedStores([entry('a'), entry('b', { origen: 'nube' })]), false);
  assert.deepEqual(assignableTasks(data, mixed), []);
});

test('assignment payloads only touch live entries that still have no task', () => {
  assert.deepEqual(
    assignTaskPayloads(
      [
        entry('a', { version: 3 }),
        entry('b', { tarea_id: 't9' }),
        entry('c', { eliminado_en: '2026-12-05T00:00:00Z' }),
      ],
      't1',
    ),
    [{ id: 'a', version: 3, tarea_id: 't1' }],
  );
});
