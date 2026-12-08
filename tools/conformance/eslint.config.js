// ESLint para tools/conformance (scripts de Node en .mjs). Se invoca con
// `eslint -c tools/conformance/eslint.config.js tools/conformance` desde `npm run lint`.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['capturas'] },
  js.configs.recommended,
  { languageOptions: { globals: globals.node } },
];
