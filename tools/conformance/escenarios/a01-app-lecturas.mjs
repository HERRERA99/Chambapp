import { base, ID } from '../lib/base.mjs';

// Consultas de la app web (anexo §1.1) sobre la semilla base, con los parámetros exactos de
// src/lib/supabase/workspace.repository.ts y vault.repository.ts. `.range(0, 499)` de
// supabase-js se envía como `offset=0&limit=500`.
const U = '00000000-0000-4000-8000-000000000001';
const pagina = '&offset=0&limit=500';

export default {
  nombre: 'a01-app-lecturas',
  categoria: 'a',
  descripcion: 'Cada lectura REST de la app web sobre la semilla base.',
  semilla: () => base(),
  peticiones: (ctx) => [
    { id: 'perfiles-single', ...ctx.get('perfiles', `select=*&id=eq.${U}`, { accept: 'objeto' }) },
    {
      id: 'proyectos',
      ...ctx.get('proyectos', `select=*&eliminado_en=is.null&order=creado_en.desc,id${pagina}`),
    },
    {
      id: 'tareas',
      ...ctx.get('tareas', `select=*&eliminado_en=is.null&order=creado_en.desc,id${pagina}`),
    },
    {
      id: 'partes-detalle',
      ...ctx.get('partes_detalle', `select=*&order=inicio_en.desc,id${pagina}`),
    },
    {
      id: 'configuraciones',
      ...ctx.get('configuraciones_semanales', `select=*&order=vigente_desde.desc,id${pagina}`),
    },
    {
      id: 'dias-configuracion',
      ...ctx.get(
        'dias_configuracion_semanal',
        `select=*&order=configuracion_id,dia_semana${pagina}`,
      ),
    },
    { id: 'jornadas', ...ctx.get('jornadas', `select=*&order=fecha.desc,id${pagina}`) },
    {
      id: 'fichajes-detalle',
      ...ctx.get('fichajes_detalle', `select=*&order=inicio_en.desc,id${pagina}`),
    },
    { id: 'ausencias', ...ctx.get('ausencias', `select=*&order=inicio,id${pagina}`) },
    {
      id: 'notas-detalle',
      ...ctx.get(
        'notas_detalle',
        `select=*&usuario_id=eq.${U}&order=actualizado_en.desc,id${pagina}`,
      ),
    },
    { id: 'descansos', ...ctx.get('descansos', `select=*&order=inicio_en,id${pagina}`) },
    { id: 'boveda-vacia-maybesingle', ...ctx.get('bovedas', `select=*&usuario_id=eq.${U}`) },
    {
      id: 'nota-maybesingle-existe',
      ...ctx.get('notas_detalle', `select=*&usuario_id=eq.${U}&id=eq.${ID.n1}`),
    },
    {
      id: 'nota-maybesingle-no-existe',
      ...ctx.get('notas_detalle', `select=*&usuario_id=eq.${U}&id=eq.${ctx.uuid(0xfff)}`),
    },
    {
      id: 'credenciales-detalle-vacio',
      ...ctx.get('credenciales_detalle', `select=*&usuario_id=eq.${U}&order=creado_en,id${pagina}`),
    },
    {
      id: 'credencial-maybesingle-no-existe',
      ...ctx.get('credenciales', `select=*&usuario_id=eq.${U}&id=eq.${ctx.uuid(0xffe)}`),
    },
  ],
};
