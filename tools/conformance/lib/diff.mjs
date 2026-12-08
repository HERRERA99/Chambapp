// Diferencias legibles entre dos valores JSON (rutas tipo `respuesta.cuerpo[3].fin_en`).
const corto = (v) => {
  const t = JSON.stringify(v);
  return t === undefined ? 'undefined' : t.length > 160 ? `${t.slice(0, 157)}...` : t;
};

export function diferencias(esperado, actual, ruta = '', salida = [], limite = 40) {
  if (salida.length >= limite) return salida;
  if (Object.is(esperado, actual)) return salida;
  const arrE = Array.isArray(esperado);
  const arrA = Array.isArray(actual);
  if (arrE && arrA) {
    if (esperado.length !== actual.length)
      salida.push(
        `${ruta || '(raíz)'}: longitud ${esperado.length} (captura) != ${actual.length} (ahora)`,
      );
    const n = Math.min(esperado.length, actual.length);
    for (let i = 0; i < n; i += 1)
      diferencias(esperado[i], actual[i], `${ruta}[${i}]`, salida, limite);
    return salida;
  }
  const objE = esperado && typeof esperado === 'object' && !arrE;
  const objA = actual && typeof actual === 'object' && !arrA;
  if (objE && objA) {
    for (const k of new Set([...Object.keys(esperado), ...Object.keys(actual)]).values()) {
      const r = ruta ? `${ruta}.${k}` : k;
      if (!(k in actual)) salida.push(`${r}: falta ahora (captura: ${corto(esperado[k])})`);
      else if (!(k in esperado)) salida.push(`${r}: sobra ahora (valor: ${corto(actual[k])})`);
      else diferencias(esperado[k], actual[k], r, salida, limite);
    }
    return salida;
  }
  salida.push(`${ruta || '(raíz)'}: captura ${corto(esperado)}  !=  ahora ${corto(actual)}`);
  return salida;
}
