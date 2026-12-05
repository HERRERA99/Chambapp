// Spanish catalog of the interface, from the source: the first argument of every
// tx('…') and msg('…') in src/app, src/shared, src/features and src/i18n, plus the
// messages that src/domain and src/lib throw or return (the interface shows them through
// translateError, so they are translated there): the values of the errors.ts map, the
// first argument of `new …Error('…')` and `super('…')`, and `reason: '…'`.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const LOCALES = join(root, 'src/i18n/locales');
const ts = createRequire(import.meta.url)('typescript');

const FOLDERS = ['src/app', 'src/shared', 'src/features', 'src/i18n'];
/** Code outside the interface whose Spanish messages the interface translates. */
const MESSAGE_FOLDERS = ['src/domain', 'src/lib'];
const ERROR_MAP = join('src', 'lib', 'supabase', 'errors.ts');
const isMessage = (text) => /^[A-ZÁÉÍÓÚÑ¿¡]/.test(text) && /\s/.test(text);

function* walk(folder) {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) yield path;
  }
}

const literal = (node) =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;

export function spanishKeys() {
  const keys = new Map(); // key -> first file
  const problems = [];
  const files = FOLDERS.flatMap((folder) => [...walk(join(root, folder))]);
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (!/\b(tx|msg)\(/.test(source)) continue;
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        ['tx', 'msg'].includes(node.expression.text) &&
        node.arguments.length
      ) {
        const text = literal(node.arguments[0]);
        if (text !== null) {
          if (!keys.has(text)) keys.set(text, file);
        } else if (node.expression.text === 'msg') {
          problems.push(`${file}: msg() necesita un texto literal`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  const messageFiles = MESSAGE_FOLDERS.flatMap((folder) => [...walk(join(root, folder))]);
  for (const file of messageFiles) {
    const source = readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const errorMap = file.endsWith(ERROR_MAP);
    const add = (node) => {
      const text = literal(node);
      if (text && isMessage(text) && !keys.has(text)) keys.set(text, file);
    };
    const visit = (node) => {
      if (ts.isPropertyAssignment(node)) {
        const name = node.name.getText(sf);
        if (errorMap || name === 'reason') add(node.initializer);
      } else if (ts.isNewExpression(node) && node.arguments?.length) {
        add(node.arguments[0]);
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.SuperKeyword &&
        node.arguments.length
      ) {
        add(node.arguments[0]);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return { keys, problems };
}

export const placeholders = (text) =>
  [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

export const sortedObject = (entries) =>
  Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
