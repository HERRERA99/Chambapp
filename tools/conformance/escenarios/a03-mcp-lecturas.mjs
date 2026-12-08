import { base } from '../lib/base.mjs';

// Lecturas que hace tools/mcp/api.ts: fetch directo, sin Origin, sin apikey, con `*` y comas
// sin codificar y páginas de 1000 (limit=1000&offset=<n>).
const sin = { origen: 'ninguno', relleno: false, crudo: true };

export default {
  nombre: 'a03-mcp-lecturas',
  categoria: 'a',
  descripcion: 'Cada lectura REST del servidor MCP (páginas de 1000, sin Origin).',
  semilla: () => base(),
  peticiones: (ctx) => {
    const g = (id, tabla, q) => ({ id, ...ctx.get(tabla, `${q}&limit=1000&offset=0`, sin) });
    return [
      g('perfiles', 'perfiles', 'select=*'),
      g('proyectos', 'proyectos', 'select=*&eliminado_en=is.null&order=creado_en.desc,id'),
      g('tareas', 'tareas', 'select=*&eliminado_en=is.null&order=creado_en.desc,id'),
      g('partes-detalle', 'partes_detalle', 'select=*&order=inicio_en.desc,id'),
      g('configuraciones', 'configuraciones_semanales', 'select=*&order=vigente_desde.desc,id'),
      g(
        'dias-configuracion',
        'dias_configuracion_semanal',
        'select=*&order=configuracion_id,dia_semana',
      ),
      g('jornadas', 'jornadas', 'select=*&order=fecha.desc,id'),
      g('fichajes-detalle', 'fichajes_detalle', 'select=*&order=inicio_en.desc,id'),
      g('ausencias', 'ausencias', 'select=*&order=inicio,id'),
      g('descansos', 'descansos', 'select=*&order=inicio_en,id'),
      {
        id: 'rpc-estado',
        ...ctx.rpc(
          'chambapp_copia_estado',
          {},
          { origen: 'ninguno', relleno: false, generacion: false },
        ),
      },
      {
        id: 'rpc-consultar-cronometro',
        ...ctx.rpc(
          'chambapp_operar',
          { p_accion: 'consultar_cronometro', p_datos: {} },
          { origen: 'ninguno', relleno: false },
        ),
      },
    ];
  },
};
