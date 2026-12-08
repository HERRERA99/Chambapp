import { base, ID } from '../lib/base.mjs';

// /mcp: JSON-RPC sobre Streamable HTTP (sin sesión, respuesta application/json), sin Origin.
// tools/list y una llamada a cada herramienta de LECTURA con la semilla base. Todas con fecha
// explícita para no depender del reloj; `estado_actual` se enmascara (usa la hora actual).
export default {
  nombre: 'f01-mcp-lecturas',
  categoria: 'f',
  descripcion: 'initialize, tools/list y las herramientas de solo lectura del servidor MCP.',
  semilla: () => base(),
  mascaras: [],
  peticiones: (ctx) => {
    const h = (id, nombre, args = {}, extra = {}) => ({
      id,
      ...ctx.mcpHerramienta(nombre, args, extra),
    });
    return [
      {
        id: 'initialize',
        ...ctx.mcp('initialize', {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'conformidad', version: '1' },
        }),
      },
      { id: 'tools-list', ...ctx.mcp('tools/list', {}) },
      { id: 'ping', ...ctx.mcp('ping', {}) },
      { id: 'herramienta-inexistente', ...ctx.mcpHerramienta('no_existe', {}) },
      { id: 'argumentos-invalidos', ...ctx.mcpHerramienta('resumen_dia', { fecha: 5 }) },
      { id: 'falta-argumento-obligatorio', ...ctx.mcpHerramienta('ver_tarea', {}) },
      h('estado_actual', 'estado_actual', {}, { captura: 'estado' }),
      h('resumen_dia', 'resumen_dia', { fecha: '2026-06-01' }),
      h('resumen_dia-vacio', 'resumen_dia', { fecha: '2026-06-20' }),
      h('resumen_semana', 'resumen_semana', { fecha: '2026-06-03' }),
      h('cuadrar_dia', 'cuadrar_dia', { fecha: '2026-06-01' }),
      h('preparar_envio_semana', 'preparar_envio_semana', { fecha: '2026-06-01' }),
      h('resumen_para_standup', 'resumen_para_standup', { fecha: '2026-06-02' }),
      h('listar_proyectos', 'listar_proyectos', {}),
      h('listar_proyectos-con-archivados', 'listar_proyectos', { incluir_archivados: true }),
      h('listar_tareas', 'listar_tareas', {}),
      h('listar_tareas-filtradas', 'listar_tareas', {
        proyecto: 'Alfa',
        estado: 'en_curso',
        buscar: 'impl',
      }),
      h('ver_tarea', 'ver_tarea', { tarea: ID.t1 }),
      h('ver_tarea-por-titulo', 'ver_tarea', { tarea: 'Diseñar' }),
      h('ver_tarea-no-existe', 'ver_tarea', { tarea: 'nada' }),
      h('listar_partes', 'listar_partes', { desde: '2026-06-01', hasta: '2026-06-03' }),
      h('listar_partes-filtrado', 'listar_partes', {
        desde: '2026-06-01',
        hasta: '2026-06-03',
        odoo: 'imputado',
        limite: 5,
      }),
      h('listar_fichajes', 'listar_fichajes', { desde: '2026-06-01', hasta: '2026-06-03' }),
      h('listar_descansos', 'listar_descansos', { desde: '2026-06-01', hasta: '2026-06-03' }),
      h('listar_calendario', 'listar_calendario', { anio: 2026 }),
      h('ver_ajustes', 'ver_ajustes', {}),
    ];
  },
};
