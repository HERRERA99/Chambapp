import assert from 'node:assert/strict';
import { base } from '../lib/base.mjs';

// Carreras de generación (casos de tools/db-tests/local-edition.mjs): dos restauraciones
// simultáneas y una escritura en vuelo durante una restauración. Quién gana no está fijado, así
// que la captura guarda solo lo que SÍ es contrato: exactamente una restauración gana y la otra
// recibe 409; y tras la carrera no queda nada de la generación vieja.
const sinGen = (r) => r.cuerpo;

export default {
  pesado: true,
  nombre: 'e05-copias-carreras',
  categoria: 'e',
  descripcion: 'Dos importaciones simultáneas y una escritura durante una importación.',
  requiere: ['comandos', 'importar'],
  semilla: () => base(),
  preparar: async (ctx) => {
    ctx.datos.base = await ctx.exportar();
  },
  peticiones: (ctx) => [
    {
      paso: async (c) => {
        const g0 = c.generacion;
        const imp = () =>
          c.ejecutar(
            c.rpc(
              'chambapp_copia_importar',
              { p_datos: { generacion_esperada: g0, datos: c.datos.base } },
              { generacion: false, eco: true },
            ),
          );
        const resultados = await Promise.all([imp(), imp()]);
        const estados = resultados.map((r) => r.estado).sort();
        await c.estado();
        c.datos.carrera1 = {
          estados,
          cambioGeneracion: c.generacion !== g0,
          perdedor: resultados.find((r) => r.estado !== 200)?.cuerpo,
        };
        return {
          registrar: {
            id: 'dos-importaciones-simultaneas',
            valor: {
              estados,
              la_generacion_cambia: c.generacion !== g0,
              perdedor: c.datos.carrera1.perdedor,
            },
          },
        };
      },
    },
    {
      paso: async (c) => {
        const g0 = c.generacion;
        const escribir = c.ejecutar(
          c.rpc(
            'chambapp_operar',
            { p_accion: 'crear_proyecto', p_datos: { nombre: 'Carrera' } },
            { generacion: g0 },
          ),
        );
        const importar = c.ejecutar(
          c.rpc(
            'chambapp_copia_importar',
            { p_datos: { generacion_esperada: g0, datos: c.datos.base } },
            { generacion: false, eco: true },
          ),
        );
        const [w, i] = await Promise.all([escribir, importar]);
        await c.estado();
        const proyectos = await c.leer('proyectos', 'select=nombre');
        c.datos.carrera2 = { w: w.estado, i: i.estado };
        return {
          registrar: {
            id: 'escritura-durante-importacion',
            valor: {
              importacion_ok: i.estado === 200,
              escritura_acaba_en_200_o_409: [200, 409].includes(w.estado),
              proyecto_carrera_sobrevive: proyectos.some((p) => p.nombre === 'Carrera'),
              la_generacion_cambia: c.generacion !== g0,
            },
          },
        };
      },
    },
    { id: 'estado-final', ...ctx.rpc('chambapp_copia_estado', {}, { generacion: false }) },
  ],
  comprobar: (c) => {
    assert.deepEqual(c.datos.carrera1.estados, [200, 409]);
    assert.equal(c.datos.carrera1.perdedor.message, 'GENERACION_CAMBIADA');
    assert.equal(c.datos.carrera2.i, 200);
  },
};
void sinGen;
