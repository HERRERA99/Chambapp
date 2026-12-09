import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  cleanTaskDescription,
  isTaskDescription,
} from '../src/domain/taskDescription.ts';
import { isLocalOperation } from '../src/features/extension/protocol.ts';

test('task descriptions are trimmed, keep their line breaks and empty means none', () => {
  assert.equal(cleanTaskDescription('  # Hola\r\n\r\n- a  '), '# Hola\n\n- a');
  assert.equal(cleanTaskDescription('   '), null);
  assert.equal(cleanTaskDescription(null), null);
  assert.ok(isTaskDescription('x'.repeat(MAX_TASK_DESCRIPTION_LENGTH)));
  assert.ok(!isTaskDescription('x'.repeat(MAX_TASK_DESCRIPTION_LENGTH + 1)));
  assert.ok(!isTaskDescription(4));
});

test('the extension may send a description with a local task, within the limit', () => {
  const tarea = {
    proyecto_id: '7d9e1f7a-4b8c-4d2e-9f00-112233445566',
    titulo: 'T',
    odoo_id: null,
    odoo_url: null,
  };
  assert.ok(isLocalOperation({ kind: 'crear-tarea', tarea }));
  assert.ok(isLocalOperation({ kind: 'crear-tarea', tarea: { ...tarea, descripcion: '# a' } }));
  assert.ok(
    !isLocalOperation({
      kind: 'crear-tarea',
      tarea: { ...tarea, descripcion: 'x'.repeat(MAX_TASK_DESCRIPTION_LENGTH + 1) },
    }),
  );
});
