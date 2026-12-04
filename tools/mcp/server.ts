// MCP server for Chambapp local over stdio: the client (VS Code, Copilot CLI…) launches it.
//   node --experimental-strip-types tools/mcp/server.ts
// Talks to http://127.0.0.1:47800/rest/v1 (CHAMBAPP_URL or CHAMBAPP_PORT to change it).
// Most people do not need this: the chambapp-local-mcp container serves the same tools
// at http://127.0.0.1:47800/mcp (see http.ts and docs/copilot-mcp.md).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './tools.ts';

await createServer().connect(new StdioServerTransport());
