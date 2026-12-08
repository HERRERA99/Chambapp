// Cruza el inventario con las capturas y genera cobertura.md. Sale con 1 si algo del inventario no tiene
// escenario ni clasificación. Uso: node tools/conformance/cobertura.mjs [--comprobar]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  acciones,
  herramientasMcp,
  CONSULTAS,
  RPC_SUELTAS,
  CODIGOS,
  COPIA_RAZONES,
  ESTADOS,
  ESTADOS_EXTRA,
  RESTRICCIONES,
  codigosDelDocumento,
} from './inventario.mjs';

const AQUI = import.meta.dirname;
const DIR = join(AQUI, 'capturas');
const corto = (n) => n.split('-')[0];

const capturas = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')));

const consultas = new Map(); // id -> Set(escenario)
const acc = new Map();
const rpc = new Map();
const herr = new Map();
const codigos = new Map();
const estados = new Map(); // `${code}|${estado}`
const copiaRazones = new Map();
let mcpLista = new Set();
const anotar = (mapa, k, esc) => {
  if (!mapa.has(k)) mapa.set(k, new Set());
  mapa.get(k).add(corto(esc));
};

for (const c of capturas) {
  for (const p of c.peticiones) {
    const q = p.peticion;
    const r = p.respuesta;
    if (!q || !r) continue;
    const ok = r.estado >= 200 && r.estado < 300;
    const [ruta, query = ''] = q.ruta.split('?');
    const body = r.cuerpo;
    const origen = q.cabeceras?.origin ?? '';
    if (q.metodo === 'GET' && ruta.startsWith('/rest/v1/') && ok) {
      const tabla = ruta.slice('/rest/v1/'.length);
      const claves = new Set([...new URLSearchParams(query).keys()]);
      for (const cs of CONSULTAS) {
        if (cs.tabla !== tabla || !cs.claves.every((k) => claves.has(k))) continue;
        const esMcp = origen === '';
        if (cs.origen === 'mcp' ? !esMcp : esMcp) continue;
        if (
          cs.origen === 'extension' &&
          !/^(chrome|moz)-extension:/.test(origen) &&
          !origen.startsWith('http')
        )
          continue;
        anotar(consultas, cs.id, c.escenario);
      }
    }
    if (q.metodo === 'POST' && ruta.startsWith('/rest/v1/rpc/')) {
      const nombre = ruta.slice('/rest/v1/rpc/'.length);
      if (ok && RPC_SUELTAS.includes(nombre)) anotar(rpc, nombre, c.escenario);
      const a = q.cuerpo?.p_accion;
      if (ok && typeof a === 'string') anotar(acc, a, c.escenario);
    }
    if (ruta === '/mcp' && q.cuerpo) {
      const m = q.cuerpo.method;
      if (m === 'tools/list' && ok) mcpLista.add(corto(c.escenario));
      if (m === 'tools/call' && ok) {
        const n = q.cuerpo.params?.name;
        const err = body && typeof body === 'object' && body.result?.isError;
        if (!err) anotar(herr, n, c.escenario);
      }
    }
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      if (typeof body.code === 'string') {
        anotar(estados, `${body.code}|${r.estado}`, c.escenario);
        const msg = String(body.message ?? '');
        if (body.code === 'P0001' || body.code === 'PT409' || /^[A-Z_]+$/.test(msg)) {
          const nombre = msg.split(':')[0];
          anotar(codigos, nombre, c.escenario);
          if (nombre === 'COPIA_INVALIDA') {
            const det = String(body.details ?? '');
            for (const [razon, re] of COPIA_RAZONES)
              if (re.test(det)) anotar(copiaRazones, razon, c.escenario);
          }
        }
      }
      if (typeof body.codigo === 'string') anotar(codigos, body.codigo, c.escenario);
    }
  }
}

const lista = (s) => (s ? [...s].sort().join(', ') : '');
const faltas = [];
const falta = (m) => faltas.push(m);
const md = [];
md.push(
  '# Cobertura de conformidad',
  '',
  'Generado por `node tools/conformance/cobertura.mjs` a partir de `capturas/` y `inventario.mjs`. No editar a mano.',
  '',
);
md.push(
  `Escenarios capturados: ${capturas.length}; peticiones: ${capturas.reduce((n, c) => n + c.peticiones.length, 0)}.`,
  '',
);

// 1. Consultas
md.push(
  '## 1. Consultas REST (inventario §1.1-§1.3)',
  '',
  '| Consulta | Origen | Tabla | Escenarios |',
  '| --- | --- | --- | --- |',
);
for (const cs of CONSULTAS) {
  const e = consultas.get(cs.id);
  if (!e) falta(`consulta sin escenario: ${cs.id}`);
  md.push(`| ${cs.id} | ${cs.origen} | ${cs.tabla} | ${e ? lista(e) : '**FALTA**'} |`);
}
md.push('', '| RPC suelta | Escenarios |', '| --- | --- |');
for (const n of RPC_SUELTAS) {
  const e = rpc.get(n);
  if (!e) falta(`RPC sin escenario: ${n}`);
  md.push(`| ${n} | ${e ? lista(e) : '**FALTA**'} |`);
}

// 2. Acciones
const todas = acciones();
md.push(
  '',
  `## 2. Acciones de CommandAction (${todas.length})`,
  '',
  '| Acción | Escenarios con respuesta 2xx |',
  '| --- | --- |',
);
for (const a of todas) {
  const e = acc.get(a);
  if (!e) falta(`acción sin escenario: ${a}`);
  md.push(`| ${a} | ${e ? lista(e) : '**FALTA**'} |`);
}
if (todas.length !== 37)
  falta(`CommandAction tiene ${todas.length} acciones, el inventario esperaba 37`);

// 3. Códigos
const doc = codigosDelDocumento();
for (const t of doc) if (!(t in CODIGOS)) falta(`código del inventario sin clasificar: ${t}`);
md.push(
  '',
  '## 3. Códigos de error (inventario §2) y su clasificación',
  '',
  '- **HTTP**: alcanzable con peticiones normales a la pila Docker.',
  '- **fixture**: necesita datos sembrados por SQL.',
  '- **inalcanzable**: no se puede provocar por HTTP en la edición local; lleva la razón.',
  '',
  '| Código | Clase | Escenarios / razón |',
  '| --- | --- | --- |',
);
for (const [cod, def] of Object.entries(CODIGOS).sort(([a], [b]) => a.localeCompare(b))) {
  const e = codigos.get(cod);
  if (def.clase === 'inalcanzable') {
    if (!def.razon) falta(`inalcanzable sin razón: ${cod}`);
    if (e) falta(`${cod} está clasificado inalcanzable pero hay captura (${lista(e)})`);
    md.push(`| ${cod} | inalcanzable | ${def.razon ?? '**SIN RAZÓN**'} |`);
  } else {
    if (!e) falta(`código ${def.clase} sin escenario: ${cod}`);
    md.push(
      `| ${cod} | ${def.clase} | ${e ? lista(e) : '**FALTA**'}${def.nota ? ` (${def.nota})` : ''}${def.razon ? ` ${def.razon}` : ''} |`,
    );
  }
}
md.push(
  '',
  '### Razones de COPIA_INVALIDA (`details`)',
  '',
  '| Razón | Escenarios |',
  '| --- | --- |',
);
for (const [razon] of COPIA_RAZONES) {
  const e = copiaRazones.get(razon);
  if (!e) falta(`COPIA_INVALIDA sin escenario: ${razon}`);
  md.push(`| ${razon} | ${e ? lista(e) : '**FALTA**'} |`);
}
md.push(
  '',
  '### Códigos SQLSTATE / PostgREST y estado HTTP (inventario §3)',
  '',
  '| Código | Estado | Clase | Escenarios / razón |',
  '| --- | --- | --- | --- |',
);
for (const [cod, est, clase, razon] of ESTADOS) {
  const e = estados.get(`${cod}|${est}`);
  if (clase === 'inalcanzable') {
    if (!razon) falta(`estado inalcanzable sin razón: ${cod}`);
    if (e) falta(`${cod}/${est} clasificado inalcanzable pero capturado`);
    md.push(`| ${cod} | ${est} | inalcanzable | ${razon} |`);
  } else {
    if (!e) falta(`estado sin escenario: ${cod}/${est}`);
    md.push(`| ${cod} | ${est} | ${clase} | ${e ? lista(e) : '**FALTA**'} |`);
  }
}
md.push(
  '',
  'Otros códigos devueltos por PostgREST/Postgres y capturados (no listados en §3):',
  '',
  '| Código | Estados vistos | Escenarios |',
  '| --- | --- | --- |',
);
for (const cod of ESTADOS_EXTRA) {
  const vistos = [...estados.keys()].filter((k) => k.startsWith(`${cod}|`));
  if (!vistos.length) falta(`código extra sin captura: ${cod}`);
  md.push(
    `| ${cod} | ${vistos.map((k) => k.split('|')[1]).join(', ')} | ${lista(new Set(vistos.flatMap((k) => [...estados.get(k)])))} |`,
  );
}
md.push(
  '',
  '### Restricciones únicas parciales',
  '',
  '| Restricción | Clase | Razón |',
  '| --- | --- | --- |',
);
for (const [n, clase, razon] of RESTRICCIONES) md.push(`| ${n} | ${clase} | ${razon} |`);

// 4. MCP
const tools = herramientasMcp();
md.push(
  '',
  `## 4. Herramientas MCP (${tools.length})`,
  '',
  `\`tools/list\`: ${mcpLista.size ? [...mcpLista].join(', ') : '**FALTA**'}`,
  '',
  '| Herramienta | Escenarios con llamada correcta |',
  '| --- | --- |',
);
if (!mcpLista.size) falta('MCP tools/list sin escenario');
for (const t of tools) {
  const e = herr.get(t);
  if (!e) falta(`herramienta MCP sin llamada: ${t}`);
  md.push(`| ${t} | ${e ? lista(e) : '**FALTA**'} |`);
}
if (!tools.length) falta('no se encontraron herramientas MCP');

md.push(
  '',
  '## Huecos',
  '',
  faltas.length ? faltas.map((f) => `- ${f}`).join('\n') : 'Ninguno.',
  '',
);
const salida = md.join('\n');
if (process.argv.includes('--comprobar')) {
  const actual = readFileSync(join(AQUI, 'cobertura.md'), 'utf8');
  if (actual !== salida) {
    console.error('cobertura.md desactualizado: ejecuta npm run conformance:cobertura');
    process.exitCode = 1;
  }
} else writeFileSync(join(AQUI, 'cobertura.md'), salida);
if (faltas.length) {
  console.error(`Huecos de cobertura (${faltas.length}):\n- ${faltas.join('\n- ')}`);
  process.exitCode = 1;
} else
  console.log(
    `Cobertura completa: ${CONSULTAS.length} consultas, ${todas.length} acciones, ${tools.length} herramientas, ${Object.keys(CODIGOS).length} códigos.`,
  );
