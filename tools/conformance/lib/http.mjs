// Cliente HTTP mínimo sobre node:http: permite fijar `Host` y `Origin` a mano (fetch no
// deja tocar `Host`), no sigue redirecciones y devuelve el cuerpo crudo.
import { request } from 'node:http';

/** Cabeceras de respuesta que forman parte del contrato (las demás, p. ej. Date, no). */
export const CABECERAS_RELEVANTES = [
  'content-type',
  'content-range',
  'cache-control',
  'allow',
  'location',
  'www-authenticate',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'content-security-policy',
  'access-control-allow-origin',
  'access-control-allow-credentials',
  'access-control-allow-headers',
  'access-control-allow-methods',
  'access-control-expose-headers',
  'access-control-max-age',
  'mcp-session-id',
];

/**
 * @param {string} base      p. ej. http://127.0.0.1:47890
 * @param {{metodo?:string, ruta:string, cabeceras?:Record<string,string>, cuerpo?:string|Buffer}} p
 * @returns {Promise<{estado:number, cabeceras:Record<string,string>, texto:string, ms:number}>}
 */
export function peticion(base, { metodo = 'GET', ruta, cabeceras = {}, cuerpo }) {
  const url = new URL(base);
  const inicio = Date.now();
  return new Promise((resolver, rechazar) => {
    const datos = cuerpo === undefined ? undefined : Buffer.from(cuerpo);
    const cab = { ...cabeceras };
    if (datos && !Object.keys(cab).some((k) => k.toLowerCase() === 'content-length')) {
      cab['Content-Length'] = String(datos.length);
    }
    const req = request(
      {
        host: url.hostname,
        port: url.port,
        path: ruta,
        method: metodo,
        headers: cab,
        agent: false,
        setHost: !Object.keys(cab).some((k) => k.toLowerCase() === 'host'),
      },
      (res) => {
        const trozos = [];
        res.on('data', (t) => trozos.push(t));
        res.on('end', () => {
          const salida = {};
          for (const nombre of CABECERAS_RELEVANTES) {
            const valor = res.headers[nombre];
            if (valor !== undefined)
              salida[nombre] = Array.isArray(valor) ? valor.join(', ') : valor;
          }
          resolver({
            estado: res.statusCode ?? 0,
            cabeceras: salida,
            texto: Buffer.concat(trozos).toString('utf8'),
            ms: Date.now() - inicio,
          });
        });
      },
    );
    req.setTimeout(180_000, () => req.destroy(new Error('timeout')));
    req.on('error', rechazar);
    if (datos) req.write(datos);
    req.end();
  });
}
