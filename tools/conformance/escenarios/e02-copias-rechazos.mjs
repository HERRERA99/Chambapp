import assert from 'node:assert/strict';
import { base, ID } from '../lib/base.mjs';
import { cifrado, filas, uuid } from '../lib/copia.mjs';

// Cada motivo de COPIA_INVALIDA (más GENERACION_CAMBIADA). Tras CADA rechazo se lee el estado: la
// generación debe seguir siendo la misma (mismo marcador <uuid:N>); al final, una exportación
// completa debe ser idéntica a la de partida (los datos no han cambiado).
const GEN = '0b000000-0000-4000-8000-0000000000e2';
const AJENO = '00000000-0000-4000-8000-0000000000aa';
const clon = (x) => structuredClone(x);
const T = (d, nombre) => d.tablas[`public.${nombre}`];

const CASOS = [
  ['peticion-no-objeto', null, { peticion: 'x' }],
  ['peticion-sin-datos', null, { peticion: { generacion_esperada: 'GEN' } }],
  [
    'generacion-cambiada-409',
    null,
    { peticion: { generacion_esperada: '00000000-0000-4000-8000-0000000000ff', datos: 'DATOS' } },
  ],
  ['generacion-ausente-409', null, { peticion: { datos: 'DATOS' } }],
  ['formato-distinto', (d) => (d.formato = 'otro')],
  ['version-2', (d) => (d.version = 2)],
  ['usuario-ajeno', (d) => (d.usuario_id = AJENO)],
  ['tablas-no-objeto', (d) => (d.tablas = [])],
  ['tabla-desconocida', (d) => (d.tablas['public.otra'] = [])],
  ['tabla-desconocida-privada', (d) => (d.tablas['chambapp_private.operaciones_fichajes'] = [])],
  ['falta-tabla', (d) => delete d.tablas['public.notas']],
  ['tabla-no-array', (d) => (d.tablas['public.notas'] = {})],
  ['fila-no-objeto', (d) => T(d, 'proyectos').push(5)],
  ['perfil-ajeno', (d) => (T(d, 'perfiles')[0].id = AJENO)],
  ['fila-ajena', (d) => (T(d, 'proyectos')[0].usuario_id = AJENO)],
  ['insercion-tipo-invalido-version', (d) => (T(d, 'proyectos')[0].version = 'abc')],
  ['insercion-fecha-invalida', (d) => (T(d, 'proyectos')[0].creado_en = 'ayer')],
  [
    'insercion-numero-fuera-de-rango',
    (d) => (T(d, 'proyectos')[0].presupuesto_minutos = 99999999999),
  ],
  ['insercion-uuid-invalido', (d) => (T(d, 'proyectos')[0].id = 'no-uuid')],
  ['insercion-check', (d) => (T(d, 'proyectos')[0].nombre = '')],
  ['insercion-unique-id-repetido', (d) => T(d, 'proyectos').push(clon(T(d, 'proyectos')[0]))],
  [
    'insercion-exclude-solape-de-partes',
    (d) => {
      const p = clon(T(d, 'partes_horas')[0]);
      p.id = uuid(0xe201);
      T(d, 'partes_horas').push(p);
    },
  ],
  ['insercion-notnull', (d) => (T(d, 'proyectos')[0].nombre = null)],
  [
    'insercion-dos-partes-abiertos',
    (d) => {
      for (const n of [1, 2])
        T(d, 'partes_horas').push(
          filas.parte(uuid(0xe210 + n), ID.j1, ID.t4, `2026-06-0${n + 2}T08:00:00+00:00`, null),
        );
    },
  ],
  ['referencia-rota', (d) => (T(d, 'tareas')[0].proyecto_id = uuid(0xe202))],
  ['referencia-rota-jornada', (d) => (T(d, 'partes_horas')[0].jornada_id = uuid(0xe203))],
  ['sin-perfil-con-hijos', (d) => (d.tablas['public.perfiles'] = [])],
  [
    'sin-perfil',
    (d) => {
      for (const k of Object.keys(d.tablas)) d.tablas[k] = [];
    },
  ],
  ['dos-perfiles', (d) => T(d, 'perfiles').push(clon(T(d, 'perfiles')[0]))],
  ['zona-horaria-del-perfil', (d) => (T(d, 'perfiles')[0].zona_horaria = 'Marte/Base')],
  ['zona-horaria-de-jornada', (d) => (T(d, 'jornadas')[0].zona_horaria = 'Marte/Base')],
  ['reparto-semanal', (d) => (T(d, 'dias_configuracion_semanal')[0].minutos_objetivo = 1)],
  [
    'hijos-activos-de-padre-borrado',
    (d) =>
      (T(d, 'proyectos').find((p) => p.id === ID.p2).eliminado_en = '2026-06-05T10:00:00+00:00'),
  ],
  [
    'parte-en-curso-en-tarea-archivada',
    (d) => {
      T(d, 'tareas').find((t) => t.id === ID.t4).archivado_en = '2026-06-05T10:00:00+00:00';
      T(d, 'partes_horas').push(
        filas.parte(uuid(0xe204), ID.j1, ID.t4, '2026-06-03T08:00:00+00:00', null),
      );
    },
  ],
  [
    'intervalo-futuro',
    (d) =>
      T(d, 'partes_horas').push(
        filas.parte(
          uuid(0xe20b),
          ID.j1,
          ID.t4,
          '2099-01-01T08:00:00+00:00',
          '2099-01-01T09:00:00+00:00',
        ),
      ),
  ],
  [
    'fichaje-futuro',
    (d) =>
      T(d, 'fichajes').push(
        filas.fichaje(
          uuid(0xe20c),
          ID.j1,
          '2099-01-01T08:00:00+00:00',
          '2099-01-01T09:00:00+00:00',
        ),
      ),
  ],
  [
    'generacion-de-boveda-en-nota',
    (d) => {
      T(d, 'bovedas').push(filas.boveda(GEN));
      T(d, 'notas').push(
        filas.nota(uuid(0xe205), '', '', {
          cifrado: cifrado('Q'),
          boveda_generacion: uuid(0xe206),
        }),
      );
    },
  ],
  [
    'generacion-de-boveda-en-credencial',
    (d) => {
      T(d, 'bovedas').push(filas.boveda(GEN));
      T(d, 'credenciales').push(filas.credencial(uuid(0xe207), ID.p1, uuid(0xe206)));
    },
  ],
  [
    'credencial-sin-boveda',
    (d) => T(d, 'credenciales').push(filas.credencial(uuid(0xe208), ID.p1, GEN)),
  ],
  // No son rechazos: el import no ejecuta los triggers de escritura, y acepta estos estados.
  [
    'acepta-nota-en-claro-con-boveda',
    (d) => {
      T(d, 'bovedas').push(filas.boveda(GEN));
      T(d, 'notas').push(filas.nota(uuid(0xe209), 'En claro', 'x'));
    },
    { acepta: true },
  ],
  [
    'acepta-vinculo-a-registro-desconocido',
    (d) => T(d, 'nota_proyectos').push(filas.notaProyecto(ID.n2, uuid(0xe20a))),
    { acepta: true },
  ],
  [
    'acepta-columna-extra-en-fila',
    (d) => (T(d, 'proyectos')[0].columna_extra = 1),
    { acepta: true },
  ],
  [
    'acepta-tabla-vacia-de-todo',
    (d) => {
      for (const k of Object.keys(d.tablas)) if (k !== 'public.perfiles') d.tablas[k] = [];
    },
    { acepta: true },
  ],
];

export default {
  pesado: true,
  nombre: 'e02-copias-rechazos',
  categoria: 'e',
  descripcion:
    'Todos los motivos de COPIA_INVALIDA y GENERACION_CAMBIADA; tras cada rechazo, datos y generación intactos.',
  requiere: ['importar'],
  semilla: () => base(),
  preparar: async (ctx) => {
    ctx.datos.base = await ctx.exportar();
  },
  peticiones: (ctx) => {
    const lista = [
      {
        id: 'exportar-de-partida',
        ...ctx.rpc('chambapp_copia_exportar', {}, { generacion: false, canon: 'exportacion' }),
      },
    ];
    for (const [id, mutar, opciones = {}] of CASOS) {
      lista.push((c) => {
        let p;
        if (opciones.peticion !== undefined) {
          p = opciones.peticion;
          if (p && p.generacion_esperada === 'GEN') p = { ...p, generacion_esperada: c.generacion };
          if (p && p.datos === 'DATOS') p = { ...p, datos: clon(c.datos.base) };
        } else {
          const datos = clon(c.datos.base);
          mutar(datos);
          p = { generacion_esperada: c.generacion, datos };
        }
        return {
          id,
          ...c.rpc(
            'chambapp_copia_importar',
            { p_datos: p },
            { generacion: false, eco: true, cuerpoResumido: true },
          ),
        };
      });
      lista.push(
        opciones.acepta
          ? async (c) => {
              // Aceptada: la generación cambió; se adopta y se restaura la partida para el siguiente caso.
              await c.estado();
              await c.importar(c.datos.base);
              return { paso: () => {} };
            }
          : {
              id: `estado-tras-${id}`,
              ...ctx.rpc('chambapp_copia_estado', {}, { generacion: false }),
            },
      );
    }
    lista.push({
      id: 'exportar-al-final',
      ...ctx.rpc('chambapp_copia_exportar', {}, { generacion: false, canon: 'exportacion' }),
    });
    return lista;
  },
  comprobar: (_c, res) => {
    const por = Object.fromEntries(res.map((x) => [x.id, x]));
    const gen = por['exportar-de-partida'].cuerpo.generacion;
    for (const [id, , opciones = {}] of CASOS) {
      const r = por[id];
      if (opciones.acepta) assert.equal(r.estado, 200, `${id}: debía aceptarse`);
      else {
        assert.ok(r.estado === 400 || r.estado === 409, `${id}: estado ${r.estado}`);
        assert.equal(
          por[`estado-tras-${id}`].cuerpo.generacion,
          gen,
          `${id}: la generación cambió`,
        );
      }
    }
    assert.deepEqual(
      por['exportar-al-final'].cuerpo.tablas,
      por['exportar-de-partida'].cuerpo.tablas,
    );
  },
};
