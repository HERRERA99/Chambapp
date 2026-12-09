import assert from 'node:assert/strict';
import test from 'node:test';
import { tutorialSeen } from '../src/features/tutorial/tutorialState.ts';

const storage = (values: Record<string, string>) => ({
  getItem: (key: string) => values[key] ?? null,
});

test('the tutorial shows until the profile or this browser says it was seen', () => {
  assert.equal(tutorialSeen({}, 'u1', storage({})), false);
  assert.equal(tutorialSeen({ tutorial_visto: true }, 'u1', storage({})), true);
  // Only `true` counts: any other value is not a decision of the user.
  assert.equal(tutorialSeen({ tutorial_visto: 'si' }, 'u1', storage({})), false);
  assert.equal(tutorialSeen({}, 'u1', storage({ 'chambapp:tutorial-visto:u1': '1' })), true);
  // Seen by another account in this browser: still shown to this one.
  assert.equal(tutorialSeen({}, 'u2', storage({ 'chambapp:tutorial-visto:u1': '1' })), false);
  assert.equal(tutorialSeen(undefined, null, null), false);
});

test('each tour is remembered on its own', async () => {
  const { MCP_TUTORIAL_PREFERENCE, tutorialSeen } =
    await import('../src/features/tutorial/tutorialState.ts');
  const storage = {
    getItem: (key: string) => (key === 'chambapp:tutorial-mcp-visto:u1' ? '1' : null),
  };
  assert.equal(tutorialSeen({}, 'u1', storage, MCP_TUTORIAL_PREFERENCE), true);
  assert.equal(tutorialSeen({}, 'u1', storage), false);
  assert.equal(
    tutorialSeen({ tutorial_visto: true }, 'u2', storage, MCP_TUTORIAL_PREFERENCE),
    false,
  );
  assert.equal(
    tutorialSeen({ tutorial_mcp_visto: true }, 'u2', null, MCP_TUTORIAL_PREFERENCE),
    true,
  );
});
