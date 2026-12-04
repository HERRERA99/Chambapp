// Chambapp local's MCP server for assistants such as GitHub Copilot (tools/mcp): the
// address nginx publishes it at and the links that add it to VS Code in one click.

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
