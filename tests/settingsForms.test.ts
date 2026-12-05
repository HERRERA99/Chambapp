import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

// The Settings page is one <form>. A <form> inside it is invalid HTML: browsers submit the
// whole page instead (it reloads and the action is lost, as happened with «Crear token»).
// Its sections create things with type="button" and Enter handlers, or in a portal.
const formTags = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .match(/<form(\s|>|$)/gm)?.length ?? 0;

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the Settings page is the only form: its sections have none', () => {
  assert.equal(formTags(read('../src/features/settings/SettingsPage.tsx')), 1);
  const dir = new URL('../src/features/settings/components/', import.meta.url);
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.tsx')))
    assert.equal(formTags(read(`../src/features/settings/components/${file}`)), 0, file);
});
