import { baseConCronometro, ID, PARTE_ABIERTO } from '../lib/base.mjs';
import { pasos } from '../lib/pasos.mjs';

// Errores de chambapp_operar (operar y operar_legacy) y de los triggers que alcanzan sus
// acciones. Semilla: la base más un cronómetro en marcha en t4 (parte abierto).
const futuro = '2099-01-01T08:00:00Z';
const OP = (n) => `0d000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export default {
  nombre: 'd01-errores-operar',
  categoria: 'd',
  descripcion:
    'Un caso por cada código de error de operar/operar_legacy y sus triggers alcanzables por HTTP.',
  requiere: ['comandos'],
  semilla: () => baseConCronometro(),
  peticiones: (ctx) =>
    pasos(
      ctx,
      [
        {
          id: 'datos-no-objeto',
          ...ctx.rpc('chambapp_operar', { p_accion: 'crear_proyecto', p_datos: [] }),
        },
        {
          id: 'datos-nulos',
          ...ctx.rpc('chambapp_operar', { p_accion: 'crear_proyecto', p_datos: null }),
        },
        {
          id: 'accion-no-admitida',
          ...ctx.rpc('chambapp_operar', { p_accion: 'accion_inventada', p_datos: {} }),
        },
        { id: 'accion-nula', ...ctx.rpc('chambapp_operar', { p_datos: {} }) },
        ['fichaje-id-requerido', 'fichar_entrada', {}],
        ['fichaje-sin-version-conflicto', 'fichar_salida', { id: ID.f1 }],
        ['fichaje-version-incorrecta', 'fichar_salida', { id: ID.f1, version: 99 }],
        ['fichaje-id-reutilizado-entrada', 'fichar_entrada', { id: ID.f1 }],
        ['fichaje-crear-sin-entrada', 'crear_fichaje', { id: OP(11) }],
        [
          'fichaje-crear-sin-zona-horaria',
          'crear_fichaje',
          { id: OP(12), inicio_en: '2026-06-03T07:00:00', fin_en: '2026-06-03T08:00:00Z' },
        ],
        [
          'fichaje-crear-fin-antes-que-inicio-check',
          'crear_fichaje',
          { id: OP(13), inicio_en: '2026-06-03T08:00:00Z', fin_en: '2026-06-03T07:00:00Z' },
        ],
        [
          'fichaje-crear-futuro',
          'crear_fichaje',
          { id: OP(14), inicio_en: futuro, fin_en: '2099-01-01T09:00:00Z' },
        ],
        [
          'fichaje-crear-solapado-23P01',
          'crear_fichaje',
          { id: OP(15), inicio_en: '2026-06-01T08:00:00Z', fin_en: '2026-06-01T09:00:00Z' },
        ],
        [
          'fichaje-no-disponible',
          'editar_fichaje',
          { id: OP(16), version: 1, fin_en: '2026-06-03T08:00:00Z' },
        ],
        [
          'fichaje-editar-eliminado',
          'editar_fichaje',
          { id: ID.f3, version: 1, fin_en: '2026-06-02T16:45:00Z' },
        ],
        ['fichaje-primera-entrada-abierta', 'fichar_entrada', { id: OP(17) }],
        ['fichaje-segunda-entrada-un-abierto-por-usuario', 'fichar_entrada', { id: OP(32) }],
        ['perfil-conflicto-version', 'editar_perfil', { version: 1, nombre: 'X' }],
        ['perfil-zona-invalida', 'editar_perfil', { version: 2, zona_horaria: 'Marte/Base' }],
        ['perfil-nombre-vacio-check', 'editar_perfil', { version: 2, nombre: '   ' }],
        [
          'perfil-redondeo-invalido-check',
          'editar_perfil',
          { version: 2, intervalo_redondeo_minutos: 7 },
        ],
        [
          'proyecto-no-disponible-editar',
          'editar_proyecto',
          { id: OP(18), version: 1, nombre: 'X' },
        ],
        ['proyecto-eliminado-editar', 'editar_proyecto', { id: ID.p3, version: 1, nombre: 'X' }],
        ['proyecto-conflicto-version', 'editar_proyecto', { id: ID.p1, version: 5, nombre: 'X' }],
        ['proyecto-nombre-vacio-check', 'crear_proyecto', { nombre: '' }],
        [
          'proyecto-presupuesto-negativo-check',
          'crear_proyecto',
          { nombre: 'P', presupuesto_minutos: -1 },
        ],
        ['proyecto-sin-confirmar-cascada', 'eliminar_proyecto', { id: ID.p1, version: 1 }],
        [
          'proyecto-eliminar-desconocido',
          'eliminar_proyecto',
          { id: OP(19), version: 1, confirmar_cascada: true },
        ],
        [
          'proyecto-archivar-con-cronometro-hijos-activos',
          'editar_proyecto',
          { id: ID.p2, version: 1, archivado: true },
        ],
        ['tarea-proyecto-no-disponible', 'crear_tarea', { proyecto_id: ID.p3, titulo: 'T' }],
        ['tarea-proyecto-desconocido', 'crear_tarea', { proyecto_id: OP(20), titulo: 'T' }],
        [
          'tarea-odoo-id-formato-check',
          'crear_tarea',
          { proyecto_id: ID.p1, titulo: 'T', odoo_id: 'x1' },
        ],
        [
          'tarea-odoo-url-formato-check',
          'crear_tarea',
          { proyecto_id: ID.p1, titulo: 'T', odoo_url: 'javascript:alert(1)' },
        ],
        [
          'tarea-estado-invalido-check',
          'crear_tarea',
          { proyecto_id: ID.p1, titulo: 'T', estado: 'hecha' },
        ],
        ['tarea-no-disponible-editar', 'editar_tarea', { id: OP(21), version: 1, titulo: 'X' }],
        ['tarea-eliminada-editar', 'editar_tarea', { id: ID.t3, version: 1, titulo: 'X' }],
        ['tarea-conflicto-version', 'editar_tarea', { id: ID.t1, version: 9, titulo: 'X' }],
        ['tarea-sin-confirmar-cascada', 'eliminar_tarea', { id: ID.t1, version: 1 }],
        [
          'tarea-eliminar-con-cronometro-activo',
          'eliminar_tarea',
          { id: ID.t4, version: 1, confirmar_cascada: true },
        ],
        [
          'tarea-eliminar-desconocida',
          'eliminar_tarea',
          { id: OP(22), version: 1, confirmar_cascada: true },
        ],
        [
          'configuracion-dias-invalidos',
          'crear_configuracion_semanal',
          { minutos_semanales: 600, dias: [1, 1], vigente_desde: '2026-08-03' },
        ],
        [
          'configuracion-sin-dias',
          'crear_configuracion_semanal',
          { minutos_semanales: 600, dias: [], vigente_desde: '2026-08-03' },
        ],
        [
          'configuracion-total-invalido',
          'crear_configuracion_semanal',
          { minutos_semanales: 1, dias: [1, 2], vigente_desde: '2026-08-03' },
        ],
        [
          'configuracion-reparto-invalido',
          'crear_configuracion_semanal',
          {
            minutos_semanales: 600,
            dias: [1, 2],
            vigente_desde: '2026-08-03',
            reparto: { 1: 100, 2: 100 },
          },
        ],
        [
          'configuracion-no-es-lunes-check',
          'crear_configuracion_semanal',
          { minutos_semanales: 600, dias: [1], vigente_desde: '2026-08-04' },
        ],
        [
          'configuracion-repetida-unique',
          'crear_configuracion_semanal',
          { minutos_semanales: 600, dias: [1], vigente_desde: '2026-01-05' },
        ],
        ['semana-lunes-requerido', 'generar_semana', { lunes: '2026-08-04' }],
        ['semana-sin-configuracion', 'generar_semana', { lunes: '2025-12-29' }],
        [
          'jornada-no-disponible',
          'editar_jornada',
          { id: OP(23), version: 1, minutos_objetivo: 1 },
        ],
        [
          'jornada-conflicto-version',
          'editar_jornada',
          { id: ID.j1, version: 9, minutos_objetivo: 1 },
        ],
        [
          'jornada-minutos-negativos-check',
          'editar_jornada',
          { id: ID.j1, version: 1, minutos_objetivo: -5 },
        ],
        [
          'parte-intervalo-completo-requerido',
          'crear_parte',
          { tarea_id: ID.t1, inicio_en: '2026-06-03T08:00:00Z' },
        ],
        [
          'parte-imputacion-invalida',
          'crear_parte',
          {
            tarea_id: ID.t1,
            inicio_en: '2026-06-03T08:00:00Z',
            fin_en: '2026-06-03T09:00:00Z',
            imputado_en_odoo: 'si',
          },
        ],
        [
          'parte-tarea-no-disponible',
          'crear_parte',
          { tarea_id: ID.t3, inicio_en: '2026-06-03T08:00:00Z', fin_en: '2026-06-03T09:00:00Z' },
        ],
        [
          'parte-intervalo-futuro',
          'crear_parte',
          { tarea_id: ID.t1, inicio_en: futuro, fin_en: '2099-01-01T09:00:00Z' },
        ],
        [
          'parte-fin-antes-que-inicio-check',
          'crear_parte',
          { tarea_id: ID.t1, inicio_en: '2026-06-03T09:00:00Z', fin_en: '2026-06-03T08:00:00Z' },
        ],
        [
          'parte-solapado-23P01',
          'crear_parte',
          { tarea_id: ID.t1, inicio_en: '2026-06-01T09:00:00Z', fin_en: '2026-06-01T10:30:00Z' },
        ],
        [
          'parte-no-disponible-editar',
          'editar_parte',
          { id: OP(24), version: 1, descripcion: 'x' },
        ],
        ['parte-eliminado-editar', 'editar_parte', { id: ID.h4, version: 1, descripcion: 'x' }],
        ['parte-conflicto-version', 'editar_parte', { id: ID.h1, version: 9, descripcion: 'x' }],
        ['parte-no-reabrir', 'editar_parte', { id: ID.h1, version: 1, fin_en: null }],
        ['parte-eliminar-desconocido', 'eliminar_parte', { id: OP(25), version: 1 }],
        ['parte-eliminar-conflicto-version', 'eliminar_parte', { id: ID.h1, version: 7 }],
        [
          'parte-eliminar-activo-sin-descartar',
          'eliminar_parte',
          { id: PARTE_ABIERTO, version: 1 },
        ],
        ['cronometro-operacion-id-requerido', 'iniciar', { tarea_id: ID.t1 }],
        [
          'cronometro-operacion-id-invalido-22P02',
          'iniciar',
          { operacion_id: 'no-uuid', tarea_id: ID.t1 },
        ],
        ['cronometro-iniciar-ya-activo', 'iniciar', { operacion_id: OP(28), tarea_id: ID.t1 }],
        [
          'cronometro-operacion-reutilizada-distinto',
          'iniciar',
          { operacion_id: OP(28), tarea_id: ID.t2 },
        ],
        [
          'cronometro-detener-parte-desconocido',
          'detener',
          { operacion_id: OP(29), parte_id: OP(30) },
        ],
        [
          'cronometro-detener-parte-eliminado',
          'detener',
          { operacion_id: OP(31), parte_id: ID.h4 },
        ],
        [
          'cronometro-detener-operacion-reutilizada',
          'detener',
          { operacion_id: OP(28), parte_id: PARTE_ABIERTO },
        ],
        // Tipos de dato que PostgREST/Postgres rechazan antes de la lógica.
        ['uuid-malformado-22P02', 'editar_tarea', { id: 'no-es-un-uuid', version: 1 }],
        [
          'fecha-malformada-22007',
          'crear_parte',
          { tarea_id: ID.t1, inicio_en: 'ayer', fin_en: 'hoy' },
        ],
        [
          'entero-fuera-de-rango-22003',
          'crear_proyecto',
          { nombre: 'P', presupuesto_minutos: 99999999999 },
        ],
      ].filter(Boolean),
    ),
};
