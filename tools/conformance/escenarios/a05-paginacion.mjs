import assert from 'node:assert/strict';
import { copia, filas, uuid } from '../lib/copia.mjs';
import { ID } from '../lib/base.mjs';

// Lecturas por encima de una página: 1200 partes y 1100 tareas. Páginas de la app (500), páginas
// del MCP (1000) y el tope de PostgREST (PGRST_DB_MAX_ROWS=1000) sin `limit`. La semilla es
// declarativa. La captura guarda un resumen (nº de filas, primera, última y todos los ids).
const N_PARTES = 1200;
const N_TAREAS = 1100;
const T0 = Date.parse('2026-06-01T00:00:00Z');
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', '+00:00');

export default {
  pesado: true,
  nombre: 'a05-paginacion',
  categoria: 'a',
  descripcion:
    '1200 partes y 1100 tareas: páginas de 500 y de 1000, tope de 1000 filas, sin huecos ni duplicados.',
  semilla: () =>
    copia({
      jornadas: [filas.jornada(ID.j1, '2026-06-01')],
      proyectos: [filas.proyecto(ID.p1, 'Alfa')],
      tareas: Array.from({ length: N_TAREAS }, (_, i) =>
        filas.tarea(uuid(0x10000 + i), ID.p1, `Tarea ${String(i).padStart(4, '0')}`, {
          creado_en: iso(T0 + i * 1000),
          actualizado_en: iso(T0 + i * 1000),
        }),
      ),
      partes_horas: Array.from({ length: N_PARTES }, (_, i) =>
        filas.parte(
          uuid(0x20000 + i),
          ID.j1,
          uuid(0x10000),
          iso(T0 + i * 60_000),
          iso(T0 + (i + 1) * 60_000 - 1000),
        ),
      ),
    }),
  peticiones: (ctx) => {
    const r = { captura: 'resumen' };
    const app = (id, tabla, orden, offset) => ({
      id,
      ...ctx.get(tabla, `select=*&${orden}&offset=${offset}&limit=500`, r),
    });
    const mcp = (id, tabla, q, extra) => ({
      id,
      ...ctx.get(tabla, q, { crudo: true, origen: 'ninguno', relleno: false, ...r, ...extra }),
    });
    const P = 'order=inicio_en.desc,id';
    const T = 'eliminado_en=is.null&order=creado_en.desc,id';
    return [
      app('app-partes-p1', 'partes_detalle', P, 0),
      app('app-partes-p2', 'partes_detalle', P, 500),
      app('app-partes-p3-parcial', 'partes_detalle', P, 1000),
      app('app-partes-p4-vacia', 'partes_detalle', P, 1500),
      app('app-tareas-p1', 'tareas', T, 0),
      app('app-tareas-p2', 'tareas', T, 500),
      app('app-tareas-p3-parcial', 'tareas', T, 1000),
      mcp('mcp-partes-p1-1000', 'partes_detalle', `select=*&${P}&limit=1000&offset=0`),
      mcp('mcp-partes-p2-200', 'partes_detalle', `select=*&${P}&limit=1000&offset=1000`),
      mcp('mcp-partes-sin-limit-tope-1000', 'partes_detalle', `select=*&${P}`),
      mcp('mcp-partes-limit-5000-tope-1000', 'partes_detalle', `select=*&${P}&limit=5000`),
      mcp('mcp-tareas-p1-1000', 'tareas', `select=*&${T}&limit=1000&offset=0`),
      mcp('mcp-tareas-p2-100', 'tareas', `select=*&${T}&limit=1000&offset=1000`),
      mcp('extension-sin-paginar-tareas-tope', 'tareas', 'select=*&eliminado_en=is.null&order=id', {
        sinOrden: true,
      }),
      mcp('limit-0', 'tareas', 'select=id&limit=0'),
    ];
  },
  comprobar: (_ctx, res) => {
    const por = Object.fromEntries(res.map((x) => [x.id, x]));
    const ids = (...nombres) => nombres.flatMap((n) => por[n].cuerpo.map((f) => f.id));
    const sinHuecos = (lista, total) => {
      assert.equal(lista.length, total, 'número de filas');
      assert.equal(new Set(lista).size, total, 'ids repetidos entre páginas');
    };
    sinHuecos(ids('app-partes-p1', 'app-partes-p2', 'app-partes-p3-parcial'), N_PARTES);
    sinHuecos(ids('app-tareas-p1', 'app-tareas-p2', 'app-tareas-p3-parcial'), N_TAREAS);
    sinHuecos(ids('mcp-partes-p1-1000', 'mcp-partes-p2-200'), N_PARTES);
    sinHuecos(ids('mcp-tareas-p1-1000', 'mcp-tareas-p2-100'), N_TAREAS);
    assert.equal(por['mcp-partes-sin-limit-tope-1000'].cuerpo.length, 1000);
    assert.equal(por['mcp-partes-limit-5000-tope-1000'].cuerpo.length, 1000);
    assert.equal(por['extension-sin-paginar-tareas-tope'].cuerpo.length, 1000);
    // Mismo orden con páginas de 500 que con páginas de 1000.
    assert.deepEqual(
      ids('app-partes-p1', 'app-partes-p2', 'app-partes-p3-parcial'),
      ids('mcp-partes-p1-1000', 'mcp-partes-p2-200'),
    );
  },
};
