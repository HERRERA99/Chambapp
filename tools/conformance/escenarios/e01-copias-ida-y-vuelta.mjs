import assert from 'node:assert/strict';
import { base } from '../lib/base.mjs';
import { cifrado, sobre, uuid } from '../lib/copia.mjs';
import { pasos } from '../lib/pasos.mjs';

// Exportar -> importar -> exportar. Una nota en claro, luego bóveda, luego nota cifrada, y todo
// vuelve igual de ida y vuelta (versiones y fechas incluidas). La comprobación se hace sobre los
// valores crudos: las marcas de tiempo de las filas antes y después de restaurar son idénticas.
const GEN = '0b000000-0000-4000-8000-0000000000e1';
const N = (n) => uuid(0xe000 + n);
const buscar = (res, id) => res.find((r) => r.id === id);
const sinGeneracion = ({ generacion, ...resto }) => resto; // eslint-disable-line no-unused-vars

export default {
  nombre: 'e01-copias-ida-y-vuelta',
  categoria: 'e',
  descripcion:
    'Exportar, importar la misma exportación y volver a exportar; nota en claro + bóveda + nota cifrada.',
  requiere: ['comandos', 'importar'],
  semilla: () => base(),
  peticiones: (ctx) => [
    ...pasos(ctx, [
      [
        'nota-en-claro',
        'guardar_nota',
        { id: N(1), titulo: 'En claro', contenido_md: 'visible', proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'crear-boveda',
        'crear_boveda',
        {
          generacion: GEN,
          sal: 'AAAAAAAAAAAAAAAAAAAAAA',
          iteraciones: 600000,
          clave_envuelta: sobre(),
        },
      ],
      [
        'nota-cifrada',
        'guardar_nota',
        {
          id: N(2),
          cifrado: cifrado('K'),
          boveda_generacion: GEN,
          proyecto_ids: [],
          tarea_ids: [],
        },
      ],
      [
        'credencial',
        'guardar_credencial',
        { id: N(3), proyecto_id: uuid(0x31), boveda_generacion: GEN, cifrado: cifrado('L') },
      ],
      [
        'editar-nota-en-claro-no-permitido-con-boveda',
        'guardar_nota',
        {
          id: N(1),
          version: 1,
          titulo: 'En claro',
          contenido_md: 'otra',
          proyecto_ids: [],
          tarea_ids: [],
        },
      ],
    ]),
    { id: 'estado-antes', ...ctx.rpc('chambapp_copia_estado', {}, { generacion: false }) },
    {
      id: 'exportar-antes',
      ...ctx.rpc('chambapp_copia_exportar', {}, { generacion: false, canon: 'exportacion' }),
    },
    (c, res) => ({
      id: 'importar-la-exportacion',
      ...c.rpc(
        'chambapp_copia_importar',
        {
          p_datos: {
            generacion_esperada: c.generacion,
            datos: buscar(res, 'exportar-antes').cuerpo,
          },
        },
        { generacion: false, eco: true, cuerpoResumido: true },
      ),
    }),
    { paso: (c) => c.estado() },
    { id: 'estado-despues', ...ctx.rpc('chambapp_copia_estado', {}, { generacion: false }) },
    {
      id: 'exportar-despues',
      ...ctx.rpc('chambapp_copia_exportar', {}, { generacion: false, canon: 'exportacion' }),
    },
    { id: 'notas-despues', ...ctx.get('notas_detalle', 'select=*&order=creado_en,id') },
    { id: 'boveda-despues', ...ctx.get('bovedas', 'select=*') },
    { id: 'credenciales-despues', ...ctx.get('credenciales_detalle', 'select=*') },
    // Reutilizar la generación anterior ya no vale.
    (c, res) => ({
      id: 'importar-con-la-generacion-anterior-409',
      ...c.rpc(
        'chambapp_copia_importar',
        {
          p_datos: {
            generacion_esperada: buscar(res, 'estado-antes').cuerpo.generacion,
            datos: buscar(res, 'exportar-antes').cuerpo,
          },
        },
        { generacion: false, eco: true, cuerpoResumido: true },
      ),
    }),
    {
      id: 'escritura-con-la-generacion-anterior-409',
      ...ctx.rpc(
        'chambapp_operar',
        { p_accion: 'crear_proyecto', p_datos: { nombre: 'X' } },
        { generacion: '00000000-0000-4000-8000-0000000000ff' },
      ),
    },
  ],
  comprobar: (_c, res) => {
    const antes = buscar(res, 'exportar-antes').cuerpo;
    const despues = buscar(res, 'exportar-despues').cuerpo;
    assert.equal(buscar(res, 'importar-la-exportacion').estado, 200);
    // Valores crudos: mismas filas, mismas versiones y las MISMAS marcas de tiempo.
    assert.deepEqual(despues.tablas, antes.tablas, 'las tablas exportadas cambian tras restaurar');
    assert.deepEqual(sinGeneracion(despues), sinGeneracion(antes));
    assert.notEqual(
      despues.generacion,
      antes.generacion,
      'la generación debe cambiar al restaurar',
    );
    assert.equal(despues.instalacion, antes.instalacion);
    const nota = (t, id) => t['public.notas'].find((n) => n.id === id);
    assert.equal(nota(despues.tablas, N(1)).cifrado, null, 'la nota en claro sigue en claro');
    assert.equal(nota(despues.tablas, N(2)).cifrado, cifrado('K'));
    assert.equal(nota(despues.tablas, N(1)).creado_en, nota(antes.tablas, N(1)).creado_en);
    assert.equal(
      nota(despues.tablas, N(1)).actualizado_en,
      nota(antes.tablas, N(1)).actualizado_en,
    );
    assert.equal(buscar(res, 'importar-con-la-generacion-anterior-409').estado, 409);
  },
};
