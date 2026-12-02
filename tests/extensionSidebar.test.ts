import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareVersions,
  extensionSidebarState,
} from '../src/features/extension/extensionSidebarState.ts';

test('the sidebar only offers a download when there is something to download', () => {
  const missing = { available: false, connected: false, version: null };
  assert.equal(extensionSidebarState(missing, '0.8.0').kind, 'install');
  const old = { available: true, connected: true, version: '0.6.0' };
  assert.equal(extensionSidebarState(old, '0.8.0').kind, 'update');
  const signedOut = { available: true, connected: false, version: '0.8.0' };
  assert.equal(extensionSidebarState(signedOut, '0.8.0').kind, 'connect');
  const fine = { available: true, connected: true, version: '0.8.0' };
  assert.deepEqual(extensionSidebarState(fine, '0.8.0'), { kind: 'ok', version: '0.8.0' });
  // Unknown published version (no package on this server): never nag to update.
  assert.equal(extensionSidebarState(fine, null).kind, 'ok');
});

test('versions compare numerically', () => {
  assert.equal(compareVersions('0.10.0', '0.9.1'), 1);
  assert.equal(compareVersions('0.8', '0.8.0'), 0);
  assert.equal(compareVersions('0.7.0', '0.8.0'), -1);
});
