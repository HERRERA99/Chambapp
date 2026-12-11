import { tx } from '../../i18n/tx.ts';
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export function parseJson(text: string): Json {
  if (!text.trim()) throw new Error(tx('Pega un JSON para empezar.'));
  if (text.length > 500_000) throw new Error(tx('El límite es de 500.000 caracteres.'));
  const value: Json = JSON.parse(text);
  let nodes = 0;
  function check(item: Json, depth: number) {
    if (++nodes > 5000 || depth > 60)
      throw new Error(tx('El JSON supera 5.000 elementos o 60 niveles.'));
    if (item !== null && typeof item === 'object')
      Object.values(item).forEach((v) => check(v, depth + 1));
  }
  check(value, 0);
  return value;
}
export function entries(value: Json): [string, Json][] {
  return value !== null && typeof value === 'object' ? Object.entries(value) : [];
}
export function summary(value: Json): string {
  return Array.isArray(value)
    ? `Array · ${value.length}`
    : value !== null && typeof value === 'object'
      ? `Objeto · ${Object.keys(value).length}`
      : JSON.stringify(value);
}
export type Difference = {
  path: string;
  kind: 'Añadido' | 'Eliminado' | 'Modificado';
  before?: Json;
  after?: Json;
};
export function compareJson(a: Json, b: Json): Difference[] {
  const result: Difference[] = [];
  function walk(left: Json, right: Json, path: string) {
    if (left === right) return;
    if (
      left !== null &&
      right !== null &&
      typeof left === 'object' &&
      typeof right === 'object' &&
      Array.isArray(left) === Array.isArray(right)
    ) {
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        const p = `${path}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`;
        const l = (left as Record<string, Json>)[key];
        const r = (right as Record<string, Json>)[key];
        if (!Object.hasOwn(left, key)) result.push({ path: p, kind: 'Añadido', after: r });
        else if (!Object.hasOwn(right, key)) result.push({ path: p, kind: 'Eliminado', before: l });
        else walk(l!, r!, p);
      }
    } else result.push({ path: path || '/', kind: 'Modificado', before: left, after: right });
  }
  walk(a, b, '');
  return result;
}

export type JsonKind = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';

export function kindOf(value: Json): JsonKind {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value as JsonKind;
}

/** Size and shape of a document, for the status bar. */
export function stats(value: Json) {
  const result = { nodes: 0, objects: 0, arrays: 0, values: 0, depth: 0 };
  function visit(item: Json, depth: number) {
    result.nodes++;
    result.depth = Math.max(result.depth, depth);
    const kind = kindOf(item);
    if (kind === 'object') result.objects++;
    else if (kind === 'array') result.arrays++;
    else result.values++;
    for (const [, child] of entries(item)) visit(child, depth + 1);
  }
  visit(value, 0);
  return result;
}

/** Same value with object keys in alphabetical order (arrays keep their order). */
export function sortKeys(value: Json): Json {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort((a, b) => a.localeCompare(b))
        .map((key) => [key, sortKeys(value[key]!)]),
    );
  return value;
}

/** JSON Pointer (RFC 6901) of a path of keys. */
export function pointer(keys: readonly string[]): string {
  return keys.length
    ? keys.map((key) => `/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`).join('')
    : '/';
}

/**
 * Paths (as joined keys) of nodes whose key or primitive value contains `query`, plus
 * their ancestors, so a filtered tree can show matches in context. Empty query: null.
 */
export function matchingPaths(value: Json, query: string): Set<string> | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  const found = new Set<string>();
  function visit(item: Json, keys: string[]): boolean {
    const own =
      (keys.length > 0 && keys.at(-1)!.toLowerCase().includes(needle)) ||
      (kindOf(item) !== 'object' &&
        kindOf(item) !== 'array' &&
        String(item).toLowerCase().includes(needle));
    let child = false;
    for (const [key, next] of entries(item)) if (visit(next, [...keys, key])) child = true;
    if (own || child) found.add(pointer(keys));
    return own || child;
  }
  visit(value, []);
  return found;
}

/** Keys of a JSON Pointer: «/a~1b/0» → ['a/b', '0']. The root «/» has none. */
export function pointerKeys(path: string): string[] {
  if (path === '/' || path === '') return [];
  return path
    .slice(1)
    .split('/')
    .map((key) => key.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/** Pointer of the container that holds `path` (the root is its own parent). */
export function parentPointer(path: string): string {
  return pointer(pointerKeys(path).slice(0, -1));
}

/** Value at a JSON Pointer, or undefined if the path does not exist. */
export function valueAt(value: Json, path: string): Json | undefined {
  let current: Json | undefined = value;
  for (const key of pointerKeys(path)) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, key))
      return undefined;
    current = (current as Record<string, Json>)[key];
  }
  return current;
}

export type Indent = '2' | '4' | 'tab';

/** Text of a value with the chosen indentation; `0` writes it on one line. */
export function formatJson(value: Json, indent: Indent | '0', sorted = false): string {
  return JSON.stringify(
    sorted ? sortKeys(value) : value,
    null,
    indent === 'tab' ? '\t' : Number(indent),
  );
}

/**
 * Columns of a table for a list: the keys of its objects in order of appearance (at
 * most `limit`), or none when the list has no objects.
 */
export function tableColumns(items: readonly Json[], limit = 40): string[] {
  const columns = new Set<string>();
  for (const item of items)
    if (item !== null && typeof item === 'object' && !Array.isArray(item))
      for (const key of Object.keys(item)) {
        columns.add(key);
        if (columns.size >= limit) return [...columns];
      }
  return [...columns];
}
