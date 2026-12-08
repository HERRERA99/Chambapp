import { base, ID } from '../lib/base.mjs';
import { pasos } from '../lib/pasos.mjs';

const F1 = '0f000000-0000-4000-8000-000000000001';
const F2 = '0f000000-0000-4000-8000-000000000002';

export default {
  nombre: 'c03-acciones-fichajes-imputaciones',
  categoria: 'c',
  descripcion: 'Fichajes (cinco acciones, con reintentos idempotentes) e imputaciones.',
  requiere: ['comandos'],
  semilla: () => base(),
  peticiones: (ctx) =>
    pasos(ctx, [
      ['fichar-entrada', 'fichar_entrada', { id: F1 }],
      ['fichar-entrada-reintento', 'fichar_entrada', { id: F1 }],
      ['fichar-salida', 'fichar_salida', { id: F1, version: 1 }],
      ['fichar-salida-reintento', 'fichar_salida', { id: F1, version: 1 }],
      [
        'crear-fichaje',
        'crear_fichaje',
        { id: F2, inicio_en: '2026-06-03T07:00:00Z', fin_en: '2026-06-03T08:00:00Z' },
      ],
      [
        'crear-fichaje-abierto-solapa-23P01',
        'crear_fichaje',
        { id: '0f000000-0000-4000-8000-000000000003', inicio_en: '2026-06-04T07:00:00Z' },
      ],
      [
        'editar-fichaje',
        'editar_fichaje',
        { id: F2, version: 1, fin_en: '2026-06-03T08:15:00.5Z' },
      ],
      ['eliminar-fichaje', 'eliminar_fichaje', { id: ID.f2, version: 1 }],
      ['eliminar-fichaje-repetido', 'eliminar_fichaje', { id: ID.f2, version: 1 }],
      [
        'imputar-partes',
        'imputar_partes',
        {
          partes: [
            { id: ID.h1, version: 1 },
            { id: ID.h5, version: 1 },
          ],
        },
      ],
      ['deshacer-imputacion', 'deshacer_imputacion', (p) => ({ id: p('imputar-partes').id })],
      {
        id: 'fichajes-despues',
        ...ctx.get(
          'fichajes_detalle',
          'select=id,version,inicio_en,fin_en,eliminado_en&order=inicio_en,id',
        ),
      },
      {
        id: 'partes-despues',
        ...ctx.get(
          'partes_detalle',
          'select=id,version,imputacion_odoo_id,imputado_en_odoo&order=inicio_en,id',
        ),
      },
    ]),
};
