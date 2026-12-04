// Chambapp's MCP server for assistants such as GitHub Copilot (tools/mcp): the address
// it is served at and the links that add it to VS Code in one click.
//   - Chambapp local: http://127.0.0.1:<port>/mcp (nginx), no token: it never leaves the PC.
//   - Cloud: https://<app>/api/mcp (api/mcp.js) with a personal token. VS Code asks for the
//     token once and keeps it in its secret storage (an input with password: true).

/** http://127.0.0.1:<port>/mcp of this installation (the app's own origin). */
export function mcpUrl(origin: string) {
  return `${origin.replace(/\/+$/, '')}/mcp`;
}

/** Server entry for VS Code's mcp.json (`servers` key). */
export function mcpServerConfig(origin: string) {
  return { type: 'http' as const, url: mcpUrl(origin) };
}

/** Text to paste in VS Code's mcp.json when the install link cannot be used. */
export function mcpJson(origin: string) {
  return JSON.stringify({ servers: { chambapp: mcpServerConfig(origin) } }, null, 2);
}

/** `vscode:mcp/install?…` link: VS Code asks for confirmation and adds the server. */
export function vscodeInstallLink(origin: string, insiders = false) {
  const config = { name: 'chambapp', ...mcpServerConfig(origin) };
  return `${insiders ? 'vscode-insiders' : 'vscode'}:mcp/install?${encodeURIComponent(JSON.stringify(config))}`;
}

/** Id of the VS Code input that holds the personal token of the cloud edition. */
export const TOKEN_INPUT = 'chambapp-token';

/** https://<app>/api/mcp of the cloud edition. */
export function cloudMcpUrl(origin: string) {
  return `${origin.replace(/\/+$/, '')}/api/mcp`;
}

const tokenInputs = [
  {
    type: 'promptString' as const,
    id: TOKEN_INPUT,
    description: 'Token personal de Chambapp (Ajustes → Copilot)',
    password: true,
  },
];

/** Cloud server entry: the token is asked once and kept by VS Code as a secret. */
export function cloudMcpServerConfig(origin: string) {
  return {
    type: 'http' as const,
    url: cloudMcpUrl(origin),
    headers: { Authorization: `Bearer \${input:${TOKEN_INPUT}}` },
  };
}

/** mcp.json for the cloud edition (inputs + servers). */
export function cloudMcpJson(origin: string) {
  return JSON.stringify(
    { inputs: tokenInputs, servers: { chambapp: cloudMcpServerConfig(origin) } },
    null,
    2,
  );
}

/** `vscode:mcp/install?…` link of the cloud edition, with its token input. */
export function cloudVscodeInstallLink(origin: string, insiders = false) {
  const config = { name: 'chambapp', ...cloudMcpServerConfig(origin), inputs: tokenInputs };
  return `${insiders ? 'vscode-insiders' : 'vscode'}:mcp/install?${encodeURIComponent(JSON.stringify(config))}`;
}
