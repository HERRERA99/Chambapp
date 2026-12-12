import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EMPTY_TASKS,
  MAX_RESULTS,
  paletteScore,
  searchPalette,
} from '../src/features/command-palette/paletteSearch.ts';
import type { PaletteItem } from '../src/features/command-palette/paletteSearch.ts';

const item = (id: string, group: PaletteItem['group'], extra: Partial<PaletteItem> = {}) =>
  ({ id, group, title: id, icon: 'search', run: () => {}, ...extra }) satisfies PaletteItem;

const ids = (items: PaletteItem[]) => items.map((entry) => entry.id);

test('search ignores accents and case, and needs every word', () => {
  const entry = item('a', 'acciones', { title: 'Detener cronómetro', detail: 'Revisión API' });
  assert.ok(paletteScore(entry, 'CRONOMETRO') > 0);
  assert.ok(paletteScore(entry, 'deten revision') > 0);
  assert.equal(paletteScore(entry, 'detener pausa'), 0);
});

test('keywords find an item without being shown', () => {
  const entry = item('x', 'acciones', { title: 'Stop timer', keywords: 'detener cronómetro' });
  assert.ok(paletteScore(entry, 'detener') > 0);
});

test('a match at the start of the title ranks above one inside it or in the detail', () => {
  const items = [
    item('detalle', 'tareas', { title: 'Informe', detail: 'Proyecto Tareas' }),
    item('dentro', 'tareas', { title: 'Revisar tareas' }),
    item('inicio', 'navegacion', { title: 'Tareas' }),
  ];
  assert.deepEqual(ids(searchPalette(items, 'tareas')), ['inicio', 'dentro', 'detalle']);
});

test('ties keep the group order and then the original order', () => {
  const items = [
    item('ajuste', 'ajustes', { title: 'Datos' }),
    item('tarea2', 'tareas', { title: 'Datos B' }),
    item('tarea1', 'tareas', { title: 'Datos A' }),
    item('accion', 'acciones', { title: 'Datos' }),
  ];
  assert.deepEqual(ids(searchPalette(items, 'datos')), ['accion', 'tarea2', 'tarea1', 'ajuste']);
});

test('the empty query lists the groups in order without search-only items', () => {
  const items = [
    item('ajustes', 'ajustes'),
    ...Array.from({ length: 8 }, (_, index) => item(`t${index}`, 'tareas')),
    item('iniciar', 'tareas', { searchOnly: true }),
    item('ir', 'navegacion'),
    item('salir', 'acciones', { searchOnly: true }),
    item('fichar', 'acciones'),
  ];
  const listed = ids(searchPalette(items, '  '));
  assert.deepEqual(listed, [
    'fichar',
    'ir',
    ...Array.from({ length: EMPTY_TASKS }, (_, index) => `t${index}`),
    'ajustes',
  ]);
  assert.deepEqual(ids(searchPalette(items, 'salir')), ['salir']);
});

test('results are capped', () => {
  const items = Array.from({ length: MAX_RESULTS + 10 }, (_, index) =>
    item(`tarea ${index}`, 'tareas'),
  );
  assert.equal(searchPalette(items, 'tarea').length, MAX_RESULTS);
});

test('personal alias badge finds tasks and ranks prefix matches like the title', () => {
  const items = [
    item('other', 'tareas', { title: 'Otra cosa', detail: 'revisión de login' }),
    item('aliased', 'tareas', {
      title: '[T443212] Revisión OAuth2',
      badge: 'lo del login',
    }),
  ];
  assert.deepEqual(ids(searchPalette(items, 'lo del login')), ['aliased']);
  assert.deepEqual(ids(searchPalette(items, 'login')), ['aliased', 'other']);
  assert.deepEqual(ids(searchPalette(items, 'oauth2')), ['aliased']);
});
