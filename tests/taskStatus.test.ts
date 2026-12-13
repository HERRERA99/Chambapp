import assert from 'node:assert/strict';
import test from 'node:test';
import { boardColumns, moveProblem, promoteOnStart } from '../src/features/tasks/taskStatus.ts';
import type { Project, Task } from '../src/domain/models.ts';

const task = (id: string, estado: Task['estado'], extra: Partial<Task> = {}) =>
  ({ id, version: 3, estado, proyecto_id: 'p', archivado_en: null, ...extra }) as Task;
const projects = [{ id: 'p', archivado_en: null }] as Project[];

test('starting the timer puts a pending task «En curso», and nothing else', () => {
  assert.deepEqual(promoteOnStart(task('a', 'pendiente')), {
    id: 'a',
    version: 3,
    estado: 'en_curso',
  });
  assert.equal(promoteOnStart(task('a', 'en_curso')), null);
  assert.equal(promoteOnStart(task('a', 'completada')), null);
  assert.equal(promoteOnStart(undefined), null);
});

test('board moves: the running task is not completed, archived or locked ones do not move', () => {
  const free = { projects, runningTaskId: null, locked: null };
  assert.equal(moveProblem(task('a', 'pendiente'), 'completada', free), null);
  assert.match(
    moveProblem(task('a', 'en_curso'), 'completada', { ...free, runningTaskId: 'a' })!,
    /cronómetro/,
  );
  assert.equal(
    moveProblem(task('a', 'en_curso'), 'pendiente', { ...free, runningTaskId: 'a' }),
    null,
  );
  assert.match(
    moveProblem(task('a', 'pendiente', { archivado_en: '2026-01-01' }), 'en_curso', free)!,
    /archivadas/,
  );
  assert.equal(
    moveProblem(task('a', 'pendiente'), 'en_curso', { ...free, locked: 'Enviando a Odoo' }),
    'Enviando a Odoo',
  );
  assert.equal(moveProblem(task('a', 'pendiente'), 'pendiente', free), null);
});

test('a move being saved already shows in its new column', () => {
  const columns = boardColumns(
    [task('a', 'pendiente'), task('b', 'en_curso'), task('c', 'completada')],
    new Map([['a', 'completada' as const]]),
  );
  assert.deepEqual(
    Object.fromEntries(Object.entries(columns).map(([key, list]) => [key, list.map((t) => t.id)])),
    { pendiente: [], en_curso: ['b'], completada: ['a', 'c'] },
  );
});
