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
    servers: {
      chambapp: { type: 'http', url: 'http://127.0.0.1:47800/mcp' },
      'chambapp-contenedores': { type: 'http', url: 'http://host.docker.internal:47800/mcp' },
    },
  });
});

test('containers reach the same port through host.docker.internal', async () => {
  const { containerMcpUrl, containerInstallLink } =
    await import('../src/features/settings/copilotMcp.ts');
  assert.equal(containerMcpUrl('http://localhost:47801'), 'http://host.docker.internal:47801/mcp');
  const link = containerInstallLink('http://127.0.0.1:47800');
  assert.deepEqual(JSON.parse(decodeURIComponent(link.split('?')[1]!)), {
    name: 'chambapp-contenedores',
    type: 'http',
    url: 'http://host.docker.internal:47800/mcp',
  });
});

test('cloud edition: /api/mcp with a token kept by VS Code as a secret input', async () => {
  const { cloudMcpJson, cloudMcpUrl, cloudVscodeInstallLink, TOKEN_INPUT } =
    await import('../src/features/settings/copilotMcp.ts');
  const origin = 'https://chambapp-tracker.vercel.app/';
  assert.equal(cloudMcpUrl(origin), 'https://chambapp-tracker.vercel.app/api/mcp');
  const json = JSON.parse(cloudMcpJson(origin));
  assert.deepEqual(json.inputs, [
    {
      type: 'promptString',
      id: TOKEN_INPUT,
      description: 'Token personal de Chambapp (Ajustes → Copilot)',
      password: true,
    },
  ]);
  assert.equal(json.servers.chambapp.headers.Authorization, `Bearer \${input:${TOKEN_INPUT}}`);
  const link = cloudVscodeInstallLink(origin);
  assert.ok(link.startsWith('vscode:mcp/install?'));
  const config = JSON.parse(decodeURIComponent(link.slice('vscode:mcp/install?'.length)));
  assert.equal(config.name, 'chambapp');
  assert.equal(config.url, 'https://chambapp-tracker.vercel.app/api/mcp');
  assert.equal(config.inputs[0].password, true);
  assert.ok(!link.includes('chb_'), 'no token in the link');
});
