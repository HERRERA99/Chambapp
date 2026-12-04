import assert from 'node:assert/strict';
import test from 'node:test';
import { mcpJson, mcpUrl, vscodeInstallLink } from '../src/features/settings/copilotMcp.ts';

test('MCP address follows the installation origin', () => {
  assert.equal(mcpUrl('http://127.0.0.1:47800'), 'http://127.0.0.1:47800/mcp');
  assert.equal(mcpUrl('http://localhost:47801/'), 'http://localhost:47801/mcp');
});

test('VS Code install link carries a named HTTP server', () => {
  const link = vscodeInstallLink('http://127.0.0.1:47800');
  assert.ok(link.startsWith('vscode:mcp/install?'));
  assert.deepEqual(JSON.parse(decodeURIComponent(link.split('?')[1]!)), {
    name: 'chambapp',
    type: 'http',
    url: 'http://127.0.0.1:47800/mcp',
  });
  assert.ok(vscodeInstallLink('http://127.0.0.1:47800', true).startsWith('vscode-insiders:'));
});

test('manual configuration is VS Code mcp.json', () => {
  assert.deepEqual(JSON.parse(mcpJson('http://127.0.0.1:47800')), {
    servers: { chambapp: { type: 'http', url: 'http://127.0.0.1:47800/mcp' } },
  });
});
