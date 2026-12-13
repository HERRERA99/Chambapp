import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_TASK_ALIAS_LENGTH,
  formatTaskName,
  isValidTaskAlias,
  normalizeTaskAlias,
  taskAliasOf,
} from '../src/domain/taskAlias.ts';

test('isValidTaskAlias accepts absent, null, and non-blank text within the limit', () => {
  assert.equal(isValidTaskAlias(undefined), true);
  assert.equal(isValidTaskAlias(null), true);
  assert.equal(isValidTaskAlias('lo del login'), true);
  assert.equal(isValidTaskAlias('a'.repeat(MAX_TASK_ALIAS_LENGTH)), true);
  // Surrogate pairs count as a single Unicode character.
  assert.equal(isValidTaskAlias('🔥'.repeat(MAX_TASK_ALIAS_LENGTH)), true);

  assert.equal(isValidTaskAlias(''), false);
  assert.equal(isValidTaskAlias('   \t\n '), false);
  assert.equal(isValidTaskAlias('a'.repeat(MAX_TASK_ALIAS_LENGTH + 1)), false);
  assert.equal(isValidTaskAlias(123), false);
});

test('normalizeTaskAlias trims, clears empty values to null, and rejects overlong values', () => {
  assert.equal(normalizeTaskAlias(undefined), null);
  assert.equal(normalizeTaskAlias(null), null);
  assert.equal(normalizeTaskAlias(''), null);
  assert.equal(normalizeTaskAlias('   '), null);
  assert.equal(normalizeTaskAlias('  lo del login  '), 'lo del login');
  assert.throws(() => normalizeTaskAlias('x'.repeat(MAX_TASK_ALIAS_LENGTH + 1)), /120/);
});

test('taskAliasOf and formatTaskName keep the real title visible alongside the alias', () => {
  assert.equal(taskAliasOf(null), null);
  assert.equal(taskAliasOf({ alias: '   ' }), null);
  assert.equal(taskAliasOf({ alias: '  lo del login  ' }), 'lo del login');

  assert.equal(
    formatTaskName({ titulo: '[T443212] Revisión OAuth2', alias: 'lo del login' }),
    'lo del login · [T443212] Revisión OAuth2',
  );
  assert.equal(
    formatTaskName({ titulo: '[T443212] Revisión OAuth2', alias: null }),
    '[T443212] Revisión OAuth2',
  );
  assert.equal(formatTaskName(null, 'Tarea no disponible'), 'Tarea no disponible');
});
