// Normalizador de capturas.
//
//  - UUID           -> <uuid:N>   (N por orden de primera aparición dentro del escenario; el mismo
//                                  UUID conserva su número, así que "la generación no ha cambiado"
//                                  se ve como el mismo marcador).
//  - marca de tiempo GENERADA por el servidor (no escrita por el escenario)
//                   -> <ts:N>     (N por orden de primera aparición del valor crudo; el mismo valor
//                                  es el mismo marcador aunque aparezca en una petición, p. ej. al
//                                  importar lo que se exportó). Dos relojes del servidor que
//                                  coincidieran al microsegundo compartirían marcador: es el único
//                                  caso en que una ejecución correcta podría variar, y solo ocurre
//                                  si dos valores por defecto se evalúan en el mismo microsegundo.
//  - marca de tiempo escrita por el escenario (semillas, cuerpos) -> se conserva literal.
//    Las peticiones "eco" (spec.eco: reenvían lo que devolvió el servidor) no cuentan como escritas.
//
// El FORMATO de las marcas de tiempo de respuesta se comprueba aparte (formatoTsValido): el de
// PostgREST es `2026-12-08T09:15:00.123456+00:00` (UTC, fracción sin ceros finales, sin fracción si es 0).

const RE_TS_PG = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?\+00\b/g;
export const RE_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const RE_UUID_COMPLETO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RE_TS_SUELTA = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)?$/;
/** Formato exacto de PostgREST para `timestamptz` con zona de sesión UTC. */
export const RE_TS_POSTGREST = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{0,5}[1-9])?\+00:00$/;
/** Las mismas marcas dentro de un texto (para recoger lo que envía el escenario). */
const RE_TS_EN_TEXTO =
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)?/g;

export const formatoTsValido = (valor) => RE_TS_POSTGREST.test(valor);
export const pareceMarcaDeTiempo = (valor) => typeof valor === 'string' && RE_TS_SUELTA.test(valor);

/** Instante canónico (segundos.microsegundos UTC) o null. */
export function canonicoTs(valor) {
  const m =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(
      valor,
    );
  if (!m) return null;
  let desplazo = 0;
  if (m[8] && m[8] !== 'Z') {
    const signo = m[8][0] === '-' ? -1 : 1;
    const dig = m[8].slice(1).replace(':', '');
    desplazo = signo * (Number(dig.slice(0, 2)) * 60 + Number(dig.slice(2, 4) || 0));
  }
  const seg = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 - desplazo * 60;
  const frac = (m[7] ?? '').padEnd(6, '0').slice(0, 6);
  return `${seg}.${frac}`;
}

/** Todas las marcas de tiempo que aparecen en un valor cualquiera (cuerpo, ruta, cabeceras). */
export function recogerMarcas(valor, salida = new Set()) {
  if (typeof valor === 'string') {
    for (const m of valor.match(RE_TS_EN_TEXTO) ?? []) {
      const c = canonicoTs(m);
      if (c) salida.add(c);
    }
    // Las de las rutas llegan con %20 / %3A y el signo + como %2B.
    try {
      const dec = decodeURIComponent(valor.replace(/\+(?=\d{2}:?\d{2}\b)/g, '%2B'));
      if (dec !== valor)
        for (const m of dec.match(RE_TS_EN_TEXTO) ?? []) {
          const c = canonicoTs(m);
          if (c) salida.add(c);
        }
    } catch {
      /* texto que no es una URL */
    }
  } else if (Array.isArray(valor)) valor.forEach((v) => recogerMarcas(v, salida));
  else if (valor && typeof valor === 'object')
    Object.values(valor).forEach((v) => recogerMarcas(v, salida));
  return salida;
}

export class Normalizador {
  constructor() {
    this.uuids = new Map();
    this.ts = new Map();
    this.contadorTs = 0;
    /** Marcas que el escenario ha enviado alguna vez (se conservan literales al volver). */
    this.enviadas = new Set();
    /** Marcas de respuesta con formato distinto del de PostgREST. */
    this.formatoMalo = [];
    this.comprobarFormato = true;
    this.mascaras = [];
  }

  marcador(uuid) {
    const clave = uuid.toLowerCase();
    if (!this.uuids.has(clave)) this.uuids.set(clave, this.uuids.size + 1);
    return `<uuid:${this.uuids.get(clave)}>`;
  }

  registrarEnviado(valor) {
    recogerMarcas(valor, this.enviadas);
  }

  cadena(texto, { respuesta }) {
    // Marcas en el formato de texto de Postgres (`2026-12-08 14:48:50.67295+00`) dentro de mensajes de
    // error: salen de relojes del servidor y no forman parte del contrato.
    texto = texto.replace(RE_TS_PG, '<ts-pg>');
    for (const [re, sustituto] of this.mascaras) texto = texto.replace(re, sustituto);
    if (RE_UUID_COMPLETO.test(texto)) return this.marcador(texto);
    if (RE_TS_SUELTA.test(texto)) {
      const c = canonicoTs(texto);
      // Lo escrito por el escenario vuelve literal (su formato se vigila por la comparación con la
      // captura); lo generado por el servidor debe tener exactamente el formato de PostgREST.
      const propia = !!c && this.enviadas.has(c);
      if (respuesta && this.comprobarFormato && !propia && !formatoTsValido(texto))
        this.formatoMalo.push(texto);
      if (c && !propia && formatoTsValido(texto)) {
        if (!this.ts.has(c)) this.ts.set(c, ++this.contadorTs);
        return `<ts:${this.ts.get(c)}>`;
      }
      return texto;
    }
    return texto.replace(RE_UUID, (u) => this.marcador(u));
  }

  /**
   * `creado_en` y `actualizado_en` de una fila nueva salen de dos llamadas seguidas a clock_timestamp():
   * coinciden o no según el microsegundo. En filas con version 1 que distan menos de 5 ms comparten marca para que la numeración
   * no dependa de esa casualidad.
   */
  unificarCreadoActualizado(v, opciones) {
    const a = v.creado_en;
    const b = v.actualizado_en;
    if (typeof a !== 'string' || typeof b !== 'string' || opciones?.respuesta === false) return;
    // Solo filas recién creadas (version 1): una fila editada tiene un actualizado_en real que no
    // debe fundirse con creado_en aunque el servidor responda deprisa.
    if (v.version !== 1) return;
    const ca = canonicoTs(a);
    const cb = canonicoTs(b);
    if (!ca || !cb || this.enviadas.has(ca) || this.enviadas.has(cb)) return;
    if (!formatoTsValido(a) || !formatoTsValido(b)) return;
    if (Math.abs(Date.parse(a) - Date.parse(b)) >= 5) return;
    this.cadena(a, { respuesta: false });
    if (!this.ts.has(cb)) this.ts.set(cb, this.ts.get(ca));
  }

  valor(v, opciones) {
    if (typeof v === 'string') return this.cadena(v, opciones);
    if (Array.isArray(v)) return v.map((x) => this.valor(x, opciones));
    if (v && typeof v === 'object') {
      this.unificarCreadoActualizado(v, opciones);
      const salida = {};
      for (const clave of Object.keys(v))
        salida[this.cadena(clave, { respuesta: false })] = this.valor(v[clave], opciones);
      return salida;
    }
    return v;
  }
}

/** JSON con claves ordenadas y sangría de 2: formato estable de las capturas. */
export function jsonEstable(valor) {
  const ordenar = (v) => {
    if (Array.isArray(v)) return v.map(ordenar);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, ordenar(v[k])]),
      );
    return v;
  };
  return `${JSON.stringify(ordenar(valor), null, 2)}\n`;
}
