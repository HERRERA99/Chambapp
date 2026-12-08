import { base, ID } from '../lib/base.mjs';
import { filas, uuid } from '../lib/copia.mjs';
import { pasos } from '../lib/pasos.mjs';

// Errores que solo se alcanzan SIN cronómetro en marcha (iniciar valida antes de buscar uno
// activo) y el cambio de zona horaria de una jornada. Semilla: base + una jornada en Nueva York.
const OP = (n) => `0d000000-0000-4000-8000-${(0x100 + n).toString(16).padStart(12, '0')}`;

export default {
  nombre: 'd02-errores-operar-sin-cronometro',
  categoria: 'd',
  descripcion:
    'iniciar con fecha futura o sin zona, CONFIRMAR_CAMBIO_ZONA y archivados con cronómetro propio.',
  requiere: ['comandos'],
  semilla: () => {
    const c = base();
    c.tablas['public.jornadas'].push(
      filas.jornada(uuid(0x25), '2026-06-06', {
        zona_horaria: 'America/New_York',
        configuracion_id: ID.cfg,
      }),
    );
    return c;
  },
  peticiones: (ctx) =>
    pasos(ctx, [
      [
        'iniciar-futuro',
        'iniciar',
        { operacion_id: OP(1), tarea_id: ID.t1, inicio_en: '2099-01-01T08:00:00Z' },
      ],
      [
        'iniciar-sin-zona',
        'iniciar',
        { operacion_id: OP(2), tarea_id: ID.t1, inicio_en: '2026-06-06T08:00:00' },
      ],
      [
        'iniciar-tarea-eliminada',
        'iniciar',
        { operacion_id: OP(3), tarea_id: ID.t3, inicio_en: '2026-06-06T08:00:00Z' },
      ],
      ['iniciar-tarea-archivada-proyecto', 'iniciar', { operacion_id: OP(4), tarea_id: ID.t1 }],
      [
        'editar-parte-cambio-de-zona',
        'editar_parte',
        {
          id: ID.h1,
          version: 1,
          inicio_en: '2026-06-06T08:00:00Z',
          fin_en: '2026-06-06T09:00:00Z',
        },
      ],
      [
        'editar-parte-confirmando-la-zona',
        'editar_parte',
        {
          id: ID.h1,
          version: 1,
          inicio_en: '2026-06-06T08:00:00Z',
          fin_en: '2026-06-06T09:00:00Z',
          confirmar_zona: 'America/New_York',
        },
      ],
      [
        'editar-fichaje-cambio-de-zona',
        'editar_fichaje',
        {
          id: ID.f1,
          version: 1,
          inicio_en: '2026-06-06T10:00:00Z',
          fin_en: '2026-06-06T11:00:00Z',
        },
      ],
      ['editar-fichaje-sin-entrada', 'editar_fichaje', { id: ID.f1, version: 1, inicio_en: null }],
      [
        'editar-fichaje-fin-futuro',
        'editar_fichaje',
        { id: ID.f1, version: 1, fin_en: '2099-01-01T00:00:00Z' },
      ],
      ['editar-jornada-version-nula', 'editar_jornada', { id: ID.j1, minutos_objetivo: 10 }],
      ['consultar-operacion-sin-id', 'consultar_operacion', {}],
    ]),
};
