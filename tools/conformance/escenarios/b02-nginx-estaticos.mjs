import assert from 'node:assert/strict';
import { base } from '../lib/base.mjs';

// Fallback SPA, /assets/, /downloads/ y métodos sobre rutas que no son la API. Los cuerpos HTML y
// binarios no se guardan (cambian con cada compilación): se comparan estado y cabeceras, y
// `comprobar` verifica lo que importa del contenido.
export default {
  nombre: 'b02-nginx-estaticos',
  categoria: 'b',
  descripcion: 'Cabeceras de seguridad y CSP, fallback SPA, /assets/, /downloads/ y rutas límite.',
  semilla: () => base(),
  peticiones: [
    { id: 'raiz', metodo: 'GET', ruta: '/', captura: 'estado' },
    { id: 'index-html', metodo: 'GET', ruta: '/index.html', captura: 'estado' },
    {
      id: 'spa-ruta-desconocida',
      metodo: 'GET',
      ruta: '/ajustes/perfil/profundo',
      captura: 'estado',
    },
    { id: 'spa-con-consulta', metodo: 'GET', ruta: '/semana?dia=2026-06-01', captura: 'estado' },
    { id: 'salud-no-existe-es-spa', metodo: 'GET', ruta: '/salud', captura: 'estado' },
    {
      id: 'assets-inexistente-404',
      metodo: 'GET',
      ruta: '/assets/no-existe-0000.js',
      captura: 'estado',
    },
    { id: 'assets-directorio-404', metodo: 'GET', ruta: '/assets/', captura: 'estado' },
    {
      id: 'downloads-extension-json',
      metodo: 'GET',
      ruta: '/downloads/extension.json',
      captura: 'estado',
    },
    {
      id: 'downloads-zip',
      metodo: 'GET',
      ruta: '/downloads/chambapp-extension.zip',
      captura: 'estado',
    },
    {
      id: 'downloads-xpi',
      metodo: 'GET',
      ruta: '/downloads/chambapp-extension-firefox.xpi',
      captura: 'estado',
    },
    {
      id: 'downloads-inexistente-404',
      metodo: 'GET',
      ruta: '/downloads/no-existe.zip',
      captura: 'estado',
    },
    { id: 'downloads-directorio-404', metodo: 'GET', ruta: '/downloads/', captura: 'estado' },
    { id: 'downloads-head', metodo: 'HEAD', ruta: '/downloads/extension.json', captura: 'estado' },
    { id: 'post-sobre-raiz', metodo: 'POST', ruta: '/', cuerpo: {}, captura: 'estado' },
    { id: 'post-sobre-spa', metodo: 'POST', ruta: '/ajustes', cuerpo: {}, captura: 'estado' },
    { id: 'rest-sin-barra-final-es-spa', metodo: 'GET', ruta: '/rest/v1', captura: 'estado' },
    { id: 'rest-otra-version-es-spa', metodo: 'GET', ruta: '/rest/v2/perfiles', captura: 'estado' },
    { id: 'mcp-get-405', metodo: 'GET', ruta: '/mcp', captura: 'completa' },
    { id: 'mcp-con-barra-es-spa', metodo: 'POST', ruta: '/mcp/', cuerpo: {}, captura: 'estado' },
    {
      id: 'mcp-json-invalido-400',
      captura: 'estado',
      metodo: 'POST',
      ruta: '/mcp',
      cuerpoCrudo: '{no es json',
      accept: 'application/json, text/event-stream',
    },
    {
      id: 'mcp-metodo-desconocido',
      ...{
        metodo: 'POST',
        ruta: '/mcp',
        accept: 'application/json, text/event-stream',
        cuerpo: { jsonrpc: '2.0', id: 1, method: 'no/existe' },
      },
    },
    {
      id: 'mcp-sin-accept-406',
      metodo: 'POST',
      ruta: '/mcp',
      cuerpo: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    },
    { id: 'mcp-delete-405', metodo: 'DELETE', ruta: '/mcp' },
  ],
  comprobar: (_ctx, res) => {
    const por = Object.fromEntries(res.map((x) => [x.id, x]));
    for (const id of ['raiz', 'index-html', 'spa-ruta-desconocida'])
      assert.match(por[id].texto, /<div id="root"/, `${id} sirve el index.html`);
    assert.match(por['spa-ruta-desconocida'].cabeceras['cache-control'] ?? '', /no-cache/);
    assert.equal(por['downloads-zip'].texto.slice(0, 2), 'PK');
    JSON.parse(por['downloads-extension-json'].texto);
    assert.match(por['assets-inexistente-404'].cabeceras['content-type'] ?? '', /text\/html/);
  },
};
