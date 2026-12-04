// Bundles the HTTP MCP server (tools/mcp/http.ts and everything it imports, node_modules
// included) into one file, dist-mcp/http.mjs, so the container needs only Node.
//   node tools/mcp/build.mjs
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

await build({
  root,
  configFile: false,
  logLevel: 'warn',
  publicDir: false,
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: resolve(root, 'tools/mcp/http.ts'),
    outDir: resolve(root, 'dist-mcp'),
    emptyOutDir: true,
    target: 'node24',
    minify: false,
    rolldownOptions: { output: { entryFileNames: 'http.mjs', codeSplitting: false } },
  },
});
console.log('dist-mcp/http.mjs');
