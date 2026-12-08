import { baseConCronometro, ID, PARTE_ABIERTO } from '../lib/base.mjs';
import { pasos } from '../lib/pasos.mjs';

// Diferencia aceptada D10 (1/2): chambapp_traspasos solo lo usa la edición nube <-> navegador. La
// edición Docker conserva la función (accesible por HTTP) pero ninguna pantalla local la llama; el
// servidor Rust no la implementa (responderá PGRST202 404 o equivalente). Se captura aquí qué
// responde Docker para dejar constancia de lo que cambia.
const T = (n) => `0e000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const raw = (ctx, id, accion, datos) => ({
  id,
  ...ctx.rpc('chambapp_traspasos', { p_accion: accion, p_datos: datos }),
});
const proyecto = (n) => ({
  id: T(0x100 + n),
  nombre: `Importado ${n}`,
  cliente: 'Cliente T',
  archivado: false,
});
const tarea = (n, proyectoN) => ({
  id: T(0x200 + n),
  proyecto_id: T(0x100 + proyectoN),
  titulo: `Tarea ${n}`,
  estado: 'pendiente',
});
const parte = (n, tareaN, extra = {}) => ({
  id: T(0x300 + n),
  tarea_id: T(0x200 + tareaN),
  inicio_en: '2026-05-04T08:00:00Z',
  fin_en: '2026-05-04T09:00:00Z',
  intervalo_redondeo_minutos: 15,
  fecha: '2026-05-04',
  zona_horaria: 'Europe/Madrid',
  ...extra,
});

export default {
  nombre: 'd06-errores-traspasos-d10',
  categoria: 'd',
  descripcion:
    'chambapp_traspasos en Docker: importar/purgar y sus errores (diferencia aceptada D10).',
  requiere: ['comandos'],
  semilla: () => baseConCronometro(),
  peticiones: (ctx) =>
    pasos(ctx, [
      raw(ctx, 'datos-sin-traspaso-id', 'importar_proyecto', {}),
      raw(ctx, 'accion-no-admitida', 'otra', { traspaso_id: T(1) }),
      raw(ctx, 'importar-datos-invalidos', 'importar_proyecto', {
        traspaso_id: T(2),
        proyecto: {},
        tareas: [],
        partes: [],
      }),
      raw(ctx, 'importar-feliz', 'importar_proyecto', {
        traspaso_id: T(3),
        proyecto: proyecto(1),
        tareas: [tarea(1, 1)],
        partes: [parte(1, 1)],
      }),
      raw(ctx, 'importar-reintento-identico', 'importar_proyecto', {
        traspaso_id: T(3),
        proyecto: proyecto(1),
        tareas: [tarea(1, 1)],
        partes: [parte(1, 1)],
      }),
      raw(ctx, 'traspaso-id-reutilizado', 'importar_proyecto', {
        traspaso_id: T(3),
        proyecto: proyecto(2),
        tareas: [],
        partes: [],
      }),
      raw(ctx, 'importar-ids-existentes', 'importar_proyecto', {
        traspaso_id: T(4),
        proyecto: proyecto(1),
        tareas: [],
        partes: [],
      }),
      raw(ctx, 'importar-parte-abierto', 'importar_proyecto', {
        traspaso_id: T(5),
        proyecto: proyecto(3),
        tareas: [tarea(3, 3)],
        partes: [parte(3, 3, { fin_en: null })],
      }),
      raw(ctx, 'importar-imputacion-de-distinto-grupo', 'importar_proyecto', {
        traspaso_id: T(6),
        proyecto: proyecto(4),
        tareas: [tarea(4, 4), tarea(5, 4)],
        partes: [
          parte(4, 4, {
            imputacion_odoo_id: T(0x400),
            inicio_en: '2026-05-05T08:00:00Z',
            fin_en: '2026-05-05T09:00:00Z',
            fecha: '2026-05-05',
          }),
          parte(5, 5, {
            imputacion_odoo_id: T(0x400),
            inicio_en: '2026-05-05T10:00:00Z',
            fin_en: '2026-05-05T11:00:00Z',
            fecha: '2026-05-05',
          }),
        ],
      }),
      raw(ctx, 'purgar-sin-confirmar', 'purgar_proyecto', {
        traspaso_id: T(7),
        proyecto_id: T(0x101),
      }),
      raw(ctx, 'purgar-proyecto-desconocido', 'purgar_proyecto', {
        traspaso_id: T(8),
        proyecto_id: T(0x999),
        confirmar: 'true',
      }),
      raw(ctx, 'purgar-con-cronometro-activo', 'purgar_proyecto', {
        traspaso_id: T(9),
        proyecto_id: ID.p2,
        confirmar: 'true',
      }),
      raw(ctx, 'purgar-feliz', 'purgar_proyecto', {
        traspaso_id: T(10),
        proyecto_id: T(0x101),
        confirmar: 'true',
      }),
      raw(ctx, 'purgar-reintento', 'purgar_proyecto', {
        traspaso_id: T(10),
        proyecto_id: T(0x101),
        confirmar: 'true',
      }),
      {
        id: 'proyectos-despues',
        ...ctx.get('proyectos', 'select=id,nombre,eliminado_en&order=nombre,id'),
      },
    ]),
};
void PARTE_ABIERTO;
