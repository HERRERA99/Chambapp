import { base } from '../lib/base.mjs';

// Reglas de docker/web/default.conf.template: Host ajeno -> 403, Origin en /rest/ (vacío, la app,
// la extensión de Chrome con id fijo y cualquier moz-extension con uuid), Origin en /mcp (ningún
// origen de navegador). Todas las respuestas 403 llevan las cabeceras de seguridad.
export default {
  nombre: 'b01-nginx-host-origin',
  categoria: 'b',
  descripcion: 'Matriz Host x Origin sobre /, /rest/ y /mcp.',
  semilla: () => base(),
  peticiones: (ctx) => {
    const lista = [];
    const rest = (id, extra) => lista.push({ id, ...ctx.get('perfiles', 'select=nombre', extra) });
    for (const host of ['ok', 'localhost', 'ajeno', 'puerto-ajeno', 'sin-puerto'])
      rest(`rest-host-${host}`, { host, origen: 'ninguno' });
    for (const host of ['ok', 'ajeno'])
      lista.push({ id: `spa-host-${host}`, metodo: 'GET', ruta: '/', host, captura: 'estado' });
    for (const origen of [
      'ninguno',
      'app',
      'localhost',
      'chrome',
      'chrome-otra',
      'firefox',
      'moz-extension://no-es-un-uuid',
      'web',
      'nula',
      'http://127.0.0.1:9999',
      'file://',
    ])
      rest(`rest-origin-${origen.replace(/[^a-z0-9]+/gi, '-')}`, { origen });
    // POST (RPC) con Origin de web: el 403 llega antes que la generación o la base de datos.
    lista.push({
      id: 'rpc-origin-web',
      ...ctx.rpc(
        'chambapp_operar',
        { p_accion: 'consultar_cronometro', p_datos: {} },
        { origen: 'web' },
      ),
    });
    lista.push({
      id: 'rpc-host-ajeno',
      ...ctx.rpc('chambapp_copia_estado', {}, { host: 'ajeno', generacion: false }),
    });
    // /mcp: sin Origin pasa; cualquier http(s), *-extension o "null" -> 403; otro esquema pasa.
    for (const host of ['ok', 'localhost', 'ajeno'])
      lista.push({
        id: `mcp-host-${host}`,
        ...ctx.mcp('tools/list', {}, { host, captura: 'estado' }),
      });
    for (const origen of [
      'ninguno',
      'app',
      'localhost',
      'web',
      'chrome',
      'firefox',
      'nula',
      'file://',
      'HTTP://EVIL.EXAMPLE',
      'vscode-webview://abc',
    ])
      lista.push({
        id: `mcp-origin-${origen.replace(/[^a-z0-9]+/gi, '-')}`,
        ...ctx.mcp('tools/list', {}, { origen, captura: 'estado' }),
      });
    return lista;
  },
};
