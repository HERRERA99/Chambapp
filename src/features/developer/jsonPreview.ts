import { tx } from '../../i18n/tx';
import { entries, kindOf } from './json.model';
import type { Json, JsonKind } from './json.model';

export const KIND_LABEL: Record<JsonKind, string> = {
  object: 'obj',
  array: 'arr',
  string: 'str',
  number: 'num',
  boolean: 'bool',
  null: 'null',
};

/** «{ 3 claves }», «[ 2 elementos ]» or the value itself, for rows and cells. */
export function preview(value: Json): string {
  const kind = kindOf(value);
  if (kind === 'object') {
    const count = entries(value).length;
    return count === 1 ? tx('{ 1 clave }') : tx('{ {{0}} claves }', { 0: count });
  }
  if (kind === 'array') {
    const count = entries(value).length;
    return count === 1 ? tx('[ 1 elemento ]') : tx('[ {{0}} elementos ]', { 0: count });
  }
  return JSON.stringify(value);
}
