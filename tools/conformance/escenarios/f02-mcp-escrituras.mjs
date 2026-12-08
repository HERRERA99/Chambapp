import { base, ID } from '../lib/base.mjs';

// Una llamada a cada herramienta de ESCRITURA del MCP (el servidor MCP llama a las mismas RPC con
// la generación vigente). Las que dependen de «ahora» (cronómetro, fichar) enmascaran las horas.
const AHORA = [
  [/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?/g, '<hora-actual>'],
  [/\d+ min\b/g, '<n> min'],
];
const contenido = (r) => {
  const t = r.cuerpo?.result?.content?.[0]?.text;
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
};
const idDe = (crudos, id, ...ruta) =>
  ruta.reduce((x, k) => x?.[k], contenido(crudos.find((c) => c.id === id)));

export default {
  nombre: 'f02-mcp-escrituras',
  categoria: 'f',
  descripcion: 'Cada herramienta de escritura del MCP con la semilla base.',
  requiere: ['comandos'],
  semilla: () => base(),
  peticiones: (ctx) => {
    const h =
      (id, nombre, args, extra = {}) =>
      async (_c, crudos) => ({
        id,
        ...ctx.mcpHerramienta(nombre, typeof args === 'function' ? args(crudos) : args, extra),
      });
    return [
      h('crear_proyecto', 'crear_proyecto', {
        nombre: 'MCP P',
        cliente: 'Cli',
        presupuesto_horas: 10,
      }),
      h('editar_proyecto', 'editar_proyecto', {
        proyecto: 'MCP P',
        cliente: 'Cli 2',
        descripcion: 'd',
      }),
      h('crear_tarea', 'crear_tarea', {
        proyecto: 'MCP P',
        titulo: 'MCP T',
        estimacion_horas: 2,
        odoo_id: 'T55',
      }),
      h('editar_tarea', 'editar_tarea', { tarea: 'MCP T', estado: 'en_curso', descripcion: 'x' }),
      h(
        'nota_temporal-anadir',
        'nota_temporal',
        { tarea: 'MCP T', accion: 'anadir', texto: 'Recordar' },
        { mascaras: AHORA },
      ),
      h('ver_tarea-para-nota', 'ver_tarea', { tarea: 'MCP T' }, { mascaras: AHORA }),
      h(
        'nota_temporal-marcar-hecha',
        'nota_temporal',
        (c) => ({
          tarea: 'MCP T',
          accion: 'marcar_hecha',
          nota_id:
            idDe(c, 'ver_tarea-para-nota', 'notas_temporales', 0, 'id') ??
            idDe(c, 'ver_tarea-para-nota', 'notas', 0, 'id'),
        }),
        { mascaras: AHORA },
      ),
      h('crear_parte', 'crear_parte', {
        tarea: 'MCP T',
        fecha: '2026-06-10',
        inicio: '09:00',
        fin: '10:00',
        descripcion: 'p',
      }),
      h('crear_parte-recorta-pide-confirmar', 'crear_parte', {
        tarea: 'MCP T',
        fecha: '2026-06-10',
        inicio: '09:30',
        fin: '10:30',
      }),
      h('listar_partes-para-ids', 'listar_partes', { desde: '2026-06-10', hasta: '2026-06-10' }),
      h('editar_parte', 'editar_parte', (c) => ({
        parte_id: idDe(c, 'listar_partes-para-ids', 'partes', 0, 'id'),
        descripcion: 'editado',
      })),
      h('marcar_imputado_odoo', 'marcar_imputado_odoo', (c) => ({
        parte_ids: [idDe(c, 'listar_partes-para-ids', 'partes', 0, 'id')],
      })),
      h('deshacer_imputacion_odoo', 'deshacer_imputacion_odoo', (c) => ({
        parte_id: idDe(c, 'listar_partes-para-ids', 'partes', 0, 'id'),
      })),
      h('eliminar_parte', 'eliminar_parte', (c) => ({
        parte_id: idDe(c, 'listar_partes-para-ids', 'partes', 0, 'id'),
      })),
      h(
        'iniciar_cronometro',
        'iniciar_cronometro',
        { tarea: 'MCP T', descripcion: 'en marcha' },
        { mascaras: AHORA },
      ),
      h('detener_cronometro', 'detener_cronometro', {}, { mascaras: AHORA }),
      h('fichar_entrada', 'fichar_entrada', {}, { mascaras: AHORA }),
      h('fichar_salida', 'fichar_salida', {}, { mascaras: AHORA }),
      h('crear_fichaje', 'crear_fichaje', {
        entrada: '2026-06-10 07:00',
        salida: '2026-06-10 08:00',
      }),
      h('editar_fichaje', 'editar_fichaje', (c) => ({
        fichaje_id: idDe(c, 'crear_fichaje', 'id'),
        salida: '2026-06-10 08:30',
      })),
      h('eliminar_fichaje', 'eliminar_fichaje', (c) => ({
        fichaje_id: idDe(c, 'crear_fichaje', 'id'),
      })),
      h('crear_descanso', 'crear_descanso', {
        inicio: '2026-06-10 11:00',
        fin: '2026-06-10 11:15',
        nota: 'café',
      }),
      h('listar_descansos-para-ids', 'listar_descansos', {
        desde: '2026-06-10',
        hasta: '2026-06-10',
      }),
      h('editar_descanso', 'editar_descanso', (c) => ({
        descanso_id: idDe(c, 'listar_descansos-para-ids', 0, 'id'),
        fin: '2026-06-10 11:20',
      })),
      h('eliminar_descanso', 'eliminar_descanso', (c) => ({
        descanso_id: idDe(c, 'listar_descansos-para-ids', 0, 'id'),
      })),
      h('guardar_ausencia', 'guardar_ausencia', {
        tipo: 'vacaciones',
        titulo: 'MCP vac',
        inicio: '2026-09-01',
        fin: '2026-09-02',
      }),
      h('guardar_ausencia-asuntos-propios', 'guardar_ausencia', {
        tipo: 'asuntos_propios',
        titulo: 'MCP gestión',
        inicio: '2026-09-10',
        horas: 2,
      }),
      h('eliminar_ausencia', 'eliminar_ausencia', (c) => ({
        ausencia_id: idDe(c, 'guardar_ausencia', 'id'),
      })),
      h('editar_jornada', 'editar_jornada', { fecha: '2026-06-02', objetivo_horas: 6, notas: 'n' }),
      h('configurar_jornada_semanal', 'configurar_jornada_semanal', {
        vigente_desde: '2026-07-06',
        horas_semanales: 30,
        dias: [1, 2, 3, 4, 5],
      }),
      h('editar_perfil', 'editar_perfil', { nombre: 'Nombre MCP', redondeo_minutos: 30 }),
      h('eliminar_tarea', 'eliminar_tarea', { tarea: 'MCP T' }),
      h('eliminar_proyecto', 'eliminar_proyecto', { proyecto: 'MCP P' }),
      {
        id: 'proyectos-despues',
        ...ctx.get('proyectos', 'select=nombre,cliente,eliminado_en&order=nombre,id'),
      },
      {
        id: 'ausencias-despues',
        ...ctx.get('ausencias', 'select=titulo,tipo,minutos&order=inicio,id'),
      },
    ];
  },
};
void ID;
