// Bundles the MCP servers (tools/mcp/http.ts and cloud.ts, with everything they import,
// node_modules included) into single files in dist-mcp/, so they need only Node.
//   node tools/mcp/build.mjs
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

// http.mjs: the chambapp-local-mcp container. cloud.mjs: api/mcp.js (Vercel function).
for (const [entry, file] of [
  ['http.ts', 'http.mjs'],
  ['cloud.ts', 'cloud.mjs'],
]) {
  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    ssr: { noExternal: true, target: 'node' },
    build: {
      ssr: resolve(root, 'tools/mcp', entry),
      outDir: resolve(root, 'dist-mcp'),
      emptyOutDir: file === 'http.mjs',
      target: 'node24',
      minify: false,
      rolldownOptions: { output: { entryFileNames: file, codeSplitting: false } },
    },
  });
  console.log(`dist-mcp/${file}`);
}
