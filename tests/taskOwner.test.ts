import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanAssignees,
  isAssigneeList,
  isOwner,
  knownPeople,
  matchesOwner,
  ownerFromAssignees,
  parseAssignees,
} from '../src/domain/taskOwner.ts';
import { taskQueue } from '../src/features/tasks/taskQueue.ts';
import type { Project, Task } from '../src/domain/models.ts';

test('names are cleaned and validated like the database', () => {
  assert.deepEqual(cleanAssignees([' Ana  García', 'Luis', '', 'Ana García']), [
    'Ana García',
    'Luis',
  ]);
  assert.deepEqual(parseAssignees('Ana; Luis,\nMarta , Ana'), ['Ana', 'Luis', 'Marta']);
  assert.equal(isOwner(null), true);
  assert.equal(isOwner(' Ana'), false);
  assert.equal(isOwner('x'.repeat(121)), false);
  assert.equal(isAssigneeList(['Ana', 'Ana']), false);
  assert.equal(isAssigneeList(Array.from({ length: 21 }, (_, index) => `P${index}`)), false);
});

test('an Odoo task is mine unless the signed-in user is not among its assignees', () => {
  assert.equal(ownerFromAssignees(['Ana García', 'Laura Sanz'], 'laura  sanz'), null);
  assert.equal(ownerFromAssignees(['Ana García', 'Luis'], 'Laura Sanz'), 'Ana García');
  // Nobody assigned, or the Odoo user is unknown: it stays the user's.
  assert.equal(ownerFromAssignees([], 'Laura Sanz'), null);
  assert.equal(ownerFromAssignees(['Ana García'], null), null);
  assert.equal(ownerFromAssignees(['Ángela'], 'angela'), null);
});

test('the task list filters mine and others’ tasks and finds them by person', () => {
  const projects = [{ id: 'p', nombre: 'P', archivado_en: null }] as Project[];
  const task = (id: string, extra: Partial<Task>) =>
    ({
      id,
      proyecto_id: 'p',
      titulo: id,
      descripcion: null,
      odoo_id: null,
      estado: 'pendiente',
      archivado_en: null,
      eliminado_en: null,
      actualizado_en: '2026-12-01T00:00:00Z',
      ...extra,
    }) as Task;
  const tasks = [
    task('mia', {}),
    task('vieja', { responsable: undefined }),
    task('ajena', { responsable: 'Ana García', asignados: ['Ana García', 'Luis'] }),
  ];
  const ids = (owner: 'todas' | 'mias' | 'otros', query = '') =>
    taskQueue({ tasks, projects, query, projectId: null, owner }).active.map((t) => t.id);
  assert.deepEqual(ids('mias').sort(), ['mia', 'vieja']);
  assert.deepEqual(ids('otros'), ['ajena']);
  assert.deepEqual(ids('todas', 'luis'), ['ajena']);
  assert.equal(matchesOwner({ responsable: null }, 'mias'), true);
  assert.deepEqual(knownPeople(tasks), ['Ana García', 'Luis']);
});
