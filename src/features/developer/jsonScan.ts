import { msg } from '../../i18n/tx.ts';

/**
 * Strict JSON scanner that keeps where each value is in the text. It powers what an
 * editor needs and `JSON.parse` does not give: the line and column of an error (with
 * a message a person understands), the value under the cursor and jumping from the
 * tree to the text. Accepts exactly what `JSON.parse` accepts.
 */

/** Where a value is: `from`–`to` is the value itself; `keyFrom` its key in an object. */
export type JsonRange = { path: string; from: number; to: number; keyFrom: number; depth: number };

export type JsonScanError = {
  /** Spanish source text, to translate with `tx` (it has no placeholders). */
  message: string;
  offset: number;
  line: number;
  column: number;
};

export type JsonScan = { ok: true; ranges: JsonRange[] } | { ok: false; error: JsonScanError };

const MAX_DEPTH = 512;

class ScanFailure extends Error {
  readonly reason: string;
  readonly offset: number;
  constructor(reason: string, offset: number) {
    super(reason);
    this.reason = reason;
    this.offset = offset;
  }
}

function escapeKey(key: string) {
  return key.replace(/~/g, '~0').replace(/\//g, '~1');
}

/** 1-based line and column of an offset. */
export function lineColumn(text: string, offset: number) {
  let line = 1;
  let start = 0;
  for (let index = 0; index < offset && index < text.length; index++)
    if (text.charCodeAt(index) === 10) {
      line++;
      start = index + 1;
    }
  return { line, column: offset - start + 1 };
}

export function scanJson(text: string): JsonScan {
  const ranges: JsonRange[] = [];
  let at = 0;

  const fail = (reason: string, offset = at): never => {
    throw new ScanFailure(reason, offset);
  };
  const space = () => {
    for (;;) {
      const code = text.charCodeAt(at);
      if (code === 32 || code === 9 || code === 10 || code === 13) at++;
      else return;
    }
  };
  const end = () => at >= text.length;

  function string() {
    // at is on the opening quote.
    at++;
    for (;;) {
      if (end()) fail(msg('Falta cerrar el texto con comillas «"».'));
      const code = text.charCodeAt(at);
      if (code === 34) {
        at++;
        return;
      }
      if (code < 32)
        fail(msg('Un texto no puede tener saltos de línea ni tabuladores sin escapar.'));
      if (code === 92) {
        const next = text[at + 1];
        if (next === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(at + 2, at + 6)))
            fail(msg('«\\u» necesita cuatro dígitos hexadecimales.'), at);
          at += 6;
        } else if (next !== undefined && '"\\/bfnrt'.includes(next)) at += 2;
        else fail(msg('Escape no válido dentro de un texto.'), at);
      } else at++;
    }
  }

  function number() {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(at, at + 400));
    if (!match) fail(msg('Número no válido.'));
    at += match![0].length;
    const next = text[at];
    if (next !== undefined && /[\w.+-]/.test(next)) fail(msg('Número no válido.'), at);
  }

  function value(path: string, keyFrom: number, depth: number) {
    space();
    if (end()) fail(msg('El JSON termina antes de tiempo: falta un valor.'));
    if (depth > MAX_DEPTH) fail(msg('El JSON tiene demasiados niveles.'));
    const from = at;
    const char = text[at];
    if (char === '{') {
      at++;
      space();
      if (text[at] === '}') at++;
      else
        for (;;) {
          space();
          if (text[at] !== '"')
            fail(
              text[at] === '}'
                ? msg('Sobra la coma antes de «}».')
                : end()
                  ? msg('El JSON termina antes de tiempo: falta cerrar un objeto con «}».')
                  : text[at] === "'"
                    ? msg('Usa comillas dobles «"»: JSON no admite comillas simples.')
                    : msg('Se esperaba una clave entre comillas dobles.'),
            );
          const keyStart = at;
          string();
          const key = JSON.parse(text.slice(keyStart, at)) as string;
          space();
          if (text[at] !== ':') fail(msg('Se esperaba «:» después de la clave.'));
          at++;
          value(`${path === '/' ? '' : path}/${escapeKey(key)}`, keyStart, depth + 1);
          space();
          if (text[at] === ',') {
            at++;
            continue;
          }
          if (text[at] === '}') {
            at++;
            break;
          }
          fail(
            end()
              ? msg('El JSON termina antes de tiempo: falta cerrar un objeto con «}».')
              : msg('Se esperaba «,» o «}».'),
          );
        }
    } else if (char === '[') {
      at++;
      space();
      if (text[at] === ']') at++;
      else
        for (let index = 0; ; index++) {
          space();
          if (text[at] === ']') fail(msg('Sobra la coma antes de «]».'));
          value(`${path === '/' ? '' : path}/${index}`, -1, depth + 1);
          space();
          if (text[at] === ',') {
            at++;
            continue;
          }
          if (text[at] === ']') {
            at++;
            break;
          }
          fail(
            end()
              ? msg('El JSON termina antes de tiempo: falta cerrar una lista con «]».')
              : msg('Se esperaba «,» o «]».'),
          );
        }
    } else if (char === '"') string();
    else if (char === '-' || (char! >= '0' && char! <= '9')) number();
    else if (text.startsWith('true', at)) at += 4;
    else if (text.startsWith('false', at)) at += 5;
    else if (text.startsWith('null', at)) at += 4;
    else if (char === "'") fail(msg('Usa comillas dobles «"»: JSON no admite comillas simples.'));
    else fail(msg('Se esperaba un valor: texto, número, objeto, lista, true, false o null.'));
    ranges.push({ path, from, to: at, keyFrom: keyFrom < 0 ? from : keyFrom, depth });
  }

  try {
    if (!text.trim()) fail(msg('Pega un JSON para empezar.'), 0);
    value('/', -1, 0);
    space();
    if (!end()) fail(msg('Sobra contenido después del JSON.'));
    return { ok: true, ranges };
  } catch (cause) {
    if (!(cause instanceof ScanFailure)) throw cause;
    const offset = Math.min(cause.offset, text.length);
    return { ok: false, error: { message: cause.reason, offset, ...lineColumn(text, offset) } };
  }
}

/** The deepest value whose text (key included) contains the offset. */
export function rangeAt(ranges: readonly JsonRange[], offset: number): JsonRange | null {
  let best: JsonRange | null = null;
  for (const range of ranges)
    if (range.keyFrom <= offset && offset <= range.to && (!best || range.depth > best.depth))
      best = range;
  return best;
}
