import { base, ID } from '../lib/base.mjs';

// Consultas de la extensión (anexo §1.2). Origen: la extensión de Chrome (id fijo) y, para
// reminders, la de Firefox. `select=*` sin `order` no tiene orden definido: se compara ordenado.
const U = '00000000-0000-4000-8000-000000000001';
const ext = { origen: 'chrome' };

export default {
  nombre: 'a02-extension-lecturas',
  categoria: 'a',
  descripcion: 'Cada lectura REST de la extensión del navegador sobre la semilla base.',
  semilla: () => base(),
  peticiones: (ctx) => {
    const g = (id, tabla, q, extra = {}) => ({ id, ...ctx.get(tabla, q, { ...ext, ...extra }) });
    return [
      g('perfil-preferencias-maybesingle', 'perfiles', `select=preferencias&id=eq.${U}`),
      g(
        'proyectos-por-nombre',
        'proyectos',
        `select=*&usuario_id=eq.${U}&eliminado_en=is.null&order=nombre,id&offset=0&limit=1000`,
      ),
      g(
        'tareas-por-fecha',
        'tareas',
        `select=*&usuario_id=eq.${U}&eliminado_en=is.null&order=creado_en.desc,id&offset=0&limit=1000`,
      ),
      g(
        'partes-detalle-columnas',
        'partes_detalle',
        `select=${['id', 'usuario_id', 'version', 'tarea_id', 'fecha', 'fin_en', 'eliminado_en', 'imputacion_odoo_id', 'duracion_real_segundos', 'intervalo_redondeo_minutos'].join(', ')}&usuario_id=eq.${U}&id=in.(${[ID.h1, ID.h2, ID.h3, ID.h4].join(',')})`,
        { sinOrden: true },
      ),
      g(
        'tarea-por-id-maybesingle',
        'tareas',
        `select=id, usuario_id, proyecto_id, version, odoo_url, eliminado_en&usuario_id=eq.${U}&id=eq.${ID.t1}`,
      ),
      g(
        'proyecto-por-id-maybesingle',
        'proyectos',
        `select=id, eliminado_en&usuario_id=eq.${U}&id=eq.${ID.p3}`,
      ),
      g(
        'proyecto-inexistente-maybesingle',
        'proyectos',
        `select=id, eliminado_en&usuario_id=eq.${U}&id=eq.${ctx.uuid(0xfff)}`,
      ),
      g(
        'hera-fichajes-recientes',
        'fichajes',
        `select=id,version,inicio_en,fin_en&usuario_id=eq.${U}&eliminado_en=is.null&or=(fin_en.is.null,fin_en.gte.2026-05-30T08:00:00.000%2B00:00)&order=inicio_en.desc&limit=200`,
      ),
      g('hera-zona-horaria-single', 'perfiles', `select=zona_horaria&id=eq.${U}`, {
        accept: 'objeto',
      }),
      g(
        'hera-fichajes-rango',
        'fichajes',
        `select=id,version,inicio_en,fin_en&usuario_id=eq.${U}&eliminado_en=is.null&inicio_en=gte.2026-05-31T00:00:00.000%2B02:00&inicio_en=lt.2026-06-03T00:00:00.000%2B02:00&order=inicio_en,id&offset=0&limit=200`,
      ),
      // reminders.ts: sin paginar (dependen del tope de 1000 filas).
      g('reminders-perfil-single', 'perfiles', `select=*&id=eq.${U}`, {
        accept: 'objeto',
        origen: 'firefox',
      }),
      g('reminders-tareas', 'tareas', 'select=*&eliminado_en=is.null', {
        origen: 'firefox',
        sinOrden: true,
      }),
      g('reminders-partes', 'partes_detalle', 'select=*&fecha=gte.2026-05-25', {
        origen: 'firefox',
        sinOrden: true,
      }),
      g('reminders-configuraciones', 'configuraciones_semanales', 'select=*', {
        origen: 'firefox',
        sinOrden: true,
      }),
      g('reminders-dias', 'dias_configuracion_semanal', 'select=*', {
        origen: 'firefox',
        sinOrden: true,
      }),
      g('reminders-jornadas', 'jornadas', 'select=*&fecha=gte.2026-05-25', {
        origen: 'firefox',
        sinOrden: true,
      }),
      g('reminders-fichajes-detalle', 'fichajes_detalle', 'select=*&fecha=gte.2026-05-25', {
        origen: 'firefox',
        sinOrden: true,
      }),
      g('reminders-ausencias', 'ausencias', 'select=*', { origen: 'firefox', sinOrden: true }),
      g('reminders-descansos', 'descansos', 'select=*', { origen: 'firefox', sinOrden: true }),
      g('boveda-maybesingle-vacia', 'bovedas', `select=*&usuario_id=eq.${U}`),
      g(
        'credenciales-detalle',
        'credenciales_detalle',
        `select=*&usuario_id=eq.${U}&order=creado_en,id&offset=0&limit=1000`,
      ),
      g(
        'credencial-por-id',
        'credenciales',
        `select=*&usuario_id=eq.${U}&id=eq.${ctx.uuid(0xffe)}`,
      ),
      {
        id: 'rpc-estado',
        ...ctx.rpc('chambapp_copia_estado', {}, { origen: 'chrome', generacion: false }),
      },
    ];
  },
};
