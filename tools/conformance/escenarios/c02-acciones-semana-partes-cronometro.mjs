import { randomUUID } from 'node:crypto';
import { base, ID } from '../lib/base.mjs';
import { pasos } from '../lib/pasos.mjs';

const OP1 = '0c000000-0000-4000-8000-000000000001';
const OP2 = '0c000000-0000-4000-8000-000000000002';

export default {
  nombre: 'c02-acciones-semana-partes-cronometro',
  categoria: 'c',
  descripcion: 'crear_configuracion_semanal, generar_semana, editar_jornada, partes y cronómetro.',
  requiere: ['comandos'],
  semilla: () => base(),
  peticiones: (ctx) =>
    pasos(ctx, [
      [
        'crear-configuracion',
        'crear_configuracion_semanal',
        { minutos_semanales: 1200, dias: [1, 2, 3, 4], vigente_desde: '2026-07-06' },
      ],
      [
        'crear-configuracion-con-reparto',
        'crear_configuracion_semanal',
        {
          minutos_semanales: 1000,
          dias: [1, 3, 5],
          vigente_desde: '2026-07-13',
          reparto: { 1: 400, 3: 300, 5: 300 },
        },
      ],
      ['generar-semana', 'generar_semana', { lunes: '2026-07-06' }],
      [
        'editar-jornada',
        'editar_jornada',
        { id: ID.j1, version: 1, minutos_objetivo: 300, notas: 'Media jornada' },
      ],
      [
        'crear-parte',
        'crear_parte',
        {
          tarea_id: ID.t4,
          inicio_en: '2026-06-03T08:00:00Z',
          fin_en: '2026-06-03T09:00:00Z',
          descripcion: 'Parte nuevo',
        },
      ],
      [
        'crear-parte-ya-imputado',
        'crear_parte',
        {
          tarea_id: ID.t4,
          inicio_en: '2026-06-03T10:00:00Z',
          fin_en: '2026-06-03T10:20:00Z',
          imputado_en_odoo: true,
        },
      ],
      [
        'editar-parte',
        'editar_parte',
        (p) => ({
          id: p('crear-parte').id,
          version: p('crear-parte').version,
          fin_en: '2026-06-03T09:30:00Z',
          descripcion: 'Editado',
        }),
      ],
      ['eliminar-parte', 'eliminar_parte', { id: ID.h2, version: 1 }],
      ['consultar-cronometro-parado', 'consultar_cronometro', {}],
      [
        'iniciar',
        'iniciar',
        {
          operacion_id: OP1,
          tarea_id: ID.t1,
          inicio_en: '2026-06-04T08:00:00Z',
          descripcion: 'En marcha',
        },
      ],
      [
        'iniciar-reintento-misma-operacion',
        'iniciar',
        {
          operacion_id: OP1,
          tarea_id: ID.t1,
          inicio_en: '2026-06-04T08:00:00Z',
          descripcion: 'En marcha',
        },
      ],
      ['consultar-cronometro-en-marcha', 'consultar_cronometro', {}],
      [
        'iniciar-con-cronometro-activo',
        'iniciar',
        { operacion_id: randomUUID(), tarea_id: ID.t1, inicio_en: '2026-06-04T08:30:00Z' },
      ],
      ['consultar-operacion', 'consultar_operacion', { operacion_id: OP1 }],
      [
        'consultar-operacion-desconocida',
        'consultar_operacion',
        { operacion_id: '0c000000-0000-4000-8000-0000000000ff' },
      ],
      ['detener', 'detener', (p) => ({ operacion_id: OP2, parte_id: p('iniciar').parte.id })],
      [
        'detener-reintento',
        'detener',
        (p) => ({ operacion_id: OP2, parte_id: p('iniciar').parte.id }),
      ],
      [
        'detener-parte-ya-parado-otra-operacion',
        'detener',
        (p) => ({
          operacion_id: '0c000000-0000-4000-8000-000000000003',
          parte_id: p('iniciar').parte.id,
        }),
      ],
      {
        id: 'jornadas-despues',
        ...ctx.get(
          'jornadas',
          'select=fecha,minutos_objetivo,notas,version,configuracion_id&order=fecha,id',
        ),
      },
      {
        id: 'configuraciones-despues',
        ...ctx.get(
          'configuraciones_semanales',
          'select=minutos_semanales,vigente_desde&order=vigente_desde',
        ),
      },
    ]),
};
