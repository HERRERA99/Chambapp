// Contexto que reciben los escenarios: acceso al servidor bajo prueba, estado limpio,
// siembra por la API o por importación y, solo contra Docker, SQL de apoyo.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { peticion } from './http.mjs';
import { recogerMarcas } from './normalizar.mjs';
import { USUARIO, copia, copiaVacia, uuid } from './copia.mjs';

export const RAIZ = join(import.meta.dirname, '..', '..', '..');
const ID_EXTENSION_CHROME = 'bpaahhebkaiaihnkjhgnkojhagpaepoc';
const ID_EXTENSION_FIREFOX = '12345678-1234-4234-8234-123456789abc';
/** Generación que nunca es la vigente (la vigente es siempre un uuid v4 aleatorio). */
export const GENERACION_VIEJA = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

let rpcParaAccion;
export async function rpcDeAccion(accion) {
  rpcParaAccion ??= (
    await import(pathToFileURL(join(RAIZ, 'src/lib/supabase/commandValidation.ts')).href)
  ).rpcForAction;
  return rpcParaAccion(accion);
}

export class ErrorDeSemilla extends Error {}

export class Contexto {
  /**
   * @param {{base:string, docker?:{contenedor:string}}} destino
   */
  constructor(destino) {
    this.base = destino.base;
    /** Cómo se cargan las semillas: { tipo: 'docker-import' } o { tipo: 'cli', ruta, datos }. */
    this.cargador = destino.cargador ?? { tipo: 'docker-import' };
    this.docker = destino.docker ?? null;
    this.usuario = USUARIO;
    this.generacion = null;
    this.uuid = uuid;
    this.copia = copia;
    this.copiaVacia = copiaVacia;
    /** Lugar libre para que los pasos de un escenario se pasen datos. */
    this.datos = {};
    this.marcasEnviadas = new Set();
  }

  get puerto() {
    return new URL(this.base).port;
  }
  get origenApp() {
    return this.base;
  }

  origen(nombre) {
    switch (nombre) {
      case 'app':
        return this.origenApp;
      case 'localhost':
        return `http://localhost:${this.puerto}`;
      case 'chrome':
        return `chrome-extension://${ID_EXTENSION_CHROME}`;
      case 'chrome-otra':
        return 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      case 'firefox':
        return `moz-extension://${ID_EXTENSION_FIREFOX}`;
      case 'web':
        return 'https://evil.example';
      case 'nula':
        return 'null';
      case 'ninguno':
      case undefined:
        return undefined;
      default:
        return nombre;
    }
  }

  host(nombre) {
    if (nombre === undefined || nombre === 'ok') return `127.0.0.1:${this.puerto}`;
    if (nombre === 'localhost') return `localhost:${this.puerto}`;
    if (nombre === 'ajeno') return 'evil.example';
    if (nombre === 'puerto-ajeno') return '127.0.0.1:9999';
    if (nombre === 'sin-puerto') return '127.0.0.1';
    return nombre;
  }

  /** Cabeceras HTTP de una petición descrita por un escenario. */
  cabeceras(spec) {
    const ruta = spec.ruta ?? '';
    const c = {};
    c.Host = this.host(spec.host);
    const origen = this.origen(
      spec.origen === undefined && ruta.startsWith('/rest/') ? 'app' : spec.origen,
    );
    if (origen !== undefined) c.Origin = origen;
    if (spec.cuerpo !== undefined || spec.cuerpoCrudo !== undefined)
      c['Content-Type'] = spec.tipoContenido ?? 'application/json';
    if (spec.accept === 'objeto') c.Accept = 'application/vnd.pgrst.object+json';
    else if (spec.accept) c.Accept = spec.accept;
    if (spec.generacion === true) c['X-Chambapp-Generacion'] = this.generacion;
    else if (typeof spec.generacion === 'string') c['X-Chambapp-Generacion'] = spec.generacion;
    // Lo que añade la app y nginx vacía.
    if (ruta.startsWith('/rest/') && spec.relleno !== false) {
      c.apikey = 'sb_publishable_relleno';
      c.Authorization = 'Bearer sb_publishable_relleno';
    }
    Object.assign(c, spec.cabeceras ?? {});
    return c;
  }

  cuerpoDe(spec) {
    if (spec.cuerpoCrudo !== undefined) return spec.cuerpoCrudo;
    if (spec.cuerpo !== undefined) return JSON.stringify(spec.cuerpo);
    return undefined;
  }

  /** Ejecuta una petición descrita por un escenario y devuelve la respuesta cruda. */
  async ejecutar(spec) {
    // Lo que el escenario envía (rutas y cuerpos) se conserva literal al volver en las respuestas.
    if (!spec.eco) {
      recogerMarcas(spec.ruta, this.marcasEnviadas);
      recogerMarcas(spec.cuerpo ?? spec.cuerpoCrudo, this.marcasEnviadas);
    }
    const r = await peticion(this.base, {
      metodo: spec.metodo ?? 'GET',
      ruta: spec.ruta,
      cabeceras: this.cabeceras(spec),
      cuerpo: this.cuerpoDe(spec),
    });
    let cuerpo = null;
    if (r.texto) {
      try {
        cuerpo = JSON.parse(r.texto);
      } catch {
        cuerpo = null;
      }
    }
    return { ...r, cuerpo };
  }

  // ---- Descripciones de petición (no ejecutan nada) ------------------------------------

  /** GET de una tabla/vista: ctx.get('proyectos', 'select=*&order=creado_en.desc,id', {…}). */
  get(tabla, consulta = 'select=*', extra = {}) {
    // Por defecto la consulta se codifica como lo hace supabase-js (URLSearchParams: `*` -> %2A,
    // `,` -> %2C, `:` -> %3A, `+` -> %2B). Con {crudo: true} se envía tal cual (como el MCP).
    // En el texto de la consulta hay que escribir `+` como %2B.
    const q = extra.crudo ? consulta : new URLSearchParams(consulta).toString();
    return { metodo: 'GET', ruta: `/rest/v1/${tabla}${q ? `?${q}` : ''}`, ...extra };
  }

  /** POST /rpc/<nombre> con argumentos con nombre. La generación vigente va por defecto. */
  rpc(nombre, args = {}, extra = {}) {
    return {
      metodo: 'POST',
      ruta: `/rest/v1/rpc/${nombre}`,
      cuerpo: args,
      generacion: true,
      ...extra,
    };
  }

  /** Como la app: la RPC se elige con rpcForAction (dependiente de await, por eso es async). */
  async accion(accion, datos = {}, extra = {}) {
    return this.rpc(await rpcDeAccion(accion), { p_accion: accion, p_datos: datos }, extra);
  }

  /** Petición JSON-RPC a /mcp (Streamable HTTP, respuesta JSON, sin Origin). */
  mcp(metodo, params, extra = {}) {
    return {
      metodo: 'POST',
      ruta: '/mcp',
      accept: 'application/json, text/event-stream',
      cuerpo: {
        jsonrpc: '2.0',
        id: 1,
        method: metodo,
        ...(params === undefined ? {} : { params }),
      },
      mcp: true,
      ...extra,
    };
  }

  mcpHerramienta(nombre, argumentos = {}, extra = {}) {
    return this.mcp('tools/call', { name: nombre, arguments: argumentos }, extra);
  }

  // ---- Ejecución inmediata para sembrar -------------------------------------------------

  /** Ejecuta una acción y exige 2xx (para semillas). Devuelve el cuerpo. */
  async operar(accion, datos = {}, extra = {}) {
    const r = await this.ejecutar(await this.accion(accion, datos, extra));
    if (r.estado >= 300)
      throw new ErrorDeSemilla(`${accion} -> ${r.estado} ${r.texto.slice(0, 300)}`);
    return r.cuerpo;
  }

  async leer(tabla, consulta = 'select=*') {
    const r = await this.ejecutar(this.get(tabla, consulta));
    if (r.estado >= 300) throw new ErrorDeSemilla(`GET ${tabla} -> ${r.estado} ${r.texto}`);
    return r.cuerpo;
  }

  async estado() {
    const r = await this.ejecutar(this.rpc('chambapp_copia_estado', {}, { generacion: false }));
    if (r.estado !== 200)
      throw new ErrorDeSemilla(`chambapp_copia_estado -> ${r.estado} ${r.texto}`);
    this.generacion = r.cuerpo.generacion;
    return r.cuerpo;
  }

  async exportar() {
    const r = await this.ejecutar(this.rpc('chambapp_copia_exportar', {}, { generacion: false }));
    if (r.estado !== 200) throw new ErrorDeSemilla(`exportar -> ${r.estado} ${r.texto}`);
    return r.cuerpo;
  }

  /** Reemplaza todos los datos por la copia dada y adopta la nueva generación. */
  async importar(datos = copiaVacia()) {
    const r = await this.ejecutarImportar(datos);
    this.generacion = r.generacion;
    return r;
  }

  async ejecutarImportar(datos) {
    await this.estado();
    const r = await this.ejecutar(
      this.rpc(
        'chambapp_copia_importar',
        { p_datos: { generacion_esperada: this.generacion, datos } },
        { generacion: false },
      ),
    );
    if (r.estado !== 200)
      throw new ErrorDeSemilla(`importar -> ${r.estado} ${r.texto.slice(0, 400)}`);
    return r.cuerpo;
  }

  /**
   * Carga una semilla DECLARATIVA (copia chambapp-servidor-datos v1) sin usar la API de comandos:
   *  - docker-import: con chambapp_copia_importar (la API pública, que Docker sí tiene);
   *  - cli:<ruta>: `<ruta> fixture cargar <fichero.json> --datos <dir>` (cargador solo de pruebas
   *    del binario Rust, fuera de la API HTTP). Después se vuelve a leer la generación.
   */
  async cargar(datos = copiaVacia()) {
    // Lo que escribe la semilla es del escenario: se conserva literal en las capturas.
    recogerMarcas(datos, this.marcasEnviadas);
    if (this.cargador.tipo === 'docker-import') {
      const r = await this.ejecutarImportar(datos);
      this.generacion = r.generacion;
      return r;
    }
    const dir = mkdtempSync(join(tmpdir(), 'chambapp-fixture-'));
    const fichero = join(dir, 'semilla.json');
    try {
      writeFileSync(fichero, JSON.stringify(datos));
      execFileSync(
        this.cargador.ruta,
        ['fixture', 'cargar', fichero, '--datos', this.cargador.datos],
        {
          stdio: ['ignore', 'inherit', 'inherit'],
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return this.estado();
  }

  /** Estado limpio: la copia vacía de referencia (un perfil con valores fijos). */
  async limpiar() {
    return this.cargar(copiaVacia());
  }

  /** Siembra declarativa: filas con identificadores fijos, por tabla. */
  async sembrar(tablas) {
    return this.cargar(copia(tablas));
  }

  /** SQL de apoyo contra el contenedor db de la pila e2e. Solo existe contra Docker. */
  sql(texto) {
    if (!this.docker)
      throw new ErrorDeSemilla(
        'Este escenario necesita SQL y solo puede ejecutarse contra Docker.',
      );
    return execFileSync(
      'docker',
      [
        'exec',
        '-i',
        this.docker.contenedor,
        'psql',
        '-U',
        'postgres',
        '-d',
        'chambapp',
        '-v',
        'ON_ERROR_STOP=1',
        '-At',
        '-q',
      ],
      { input: texto, encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } },
    ).trim();
  }

  nuevoUuid() {
    return randomUUID();
  }
}
