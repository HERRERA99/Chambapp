import test from 'node:test';
import assert from 'node:assert/strict';
import { lineColumn, rangeAt, scanJson } from '../src/features/developer/jsonScan.ts';

test('scanner accepts exactly what JSON.parse accepts', () => {
  const samples = [
    'null',
    ' 0 ',
    '-1.5e+3',
    '"a\\u00e9\\n"',
    '{"a":[1,{"b":true}],"c":null}',
    '[]',
    '{}',
    '{',
    '[1,]',
    '{"a":1,}',
    "{'a':1}",
    '01',
    '1.',
    '"\t"',
    '"\\x"',
    '[1 2]',
    '{"a" 1}',
    'true false',
    'tru',
    '',
    '-',
    '{"a":1}}',
  ];
  for (const sample of samples) {
    let parses = true;
    try {
      JSON.parse(sample);
    } catch {
      parses = false;
    }
    assert.equal(scanJson(sample).ok, parses, sample);
  }
});

test('scanner reports line, column and a readable reason', () => {
  const result = scanJson('{\n  "a": 1,\n  "b": 2,\n}');
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.deepEqual([result.error.line, result.error.column], [4, 1]);
  assert.match(result.error.message, /coma/);
  const quotes = scanJson("{'a': 1}");
  assert.ok(!quotes.ok && /comillas simples/.test(quotes.error.message));
  assert.deepEqual(lineColumn('ab\ncd', 4), { line: 2, column: 2 });
});

test('scanner keeps the position of every value by JSON Pointer', () => {
  const text = '{"a":[10,{"b/c":"x"}],"d":null}';
  const result = scanJson(text);
  assert.ok(result.ok);
  if (!result.ok) return;
  const byPath = new Map(result.ranges.map((range) => [range.path, range]));
  assert.equal(text.slice(byPath.get('/a/0')!.from, byPath.get('/a/0')!.to), '10');
  assert.equal(
    text.slice(byPath.get('/a/1/b~1c')!.keyFrom, byPath.get('/a/1/b~1c')!.to),
    '"b/c":"x"',
  );
  assert.equal(byPath.get('/')!.to, text.length);
  assert.equal(rangeAt(result.ranges, text.indexOf('"x"') + 1)?.path, '/a/1/b~1c');
  assert.equal(rangeAt(result.ranges, text.indexOf('"d"'))?.path, '/d');
  assert.equal(rangeAt(result.ranges, 0)?.path, '/');
});

test('JSON pointers resolve values, parents and table columns', async () => {
  const { valueAt, parentPointer, pointerKeys, tableColumns, formatJson } =
    await import('../src/features/developer/json.model.ts');
  const doc = { 'a/b': [{ x: 1 }, { y: 2, x: 3 }], c: null };
  assert.deepEqual(pointerKeys('/a~1b/0'), ['a/b', '0']);
  assert.equal(valueAt(doc, '/a~1b/1/y'), 2);
  assert.equal(valueAt(doc, '/c'), null);
  assert.equal(valueAt(doc, '/missing'), undefined);
  assert.equal(parentPointer('/a~1b/1'), '/a~1b');
  assert.equal(parentPointer('/c'), '/');
  assert.deepEqual(tableColumns(doc['a/b']), ['x', 'y']);
  assert.deepEqual(tableColumns([1, 2]), []);
  assert.equal(formatJson({ b: 1, a: [1] }, '0', true), '{"a":[1],"b":1}');
  assert.equal(formatJson([1], 'tab'), '[\n\t1\n]');
});
