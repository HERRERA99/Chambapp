import { baseConCronometro, ID, PARTE_ABIERTO } from '../lib/base.mjs';
import { cifrado, uuid } from '../lib/copia.mjs';
import { pasos } from '../lib/pasos.mjs';

// Errores de chambapp_imputaciones, chambapp_notas (sin bóveda), chambapp_notas_tarea,
// chambapp_descansos y chambapp_calendario. Semilla: base + un cronómetro en marcha.
const G = '0b000000-0000-4000-8000-0000000000aa';
const X = (n) => uuid(0xa000 + n);
const raw = (ctx, id, rpc, accion, datos) => ({
  id,
  ...ctx.rpc(rpc, { p_accion: accion, p_datos: datos }),
});

export default {
  nombre: 'd03-errores-imputaciones-notas-descansos-calendario',
  categoria: 'd',
  descripcion: 'Códigos de error de imputaciones, notas, notas de tarea, descansos y calendario.',
  requiere: ['comandos'],
  semilla: () => baseConCronometro(),
  peticiones: (ctx) =>
    pasos(ctx, [
      // imputaciones
      raw(ctx, 'imp-datos-no-objeto', 'chambapp_imputaciones', 'imputar_partes', []),
      ['imp-partes-no-array', 'imputar_partes', { partes: 'x' }],
      ['imp-partes-vacio', 'imputar_partes', { partes: [] }],
      ['imp-version-no-numerica', 'imputar_partes', { partes: [{ id: ID.h1, version: '1' }] }],
      [
        'imp-ids-repetidos',
        'imputar_partes',
        {
          partes: [
            { id: ID.h1, version: 1 },
            { id: ID.h1, version: 1 },
          ],
        },
      ],
      ['imp-parte-no-disponible', 'imputar_partes', { partes: [{ id: X(1), version: 1 }] }],
      ['imp-parte-eliminado', 'imputar_partes', { partes: [{ id: ID.h4, version: 1 }] }],
      ['imp-conflicto-version', 'imputar_partes', { partes: [{ id: ID.h1, version: 9 }] }],
      ['imp-parte-en-curso', 'imputar_partes', { partes: [{ id: PARTE_ABIERTO, version: 1 }] }],
      ['imp-parte-ya-imputado', 'imputar_partes', { partes: [{ id: ID.h3, version: 1 }] }],
      [
        'imp-distinto-grupo',
        'imputar_partes',
        {
          partes: [
            { id: ID.h1, version: 1 },
            { id: ID.h2, version: 1 },
          ],
        },
      ],
      ['imp-deshacer-id-invalido', 'deshacer_imputacion', { id: 'x' }],
      ['imp-deshacer-no-disponible', 'deshacer_imputacion', { id: X(2) }],
      raw(ctx, 'imp-accion-no-admitida', 'chambapp_imputaciones', 'otra', {}),
      // notas (sin bóveda)
      raw(ctx, 'nota-id-invalido', 'chambapp_notas', 'guardar_nota', { id: 'x' }),
      raw(ctx, 'nota-datos-no-objeto', 'chambapp_notas', 'guardar_nota', 'x'),
      ['nota-sin-vinculos', 'guardar_nota', { id: X(3), titulo: 'T', contenido_md: '' }],
      [
        'nota-titulo-vacio',
        'guardar_nota',
        { id: X(3), titulo: '  ', contenido_md: '', proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'nota-titulo-demasiado-largo',
        'guardar_nota',
        { id: X(3), titulo: 'x'.repeat(201), contenido_md: '', proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'nota-contenido-demasiado-grande',
        'guardar_nota',
        {
          id: X(3),
          titulo: 'T',
          contenido_md: 'x'.repeat(1_000_001),
          proyecto_ids: [],
          tarea_ids: [],
        },
        { cuerpoResumido: true },
      ],
      [
        'nota-demasiados-vinculos',
        'guardar_nota',
        {
          id: X(3),
          titulo: 'T',
          contenido_md: '',
          proyecto_ids: Array.from({ length: 101 }, (_, i) => X(100 + i)),
          tarea_ids: [],
        },
      ],
      [
        'nota-vinculo-invalido',
        'guardar_nota',
        { id: X(3), titulo: 'T', contenido_md: '', proyecto_ids: ['x'], tarea_ids: [] },
      ],
      [
        'nota-proyecto-no-disponible',
        'guardar_nota',
        { id: X(3), titulo: 'T', contenido_md: '', proyecto_ids: [ID.p3], tarea_ids: [] },
      ],
      [
        'nota-tarea-no-disponible',
        'guardar_nota',
        { id: X(3), titulo: 'T', contenido_md: '', proyecto_ids: [], tarea_ids: [ID.t3] },
      ],
      [
        'nota-cifrada-sin-boveda',
        'guardar_nota',
        { id: X(3), cifrado: cifrado(), boveda_generacion: G, proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'nota-cifrada-con-titulo',
        'guardar_nota',
        {
          id: X(3),
          titulo: 'T',
          cifrado: cifrado(),
          boveda_generacion: G,
          proyecto_ids: [],
          tarea_ids: [],
        },
      ],
      [
        'nota-cifrada-forma-invalida',
        'guardar_nota',
        { id: X(3), cifrado: 'texto', boveda_generacion: G, proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'nota-version-sobre-inexistente',
        'guardar_nota',
        { id: X(4), version: 1, titulo: 'T', contenido_md: '', proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'nota-conflicto-version',
        'guardar_nota',
        { id: ID.n1, version: 9, titulo: 'T', contenido_md: '', proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'nota-id-reutilizado',
        'guardar_nota',
        { id: ID.n1, titulo: 'Otra cosa', contenido_md: '', proyecto_ids: [], tarea_ids: [] },
      ],
      ['nota-eliminar-no-disponible', 'eliminar_nota', { id: X(5), version: 1 }],
      ['nota-eliminar-conflicto-version', 'eliminar_nota', { id: ID.n1, version: 9 }],
      raw(ctx, 'nota-accion-no-admitida', 'chambapp_notas', 'otra', { id: X(6) }),
      // notas de tarea
      ['notas-tarea-no-array', 'guardar_notas_tarea', { id: ID.t1, version: 1, notas: 'x' }],
      [
        'notas-tarea-texto-vacio',
        'guardar_notas_tarea',
        {
          id: ID.t1,
          version: 1,
          notas: [{ id: 'a', texto: '', creado_en: '2026-06-01T00:00:00Z' }],
        },
      ],
      [
        'notas-tarea-hecha-no-booleana',
        'guardar_notas_tarea',
        {
          id: ID.t1,
          version: 1,
          notas: [{ id: 'a', texto: 'x', creado_en: '2026-06-01T00:00:00Z', hecha: 'si' }],
        },
      ],
      ['notas-tarea-no-disponible', 'guardar_notas_tarea', { id: X(7), version: 1, notas: [] }],
      ['notas-tarea-eliminada', 'guardar_notas_tarea', { id: ID.t3, version: 1, notas: [] }],
      [
        'notas-tarea-conflicto-version',
        'guardar_notas_tarea',
        { id: ID.t1, version: 9, notas: [] },
      ],
      raw(ctx, 'notas-tarea-accion-no-admitida', 'chambapp_notas_tarea', 'otra', {}),
      // descansos
      raw(ctx, 'descanso-datos-no-objeto', 'chambapp_descansos', 'guardar_descanso', 'x'),
      [
        'descanso-fin-antes-que-inicio',
        'guardar_descanso',
        { id: X(8), inicio_en: '2026-06-03T12:00:00Z', fin_en: '2026-06-03T11:00:00Z' },
      ],
      ['descanso-sin-fechas', 'guardar_descanso', { id: X(8) }],
      [
        'descanso-demasiado-largo',
        'guardar_descanso',
        { id: X(8), inicio_en: '2026-06-03T00:00:00Z', fin_en: '2026-06-04T00:00:01Z' },
      ],
      [
        'descanso-solapado',
        'guardar_descanso',
        { id: X(8), inicio_en: '2026-06-01T11:10:00Z', fin_en: '2026-06-01T11:20:00Z' },
      ],
      [
        'descanso-nota-demasiado-larga-check',
        'guardar_descanso',
        {
          id: X(8),
          inicio_en: '2026-06-03T12:00:00Z',
          fin_en: '2026-06-03T12:10:00Z',
          nota: 'x'.repeat(201),
        },
      ],
      [
        'descanso-editar-no-disponible',
        'guardar_descanso',
        { id: X(9), version: 1, inicio_en: '2026-06-03T12:00:00Z', fin_en: '2026-06-03T12:10:00Z' },
      ],
      [
        'descanso-editar-conflicto-version',
        'guardar_descanso',
        {
          id: ID.d1,
          version: 9,
          inicio_en: '2026-06-01T11:00:00Z',
          fin_en: '2026-06-01T11:30:00Z',
        },
      ],
      [
        'descanso-id-reutilizado',
        'guardar_descanso',
        { id: ID.d1, inicio_en: '2026-06-01T11:00:00Z', fin_en: '2026-06-01T11:45:00Z' },
      ],
      ['descanso-eliminar-conflicto-version', 'eliminar_descanso', { id: ID.d1, version: 9 }],
      raw(ctx, 'descanso-accion-no-admitida', 'chambapp_descansos', 'otra', {}),
      // calendario
      raw(ctx, 'cal-datos-no-objeto', 'chambapp_calendario', 'guardar_ausencia', 'x'),
      [
        'cal-asuntos-sin-minutos',
        'guardar_ausencia',
        {
          id: X(10),
          titulo: 'A',
          tipo: 'asuntos_propios',
          inicio: '2026-07-01',
          fin: '2026-07-01',
        },
      ],
      [
        'cal-asuntos-varios-dias-check',
        'guardar_ausencia',
        {
          id: X(10),
          titulo: 'A',
          tipo: 'asuntos_propios',
          inicio: '2026-07-01',
          fin: '2026-07-02',
          minutos: 60,
        },
      ],
      [
        'cal-tipo-invalido-check',
        'guardar_ausencia',
        { id: X(10), titulo: 'A', tipo: 'otro', inicio: '2026-07-01', fin: '2026-07-01' },
      ],
      [
        'cal-fin-antes-que-inicio-check',
        'guardar_ausencia',
        { id: X(10), titulo: 'A', tipo: 'vacaciones', inicio: '2026-07-02', fin: '2026-07-01' },
      ],
      [
        'cal-titulo-vacio-check',
        'guardar_ausencia',
        { id: X(10), titulo: ' ', tipo: 'vacaciones', inicio: '2026-07-01', fin: '2026-07-01' },
      ],
      [
        'cal-fecha-invalida-22008',
        'guardar_ausencia',
        { id: X(10), titulo: 'A', tipo: 'vacaciones', inicio: '2026-13-45', fin: '2026-07-01' },
      ],
      [
        'cal-editar-no-disponible',
        'guardar_ausencia',
        {
          id: X(11),
          version: 1,
          titulo: 'A',
          tipo: 'vacaciones',
          inicio: '2026-07-01',
          fin: '2026-07-01',
        },
      ],
      [
        'cal-editar-conflicto-version',
        'guardar_ausencia',
        {
          id: ID.a1,
          version: 9,
          titulo: 'A',
          tipo: 'vacaciones',
          inicio: '2026-08-03',
          fin: '2026-08-07',
        },
      ],
      [
        'cal-id-reutilizado',
        'guardar_ausencia',
        { id: ID.a1, titulo: 'Otra', tipo: 'vacaciones', inicio: '2026-08-03', fin: '2026-08-07' },
      ],
      ['cal-eliminar-conflicto-version', 'eliminar_ausencia', { id: ID.a1, version: 9 }],
      [
        'cal-festivos-ambito-invalido',
        'sincronizar_festivos',
        { ambito: 'es', anio: 2026, festivos: [] },
      ],
      [
        'cal-festivos-anio-invalido',
        'sincronizar_festivos',
        { ambito: 'ES', anio: 1800, festivos: [] },
      ],
      [
        'cal-festivos-no-array',
        'sincronizar_festivos',
        { ambito: 'ES', anio: 2026, festivos: 'x' },
      ],
      [
        'cal-festivos-anio-distinto',
        'sincronizar_festivos',
        { ambito: 'ES', anio: 2026, festivos: [{ fecha: '2025-01-01', titulo: 'X' }] },
      ],
      raw(ctx, 'cal-accion-no-admitida', 'chambapp_calendario', 'otra', {}),
    ]),
};
