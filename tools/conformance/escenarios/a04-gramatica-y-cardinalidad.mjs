import { base, ID } from '../lib/base.mjs';

// Cardinalidad (single / maybeSingle), filtros de la gramática mínima, orden de nulos y todo lo
// que queda fuera de la gramática (anexo §1.4 y §3).
const U = '00000000-0000-4000-8000-000000000001';

export default {
  nombre: 'a04-gramatica-y-cardinalidad',
  categoria: 'a',
  descripcion:
    'single/maybeSingle, filtros, orden de nulos, consultas fuera de gramática y objetos inexistentes.',
  semilla: () => base(),
  peticiones: (ctx) => {
    const g = (id, tabla, q, extra = {}) => ({ id, ...ctx.get(tabla, q, extra) });
    return [
      g('single-una-fila', 'proyectos', `select=*&id=eq.${ID.p1}`, { accept: 'objeto' }),
      g('single-cero-filas-406', 'proyectos', `select=*&id=eq.${ctx.uuid(0xfff)}`, {
        accept: 'objeto',
      }),
      g('single-varias-filas-406', 'proyectos', 'select=*&eliminado_en=is.null', {
        accept: 'objeto',
      }),
      g('maybesingle-cero-filas-200-array', 'proyectos', `select=*&id=eq.${ctx.uuid(0xfff)}`),
      g('maybesingle-una-fila-200-array', 'proyectos', `select=*&id=eq.${ID.p1}`),
      g('select-columnas-con-espacios', 'tareas', `select=id, titulo ,estado&id=eq.${ID.t1}`),
      g(
        'filtro-gte-lt-misma-columna',
        'partes_horas',
        'select=id,inicio_en&inicio_en=gte.2026-06-01T09:00:00%2B00:00&inicio_en=lt.2026-06-02T09:00:00%2B00:00&order=inicio_en',
      ),
      g(
        'filtro-in',
        'proyectos',
        `select=id,nombre&id=in.(${ID.p1},${ID.p2},${ctx.uuid(0xfff)})&order=nombre`,
      ),
      g(
        'filtro-or',
        'fichajes',
        'select=id&or=(fin_en.is.null,fin_en.gte.2026-06-02T00:00:00%2B00:00)&order=inicio_en',
      ),
      g(
        'filtro-is-null-y-no-nulos',
        'proyectos',
        'select=id,nombre,archivado_en&archivado_en=is.null&eliminado_en=is.null&order=nombre',
      ),
      // Postgres: asc -> NULLS LAST, desc -> NULLS FIRST.
      g(
        'orden-nulos-asc',
        'partes_horas',
        'select=id,imputacion_odoo_id&order=imputacion_odoo_id.asc,id',
      ),
      g(
        'orden-nulos-desc',
        'partes_horas',
        'select=id,imputacion_odoo_id&order=imputacion_odoo_id.desc,id',
      ),
      g('orden-fin-en-nulos', 'proyectos', 'select=id,archivado_en&order=archivado_en.asc,id'),
      g('limit-y-offset', 'proyectos', 'select=id,nombre&order=nombre&limit=2&offset=1'),
      g('offset-mas-alla-del-final', 'proyectos', 'select=id&order=id&limit=10&offset=50'),
      g('tabla-vacia-200', 'credenciales', 'select=*'),
      g('vista-numeric-duraciones', 'partes_detalle', 'select=id,duracion_real_segundos&order=id'),
      // Fuera de la gramática / objetos que no existen.
      g('fuera-gramatica-columna-inexistente', 'proyectos', 'select=*&columna_que_no_existe=eq.1'),
      g('fuera-gramatica-operador-like', 'proyectos', 'select=*&nombre=like.*A*'),
      g('fuera-gramatica-embebida', 'tareas', 'select=*,proyectos(*)&order=id'),
      g('fuera-gramatica-order-invalido', 'proyectos', 'select=*&order=nombre.sideways'),
      g('fuera-gramatica-limit-no-numerico', 'proyectos', 'select=*&order=id&limit=abc'),
      g('fuera-gramatica-uuid-malformado', 'proyectos', 'select=*&id=eq.no-es-un-uuid'),
      g('tabla-inexistente-404', 'tabla_que_no_existe', 'select=*'),
      g('tabla-privada-no-expuesta', 'operaciones_fichajes', 'select=*'),
      g('instalacion-no-expuesta', 'instalacion', 'select=*'),
      { id: 'rpc-inexistente-404', ...ctx.rpc('funcion_que_no_existe', {}) },
      {
        id: 'rpc-argumentos-ajenos',
        ...ctx.rpc('chambapp_copia_estado', { p_otro: 1 }, { generacion: false }),
      },
      {
        id: 'rpc-cuerpo-no-json',
        ...ctx.rpc('chambapp_copia_estado', undefined, {
          cuerpoCrudo: 'no es json',
          generacion: false,
        }),
      },
      { id: 'rpc-get-sobre-funcion-con-efectos', ...ctx.get('rpc/chambapp_copia_estado', '') },
      {
        id: 'rpc-metodo-put-405',
        metodo: 'PUT',
        ruta: '/rest/v1/rpc/chambapp_copia_estado',
        cuerpo: {},
      },
      // Escrituras REST sobre tablas (D10): ver también e90 para ausencias.
      {
        id: 'post-sobre-proyectos',
        metodo: 'POST',
        ruta: '/rest/v1/proyectos',
        cuerpo: { usuario_id: U, nombre: 'x' },
        generacion: true,
      },
      {
        id: 'patch-sobre-proyectos',
        metodo: 'PATCH',
        ruta: `/rest/v1/proyectos?id=eq.${ID.p1}`,
        cuerpo: { nombre: 'x' },
        generacion: true,
      },
      {
        id: 'delete-sobre-proyectos',
        metodo: 'DELETE',
        ruta: `/rest/v1/proyectos?id=eq.${ID.p1}`,
        generacion: true,
      },
      g('proyectos-intactos-tras-escrituras', 'proyectos', 'select=id,nombre,version&order=nombre'),
      {
        id: 'options-preflight',
        metodo: 'OPTIONS',
        ruta: '/rest/v1/proyectos',
        cabeceras: { 'Access-Control-Request-Method': 'GET' },
        origen: 'app',
      },
      { id: 'head-proyectos', metodo: 'HEAD', ruta: '/rest/v1/proyectos?select=id', origen: 'app' },
      { id: 'raiz-rest-openapi-deshabilitado', metodo: 'GET', ruta: '/rest/v1/', origen: 'app' },
    ];
  },
};
