#!/usr/bin/env node
// Ejecutor de conformidad HTTP de Chambapp (PLAN-16, hito 0b).
//
//   node tools/conformance/run.mjs --contra docker            compara con capturas/
//   node tools/conformance/run.mjs --contra docker --grabar   regraba capturas/ con lo que responde Docker
//   node tools/conformance/run.mjs --contra url=http://127.0.0.1:47891   cualquier servidor (p. ej. el de Rust)
//
// Otras opciones: --escenario <texto> (solo los que contengan el texto), --categoria <a-f>,
// --listar, --bajar (con docker: tira la pila al terminar), --verbose,
// --cargador docker-import|cli:<ruta>  cómo se cargan las semillas declarativas (por defecto
//     docker-import; con cli:<binario> se ejecuta `<binario> fixture cargar <fichero> --datos <dir>`),
// --datos <dir>  directorio de datos del servidor para el cargador cli,
// --contra rust:<binario>  el ejecutor gestiona el proceso: por escenario crea un directorio
//     temporal, `<binario> fixture cargar <semilla> --datos <dir>`, arranca `<binario> --datos <dir>
//     --puerto <libre> --dist <dist>`, lanza las peticiones, para el servidor y borra el directorio.
// --dist <dir>  directorio con la web compilada para el servidor Rust (por defecto ./dist),
// --sin <lista>  capacidades que el servidor aún no tiene: comandos, importar, sql (se omiten los
//     escenarios que las requieran; contra docker no se omite nada).
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Contexto, RAIZ } from './lib/contexto.mjs';
import { diferencias } from './lib/diff.mjs';
import { Normalizador, jsonEstable } from './lib/normalizar.mjs';
import { ordenarExportacion } from './lib/canonico.mjs';
import { USUARIO, copia, copiaVacia, filas, uuid } from './lib/copia.mjs';
import { recogerMarcas } from './lib/normalizar.mjs';

const AQUI = import.meta.dirname;
const DIR_CAPTURAS = join(AQUI, 'capturas');
const DIR_ESCENARIOS = join(AQUI, 'escenarios');

function leerArgumentos(argv) {
  const a = {
    contra: null,
    grabar: false,
    cargador: null,
    datos: null,
    dist: null,
    sin: [],
    bajar: false,
    listar: false,
    verbose: false,
    filtro: null,
    categoria: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const x = argv[i];
    if (x === '--contra') a.contra = argv[++i];
    else if (x.startsWith('--contra=')) a.contra = x.slice(9);
    else if (x === '--grabar') a.grabar = true;
    else if (x === '--cargador') a.cargador = argv[++i];
    else if (x === '--datos') a.datos = argv[++i];
    else if (x === '--dist') a.dist = argv[++i];
    else if (x === '--sin') a.sin = argv[++i].split(',').filter(Boolean);
    else if (x === '--bajar') a.bajar = true;
    else if (x === '--listar') a.listar = true;
    else if (x === '--verbose') a.verbose = true;
    else if (x === '--escenario') a.filtro = argv[++i];
    else if (x === '--categoria') a.categoria = argv[++i];
    else throw new Error(`Opción desconocida: ${x}`);
  }
  if (!a.contra && !a.listar)
    throw new Error(
      'Uso: node tools/conformance/run.mjs --contra docker|url=<http://127.0.0.1:NNNN> [--grabar]',
    );
  return a;
}

async function responde(base) {
  try {
    const r = await fetch(`${base}/rest/v1/rpc/chambapp_copia_estado`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: '{}',
      signal: AbortSignal.timeout(5000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

async function prepararDestino(args) {
  if (args.contra === 'docker') {
    const stack = await import(pathToFileURL(join(RAIZ, 'tools/e2e/stack.mjs')).href);
    // Misma salvaguarda que la pila e2e: nunca el 47800 ni un volumen que no sea de e2e.
    stack.assertSafe(stack.E2E_PORT, stack.E2E_VOLUME);
    if (!(await responde(stack.E2E_BASE_URL))) {
      console.log(
        `La pila e2e no responde en ${stack.E2E_BASE_URL}: arrancándola (puede tardar)...`,
      );
      execFileSync(process.execPath, [join(RAIZ, 'tools/e2e/stack.mjs'), 'up'], {
        stdio: 'inherit',
      });
    }
    return {
      base: stack.E2E_BASE_URL,
      cargador: { tipo: 'docker-import' },
      docker: { contenedor: `${stack.E2E_PROJECT}-db-1` },
      bajar: () =>
        execFileSync(process.execPath, [join(RAIZ, 'tools/e2e/stack.mjs'), 'down'], {
          stdio: 'inherit',
        }),
    };
  }
  if (args.contra.startsWith('url=')) {
    const base = args.contra.slice(4).replace(/\/$/, '');
    const url = new URL(base);
    if (url.port === '47800')
      throw new Error('El puerto 47800 es el de la instalación real: no se usa.');
    if (!(await responde(base))) throw new Error(`No hay servidor Chambapp en ${base}.`);
    let cargador = { tipo: 'docker-import' };
    if (args.cargador?.startsWith('cli:')) {
      if (!args.datos)
        throw new Error(
          '--cargador cli:<ruta> necesita --datos <directorio de datos del servidor>.',
        );
      cargador = { tipo: 'cli', ruta: args.cargador.slice(4), datos: args.datos };
    } else if (args.cargador && args.cargador !== 'docker-import')
      throw new Error('--cargador admite docker-import o cli:<ruta>.');
    return { base, cargador, docker: null, bajar: () => {} };
  }
  if (args.contra.startsWith('rust:')) {
    const binario = resolve(args.contra.slice(5));
    if (!existsSync(binario)) throw new Error(`No existe el binario ${binario}.`);
    return {
      base: 'http://127.0.0.1:0',
      cargador: { tipo: 'proceso' },
      docker: null,
      rust: { binario, dist: resolve(args.dist ?? join(RAIZ, 'dist')) },
      bajar: () => {},
    };
  }
  throw new Error('--contra admite «docker», «url=<base>» o «rust:<binario>».');
}

async function cargarEscenarios(args) {
  const lista = [];
  for (const archivo of readdirSync(DIR_ESCENARIOS)
    .filter((f) => f.endsWith('.mjs'))
    .sort()) {
    const modulo = await import(pathToFileURL(join(DIR_ESCENARIOS, archivo)).href);
    const def = modulo.default;
    for (const e of Array.isArray(def) ? def : [def]) lista.push({ ...e, archivo });
  }
  const nombres = new Set();
  for (const e of lista) {
    if (!e.nombre || !/^[a-z0-9][a-z0-9-]*$/.test(e.nombre))
      throw new Error(`${e.archivo}: nombre de escenario no válido (${e.nombre}).`);
    if (nombres.has(e.nombre)) throw new Error(`Nombre de escenario repetido: ${e.nombre}`);
    nombres.add(e.nombre);
  }
  return lista.filter(
    (e) =>
      (!args.filtro || e.nombre.includes(args.filtro)) &&
      (!args.categoria || e.categoria === args.categoria),
  );
}

const RESUMEN_HTML = /<title>([^<]*)<\/title>/i;

/** Cuerpo de respuesta tal como se guarda en la captura. */
function cuerpoCapturado(r, spec, norm) {
  if (spec.captura === 'estado') return undefined;
  let cuerpo = r.cuerpo;
  if (cuerpo === null) {
    if (!r.texto) return null;
    const titulo = RESUMEN_HTML.exec(r.texto)?.[1];
    return { texto: titulo ? `<title>${titulo}</title>` : r.texto.slice(0, 300) };
  }
  if (spec.mcp && cuerpo?.result?.content) {
    cuerpo = {
      ...cuerpo,
      result: {
        ...cuerpo.result,
        content: cuerpo.result.content.map((c) => {
          if (c.type !== 'text') return c;
          try {
            return { ...c, text: undefined, json: JSON.parse(c.text) };
          } catch {
            return c;
          }
        }),
      },
    };
  }
  if (spec.sinOrden && Array.isArray(cuerpo))
    cuerpo = [...cuerpo].sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
  if (spec.canon === 'exportacion') cuerpo = ordenarExportacion(cuerpo);
  if (spec.captura === 'resumen' && Array.isArray(cuerpo)) {
    cuerpo = {
      filas: cuerpo.length,
      campos: cuerpo[0] ? Object.keys(cuerpo[0]).sort() : [],
      primera: cuerpo[0] ?? null,
      ultima: cuerpo.at(-1) ?? null,
      ids: cuerpo.map((f) => f.id ?? null),
    };
  }
  return norm.valor(cuerpo, { respuesta: spec.formatoTs !== false && !spec.mcp });
}

function cabecerasPeticion(ctx, spec) {
  const h = ctx.cabeceras(spec);
  const salida = {};
  for (const [k, v] of Object.entries(h)) {
    const clave = k.toLowerCase();
    if (['apikey', 'authorization'].includes(clave)) continue;
    salida[clave] = v;
  }
  return salida;
}

const puertoLibre = () =>
  new Promise((ok, mal) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => ok(port));
    });
    srv.on('error', mal);
  });

/**
 * Con --contra rust:<binario> el servidor no se comparte entre escenarios: cada uno tiene su
 * directorio de datos y su proceso (el cargador de fixtures necesita el cerrojo exclusivo del
 * directorio, así que no puede actuar sobre un servidor en marcha).
 */
async function abrirRust(ctx, destino, datos) {
  const { binario, dist } = destino.rust;
  const dir = mkdtempSync(join(tmpdir(), 'chambapp-rust-'));
  const fichero = join(dir, 'semilla.json');
  const datosDir = join(dir, 'datos');
  mkdirSync(datosDir);
  writeFileSync(fichero, JSON.stringify(datos));
  recogerMarcas(datos, ctx.marcasEnviadas);
  let proceso;
  const cerrar = async () => {
    if (proceso && proceso.exitCode === null) {
      proceso.kill();
      await new Promise((ok) => proceso.once('exit', ok));
    }
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    execFileSync(binario, ['fixture', 'cargar', fichero, '--datos', datosDir], {
      stdio: 'inherit',
    });
    const puerto = await puertoLibre();
    proceso = spawn(binario, ['--datos', datosDir, '--puerto', String(puerto), '--dist', dist], {
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    ctx.base = `http://127.0.0.1:${puerto}`;
    for (let i = 0; i < 100 && !(await responde(ctx.base)); i += 1) {
      if (proceso.exitCode !== null) throw new Error('El servidor Rust terminó al arrancar.');
      await new Promise((ok) => setTimeout(ok, 100));
    }
    await ctx.estado();
  } catch (e) {
    await cerrar();
    throw e;
  }
  return { cerrar };
}

/** Ejecuta un escenario y devuelve su captura normalizada y los resultados crudos. */
async function ejecutarEscenario(ctx, esc, destino) {
  ctx.marcasEnviadas = new Set();
  const semilla = !esc.semilla
    ? null
    : typeof esc.semilla === 'function'
      ? esc.semilla({ copia, filas, uuid, USUARIO })
      : esc.semilla;
  let sesion = null;
  if (destino.rust) sesion = await abrirRust(ctx, destino, semilla ?? copiaVacia());
  try {
    return await cuerpoEscenario(ctx, esc, semilla, !destino.rust);
  } finally {
    // Deshace lo que el escenario sembró fuera de la API (p. ej. un segundo usuario por SQL).
    if (esc.finalizar)
      await Promise.resolve(esc.finalizar(ctx)).catch((e) =>
        console.log(`aviso: finalizar de ${esc.nombre} falló: ${e.message}`),
      );
    await sesion?.cerrar();
    if (esc.pesado && destino.docker) await reiniciarApi(destino);
  }
}

// El contenedor de PostgREST tiene 64 MiB: tras escenarios con cuerpos o lecturas enormes queda al límite,
// va lento y el MCP llega a perder conexiones. Se reinicia para que el siguiente escenario parta limpio.
async function reiniciarApi(destino) {
  const api = destino.docker.contenedor.replace(/-db-1$/, '-api-1');
  execFileSync('docker', ['restart', api], { stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    if (await responde(destino.base)) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function cuerpoEscenario(ctx, esc, semilla, cargarSemilla) {
  if (cargarSemilla) await ctx.limpiar();
  // 1. Semilla DECLARATIVA (datos, sin API de comandos): copia chambapp-servidor-datos v1 o una
  //    función de ayudas que la devuelve.
  if (semilla && cargarSemilla) await ctx.cargar(semilla);
  const norm = new Normalizador();
  norm.enviadas = ctx.marcasEnviadas;
  norm.mascaras.push([new RegExp(`:${ctx.puerto}\\b`, 'g'), ':<puerto>'], ...(esc.mascaras ?? []));
  // 2. Preparación por la API pública (comandos, importar, SQL): solo escenarios que lo declaran.
  if (esc.preparar) await esc.preparar(ctx);

  let elementos = typeof esc.peticiones === 'function' ? await esc.peticiones(ctx) : esc.peticiones;
  const registros = [];
  const crudos = [];
  const usados = new Set();
  const cola = [...elementos];
  while (cola.length) {
    let elem = cola.shift();
    if (typeof elem === 'function') {
      elem = await elem(ctx, crudos);
      if (!elem) continue;
      if (Array.isArray(elem)) {
        cola.unshift(...elem);
        continue;
      }
    }
    elem = await elem;
    if (elem.paso) {
      // Un paso sin HTTP propio. Si devuelve { registrar: { id, valor } } se guarda en la captura como
      // registro sintético (resultados de carreras, comprobaciones de invariantes...).
      const salida = await elem.paso(ctx, crudos);
      if (salida?.registrar) {
        if (usados.has(salida.registrar.id)) throw new Error(`id repetido: ${salida.registrar.id}`);
        usados.add(salida.registrar.id);
        registros.push({
          id: salida.registrar.id,
          sintetico: norm.valor(salida.registrar.valor, { respuesta: false }),
        });
      }
      continue;
    }
    const spec = elem;
    if (!spec.id) throw new Error(`${esc.nombre}: petición sin id (${spec.ruta})`);
    if (usados.has(spec.id)) throw new Error(`${esc.nombre}: id de petición repetido: ${spec.id}`);
    usados.add(spec.id);
    const r = await ctx.ejecutar(spec);
    crudos.push({ id: spec.id, spec, ...r });
    const peticion = {
      metodo: spec.metodo ?? 'GET',
      ruta: norm.cadena(spec.ruta, { respuesta: false }),
      cabeceras: norm.valor(cabecerasPeticion(ctx, spec), { respuesta: false }),
    };
    const cuerpoPeticion = spec.cuerpo ?? spec.cuerpoCrudo;
    if (cuerpoPeticion !== undefined) {
      peticion.cuerpo =
        typeof cuerpoPeticion === 'string'
          ? norm.cadena(
              cuerpoPeticion.length > 400 ? `${cuerpoPeticion.slice(0, 400)}...` : cuerpoPeticion,
              { respuesta: false },
            )
          : spec.captura === 'resumen' ||
              spec.cuerpoResumido ||
              JSON.stringify(cuerpoPeticion).length > 20000
            ? {
                resumen: `${JSON.stringify(cuerpoPeticion).replace(/\.\d+(?=[+Z])/g, '').length} bytes`,
              }
            : norm.valor(cuerpoPeticion, { respuesta: false });
    }
    const base = norm.mascaras;
    norm.mascaras = [...base, ...(spec.mascaras ?? [])];
    const respuesta = {
      estado: r.estado,
      cabeceras: norm.valor(r.cabeceras, { respuesta: false }),
    };
    const cuerpo = cuerpoCapturado(r, spec, norm);
    if (cuerpo !== undefined) respuesta.cuerpo = cuerpo;
    norm.mascaras = base;
    registros.push({ id: spec.id, nota: spec.nota, peticion, respuesta });
  }
  if (norm.formatoMalo.length)
    throw new Error(
      `Marcas de tiempo con un formato que no es el de PostgREST: ${[...new Set(norm.formatoMalo)].slice(0, 5).join(', ')}`,
    );
  if (esc.comprobar) await esc.comprobar(ctx, crudos);
  return {
    version: 1,
    escenario: esc.nombre,
    categoria: esc.categoria,
    descripcion: esc.descripcion,
    peticiones: registros,
  };
}

async function main() {
  const args = leerArgumentos(process.argv.slice(2));
  const escenarios = await cargarEscenarios(args);
  if (args.listar) {
    for (const e of escenarios)
      console.log(
        `${e.categoria}  ${e.nombre}${e.requiere?.length ? `  [${e.requiere.join(',')}]` : ''}`,
      );
    console.log(`${escenarios.length} escenarios`);
    return 0;
  }
  const destino = await prepararDestino(args);
  const ctx = new Contexto(destino);
  mkdirSync(DIR_CAPTURAS, { recursive: true });
  let fallos = 0;
  let omitidos = 0;
  let peticiones = 0;
  const inicio = Date.now();
  try {
    if (destino.docker) await reiniciarApi(destino);
    for (const esc of escenarios) {
      const faltan = (esc.requiere ?? []).filter(
        (r) => (r === 'sql' && !destino.docker) || args.sin.includes(r),
      );
      if (faltan.length) {
        omitidos += 1;
        console.log(`OMITIDO  ${esc.nombre} (necesita: ${faltan.join(', ')})`);
        continue;
      }
      let captura;
      try {
        captura = await ejecutarEscenario(ctx, esc, destino);
      } catch (error) {
        fallos += 1;
        console.log(
          `ERROR    ${esc.nombre}\n         ${String(error.stack ?? error)
            .split('\n')
            .slice(0, 4)
            .join('\n         ')}`,
        );
        continue;
      }
      peticiones += captura.peticiones.length;
      const archivo = join(DIR_CAPTURAS, `${esc.nombre}.json`);
      const texto = jsonEstable(captura);
      if (args.grabar) {
        writeFileSync(archivo, texto);
        console.log(`GRABADO  ${esc.nombre} (${captura.peticiones.length} peticiones)`);
        continue;
      }
      if (!existsSync(archivo)) {
        fallos += 1;
        console.log(`FALTA    ${esc.nombre}: no hay captura (ejecuta con --grabar)`);
        continue;
      }
      const esperado = JSON.parse(readFileSync(archivo, 'utf8'));
      const actual = JSON.parse(texto);
      const lineas = [];
      const porId = new Map(actual.peticiones.map((p) => [p.id, p]));
      for (const p of esperado.peticiones) {
        const otra = porId.get(p.id);
        if (!otra) lineas.push(`[${p.id}] la petición ya no se hace`);
        else for (const d of diferencias(p, otra)) lineas.push(`[${p.id}] ${d}`);
        porId.delete(p.id);
      }
      for (const id of porId.keys()) lineas.push(`[${id}] petición nueva sin captura`);
      if (lineas.length) {
        fallos += 1;
        console.log(`DIFIERE  ${esc.nombre}`);
        for (const l of lineas.slice(0, args.verbose ? 400 : 25)) console.log(`         ${l}`);
        if (lineas.length > 25 && !args.verbose)
          console.log(`         ... ${lineas.length - 25} más (--verbose)`);
      } else if (args.verbose) console.log(`OK       ${esc.nombre}`);
    }
    if (!args.grabar && !args.filtro && !args.categoria) {
      const nombres = new Set(escenarios.map((e) => `${e.nombre}.json`));
      for (const f of readdirSync(DIR_CAPTURAS).filter(
        (x) => x.endsWith('.json') && !nombres.has(x),
      )) {
        fallos += 1;
        console.log(`HUÉRFANA capturas/${f}: no hay escenario con ese nombre`);
      }
    }
  } finally {
    if (args.bajar && destino.docker) destino.bajar();
  }
  const seg = ((Date.now() - inicio) / 1000).toFixed(1);
  console.log(
    `\n${args.grabar ? 'Grabados' : 'Comparados'} ${escenarios.length - omitidos} escenarios, ${peticiones} peticiones en ${seg} s` +
      `${omitidos ? `, ${omitidos} omitidos` : ''}: ${fallos ? `${fallos} CON PROBLEMAS` : '0 diferencias'}.`,
  );
  return fallos ? 1 : 0;
}

main().then(
  (codigo) => process.exit(codigo),
  (error) => {
    console.error(error.message);
    process.exit(2);
  },
);
