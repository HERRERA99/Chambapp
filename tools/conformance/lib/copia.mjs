// Copias de seguridad (formato `chambapp-servidor-datos`) construidas a mano.
//
// Sirven para dejar la base en un estado conocido (copia vacía) y para sembrar datos con
// identificadores fijos sin pasar por las RPC: importar es la forma portable de sembrar, porque
// el servidor Rust también la implementa y no hace falta SQL.
export const USUARIO = '00000000-0000-4000-8000-000000000001';

export const TABLAS = [
  'public.perfiles',
  'public.configuraciones_semanales',
  'public.dias_configuracion_semanal',
  'public.jornadas',
  'public.proyectos',
  'public.tareas',
  'public.imputaciones_odoo',
  'public.partes_horas',
  'public.fichajes',
  'public.ausencias',
  'public.descansos',
  'public.bovedas',
  'public.notas',
  'public.nota_proyectos',
  'public.nota_tareas',
  'public.credenciales',
];

/** Identificador fijo y reconocible: uuid(7) -> a0000000-0000-4000-8000-000000000007. */
export const uuid = (n) => `a0000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const SELLO = '2026-01-01T00:00:00+00:00';

export const filas = {
  perfil: (extra = {}) => ({
    id: USUARIO,
    nombre: 'Usuario',
    zona_horaria: 'Europe/Madrid',
    intervalo_redondeo_minutos: 15,
    modo_redondeo: 'superior',
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    onboarding_completado: true,
    preferencias: {},
    ...extra,
  }),
  proyecto: (id, nombre, extra = {}) => ({
    id,
    usuario_id: USUARIO,
    nombre,
    descripcion: null,
    archivado_en: null,
    eliminado_en: null,
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    cliente: null,
    presupuesto_minutos: null,
    ...extra,
  }),
  tarea: (id, proyecto_id, titulo, extra = {}) => ({
    id,
    usuario_id: USUARIO,
    proyecto_id,
    titulo,
    descripcion: null,
    estado: 'pendiente',
    estimacion_minutos: null,
    archivado_en: null,
    eliminado_en: null,
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    odoo_id: null,
    odoo_url: null,
    notas_temporales: [],
    ...extra,
  }),
  jornada: (id, fecha, extra = {}) => ({
    id,
    usuario_id: USUARIO,
    fecha,
    zona_horaria: 'Europe/Madrid',
    configuracion_id: null,
    minutos_objetivo: 480,
    notas: null,
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    ...extra,
  }),
  parte: (id, jornada_id, tarea_id, inicio_en, fin_en, extra = {}) => ({
    id,
    usuario_id: USUARIO,
    jornada_id,
    tarea_id,
    inicio_en,
    fin_en,
    intervalo_redondeo_minutos: 15,
    modo_redondeo: 'superior',
    descripcion: null,
    eliminado_en: null,
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    imputado_en_odoo: false,
    imputacion_odoo_id: null,
    ...extra,
  }),
  fichaje: (id, jornada_id, inicio_en, fin_en, extra = {}) => ({
    id,
    usuario_id: USUARIO,
    jornada_id,
    inicio_en,
    fin_en,
    eliminado_en: null,
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    ...extra,
  }),
  descanso: (id, inicio_en, fin_en, extra = {}) => ({
    id,
    usuario_id: USUARIO,
    inicio_en,
    fin_en,
    nota: null,
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    ...extra,
  }),
  ausencia: (id, titulo, tipo, inicio, fin, extra = {}) => ({
    id,
    usuario_id: USUARIO,
    titulo,
    tipo,
    inicio,
    fin,
    fuente: 'manual',
    ambito: null,
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    minutos: null,
    ...extra,
  }),
  configuracion: (id, minutos_semanales, vigente_desde) => ({
    id,
    usuario_id: USUARIO,
    minutos_semanales,
    vigente_desde,
    creado_en: SELLO,
  }),
  diaConfiguracion: (configuracion_id, dia_semana, minutos_objetivo) => ({
    configuracion_id,
    dia_semana,
    minutos_objetivo,
  }),
  nota: (id, titulo, contenido_md, extra = {}) => ({
    id,
    usuario_id: USUARIO,
    titulo,
    contenido_md,
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    cifrado: null,
    boveda_generacion: null,
    ...extra,
  }),
  boveda: (generacion, extra = {}) => ({
    usuario_id: USUARIO,
    generacion,
    sal: 'AAAAAAAAAAAAAAAAAAAAAA',
    iteraciones: 600000,
    clave_envuelta: sobre(),
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    ...extra,
  }),
  credencial: (id, proyecto_id, boveda_generacion, extra = {}) => ({
    id,
    usuario_id: USUARIO,
    proyecto_id,
    boveda_generacion,
    cifrado: cifrado(),
    creado_en: SELLO,
    actualizado_en: SELLO,
    version: 1,
    ...extra,
  }),
  notaProyecto: (nota_id, proyecto_id) => ({ nota_id, proyecto_id, usuario_id: USUARIO }),
  notaTarea: (nota_id, tarea_id) => ({ nota_id, tarea_id, usuario_id: USUARIO }),
  imputacion: (id, tarea_id, jornada_id) => ({
    id,
    usuario_id: USUARIO,
    tarea_id,
    jornada_id,
    estado: 'manual',
    creado_en: SELLO,
  }),
};

/** Texto cifrado con la forma que exige el servidor: v1.<iv 16>.<datos >=22>. */
export const cifrado = (relleno = 'A') => `v1.${'iviviviviviviviv'}.${relleno.repeat(24)}`;
/** Sobre de la clave envuelta de la bóveda (misma forma). */
export const sobre = () => cifrado('B');

export function copiaVacia() {
  const tablas = Object.fromEntries(TABLAS.map((t) => [t, []]));
  tablas['public.perfiles'] = [filas.perfil()];
  return { formato: 'chambapp-servidor-datos', version: 1, usuario_id: USUARIO, tablas };
}

/** Copia con filas añadidas: copia({ proyectos: [...], tareas: [...] }) (claves sin `public.`). */
export function copia(tablas = {}) {
  const base = copiaVacia();
  for (const [nombre, lista] of Object.entries(tablas)) {
    const clave = nombre.includes('.') ? nombre : `public.${nombre}`;
    base.tablas[clave] =
      clave === 'public.perfiles' ? lista : [...(base.tablas[clave] ?? []), ...lista];
  }
  return base;
}
