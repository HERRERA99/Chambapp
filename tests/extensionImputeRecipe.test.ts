import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countOccurrences,
  describeStep,
  formatHours,
  parseImputeRecipe,
  readMinutes,
  recipeProblem,
  recipeValue,
  sameTyped,
} from '../extension/src/shared/imputeRecipe.ts';
import type { ImputeStep } from '../extension/src/shared/imputeRecipe.ts';
import { parseTaskSite } from '../extension/src/shared/taskSites.ts';

const target = (selector: string, text = '', label = '') => ({ selector, text, label });
const steps: ImputeStep[] = [
  { kind: 'click', target: target('button#log', 'Log work') },
  { kind: 'fill', target: target('input#date', '', 'Fecha'), value: 'date' },
  { kind: 'fill', target: target('textarea#comment', '', 'Comentario'), value: 'description' },
  { kind: 'fill', target: target('input#spent', '', 'Tiempo'), value: 'hours' },
  {
    kind: 'choose',
    target: target('select#answer', '', 'Respuesta'),
    option: '"propuesta_usuario"',
    optionText: 'Propuesta Usuario',
  },
  { kind: 'save', target: target('button#save', 'Guardar') },
];

test('formats the hours the way each app wants them', () => {
  assert.equal(formatHours(150, 'clock'), '02:30');
  assert.equal(formatHours(150, 'decimal'), '2.5');
  assert.equal(formatHours(100, 'decimal'), '1.67');
  assert.equal(formatHours(150, 'decimal-comma'), '2,5');
  assert.equal(formatHours(150, 'minutes'), '150');
  assert.equal(formatHours(150, 'jira'), '2h 30m');
  assert.equal(formatHours(60, 'jira'), '1h');
  assert.equal(formatHours(15, 'jira'), '15m');
});

test('reads hours back in any common format', () => {
  for (const text of ['02:30', '2:30', '2.5', '2,5', '2h 30m', '2h30m', '150m'])
    assert.equal(readMinutes(text), 150, text);
  assert.equal(readMinutes('abc'), null);
  assert.equal(readMinutes(''), null);
  assert.ok(sameTyped('hours', '2.5', '02:30', 150));
  assert.ok(!sameTyped('hours', '2.5', '00:00', 150));
  assert.ok(sameTyped('description', 'Hola  mundo', 'Hola mundo'));
});

test('builds the typed values from the line and the recipe formats', () => {
  const line = { fecha: '2026-12-10', descripcion: 'Revisión', minutos: 75 };
  const formats = { dateFormat: 'mdy' as const, hoursFormat: 'jira' as const };
  assert.equal(recipeValue('date', line, formats), '12/10/2026');
  assert.equal(recipeValue('hours', line, formats), '1h 15m');
  assert.equal(recipeValue('description', line, formats), 'Revisión');
});

test('a recipe must end saving and type the hours and the description', () => {
  assert.equal(recipeProblem(steps), null);
  assert.match(recipeProblem([])!, /no tiene pasos/);
  assert.match(recipeProblem(steps.slice(0, -1))!, /Guardar/);
  assert.match(recipeProblem([...steps.slice(0, 3), steps.at(-1)!])!, /horas/);
  assert.match(recipeProblem([steps[3]!, steps.at(-1)!])!, /descripción/);
  assert.match(recipeProblem([...steps, steps.at(-1)!])!, /Guardar/);
});

test('parses stored recipes defensively', () => {
  const recipe = parseImputeRecipe({
    steps,
    dateFormat: 'ymd',
    hoursFormat: 'decimal',
    updatedAt: 5,
  });
  assert.deepEqual(recipe, { steps, dateFormat: 'ymd', hoursFormat: 'decimal', updatedAt: 5 });
  assert.equal(parseImputeRecipe({ steps: [{ kind: 'run', target: target('x') }] }), null);
  assert.equal(parseImputeRecipe({ steps: steps.slice(1, 3) }), null);
  assert.equal(
    parseImputeRecipe({ steps: [{ ...steps[0], target: { selector: '' } }, ...steps.slice(1)] }),
    null,
  );
  const defaults = parseImputeRecipe({ steps, dateFormat: 'xx', hoursFormat: 'yy' });
  assert.equal(defaults?.dateFormat, 'dmy');
  assert.equal(defaults?.hoursFormat, 'clock');
});

test('a task site keeps a valid recipe and drops a broken one', () => {
  const site = {
    origin: 'https://empresa.atlassian.net',
    name: 'Jira',
    page: { path: ['browse', '*'], hash: [], query: [] },
    fields: { title: { selector: 'h1', label: '' } },
    updatedAt: 1,
  };
  assert.equal(parseTaskSite({ ...site, imputation: { steps } })?.imputation?.steps.length, 6);
  assert.equal(parseTaskSite({ ...site, imputation: { steps: [] } })?.imputation, undefined);
});

test('describes each step for the user', () => {
  assert.deepEqual(steps.map(describeStep), [
    'Pulsar «Log work»',
    'Escribir fecha en «Fecha»',
    'Escribir descripción en «Comentario»',
    'Escribir horas en «Tiempo»',
    'Elegir «Propuesta Usuario» en «Respuesta»',
    'Guardar con «Guardar»',
  ]);
});

test('counts the description in the page text', () => {
  assert.equal(countOccurrences('a Revisión b Revisión  c', 'Revisión'), 2);
  assert.equal(countOccurrences('Revisión\n del   módulo', 'Revisión del módulo'), 1);
  assert.equal(countOccurrences('nada', 'Revisión'), 0);
  assert.equal(countOccurrences('algo', '  '), 0);
});
