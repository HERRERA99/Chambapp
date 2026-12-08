// Pasos de acción encadenados: cada paso es [id, accion, datos, extra?]; `datos` y `extra` pueden
// ser funciones de `prev(id)` (cuerpo crudo de una petición anterior del mismo escenario). Los
// elementos que no son arrays (p. ej. un ctx.get(...)) pasan tal cual.
export function pasos(ctx, lista) {
  return lista.map((paso) => {
    if (!Array.isArray(paso)) return paso;
    const [id, accion, datos = {}, extra = {}] = paso;
    return async (_ctx, crudos) => {
      const prev = (i) => {
        const p = crudos.find((x) => x.id === i);
        if (!p) throw new Error(`paso ${id}: no existe la petición previa ${i}`);
        return p.cuerpo;
      };
      const d = typeof datos === 'function' ? datos(prev) : datos;
      const e = typeof extra === 'function' ? extra(prev) : extra;
      return { id, ...(await ctx.accion(accion, d, e)) };
    };
  });
}
