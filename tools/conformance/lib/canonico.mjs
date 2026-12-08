// Orden canónico de una exportación (chambapp_copia_exportar). El servidor ordena las filas por
// su texto jsonb, que empieza por identificadores que Postgres genera al azar (jornadas,
// configuraciones, proyectos creados por la API...): el orden varía entre ejecuciones sin que
// cambie el contrato. Aquí se ordenan por columnas naturales para que la captura sea estable.
const CLAVES = {
  'public.perfiles': ['id'],
  'public.configuraciones_semanales': ['vigente_desde'],
  'public.jornadas': ['fecha'],
  'public.proyectos': ['nombre', 'creado_en'],
  'public.tareas': ['titulo', 'creado_en'],
  'public.imputaciones_odoo': ['creado_en'],
  'public.partes_horas': ['inicio_en', 'fin_en'],
  'public.fichajes': ['inicio_en', 'fin_en'],
  'public.ausencias': ['inicio', 'titulo'],
  'public.descansos': ['inicio_en'],
  'public.bovedas': ['usuario_id'],
  'public.notas': ['titulo', 'creado_en', 'version'],
  'public.credenciales': ['creado_en'],
};

const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const texto = (fila) => JSON.stringify(fila, Object.keys(fila).sort());

export function ordenarExportacion(copia) {
  if (!copia || typeof copia !== 'object' || !copia.tablas) return copia;
  const t = copia.tablas;
  const buscar = (tabla, id, campo) => (t[tabla] ?? []).find((f) => f.id === id)?.[campo] ?? '';
  const derivadas = {
    'public.dias_configuracion_semanal': (f) => [
      buscar('public.configuraciones_semanales', f.configuracion_id, 'vigente_desde'),
      String(f.dia_semana).padStart(2, '0'),
    ],
    'public.nota_proyectos': (f) => [
      buscar('public.notas', f.nota_id, 'titulo'),
      buscar('public.proyectos', f.proyecto_id, 'nombre'),
    ],
    'public.nota_tareas': (f) => [
      buscar('public.notas', f.nota_id, 'titulo'),
      buscar('public.tareas', f.tarea_id, 'titulo'),
    ],
  };
  const salida = {};
  for (const [nombre, filas] of Object.entries(t)) {
    if (!Array.isArray(filas)) {
      salida[nombre] = filas;
      continue;
    }
    const clave =
      derivadas[nombre] ?? ((f) => (CLAVES[nombre] ?? []).map((k) => String(f[k] ?? '')));
    salida[nombre] = [...filas].sort((x, y) => {
      const a = clave(x);
      const b = clave(y);
      for (let i = 0; i < a.length; i += 1) {
        const c = comparar(a[i], b[i]);
        if (c) return c;
      }
      return comparar(texto(x), texto(y));
    });
  }
  return { ...copia, tablas: salida };
}
