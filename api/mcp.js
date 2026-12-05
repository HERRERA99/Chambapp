// Vercel function: the MCP server of the cloud edition at /api/mcp (see tools/mcp/cloud.ts).
// dist-mcp/cloud.mjs is bundled by `npm run build` (tools/mcp/build.mjs), before Vercel
// builds the functions.
import { handleCloudMcp } from '../dist-mcp/cloud.mjs';

export const config = { maxDuration: 30 };

export const POST = (request) => handleCloudMcp(request);
export const GET = POST;
export const DELETE = POST;
