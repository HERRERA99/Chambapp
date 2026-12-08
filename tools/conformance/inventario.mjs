// Inventario de lo que el servidor Rust debe reproducir (docs/planes/PLAN-16-inventario.md §1-§3) y
// clasificación de cada código de error. `cobertura.mjs` lo cruza con las capturas.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from './lib/contexto.mjs';

// --- Consultas REST (§1.1-§1.3). `claves`: parámetros que debe llevar la petición capturada. -------------
const P = ['select', 'order', 'limit', 'offset'];
const pag = (tabla, claves = []) => ({ tabla, claves: [...claves, ...P] });
export const CONSULTAS = [
  // App (§1.1)
  { id: 'app/perfiles-single', origen: 'app', tabla: 'perfiles', claves: ['select', 'id'] },
  { id: 'app/proyectos', origen: 'app', ...pag('proyectos', ['eliminado_en']) },
  { id: 'app/tareas', origen: 'app', ...pag('tareas', ['eliminado_en']) },
  { id: 'app/partes_detalle', origen: 'app', ...pag('partes_detalle') },
  { id: 'app/configuraciones_semanales', origen: 'app', ...pag('configuraciones_semanales') },
  { id: 'app/dias_configuracion_semanal', origen: 'app', ...pag('dias_configuracion_semanal') },
  { id: 'app/jornadas', origen: 'app', ...pag('jornadas') },
  { id: 'app/fichajes_detalle', origen: 'app', ...pag('fichajes_detalle') },
  { id: 'app/ausencias', origen: 'app', ...pag('ausencias') },
  { id: 'app/notas_detalle', origen: 'app', ...pag('notas_detalle', ['usuario_id']) },
  { id: 'app/descansos', origen: 'app', ...pag('descansos') },
  { id: 'app/bovedas-maybeSingle', origen: 'app', tabla: 'bovedas', claves: ['usuario_id'] },
  {
    id: 'app/notas_detalle-maybeSingle',
    origen: 'app',
    tabla: 'notas_detalle',
    claves: ['usuario_id', 'id'],
  },
  { id: 'app/credenciales_detalle', origen: 'app', ...pag('credenciales_detalle', ['usuario_id']) },
  {
    id: 'app/credenciales-maybeSingle',
    origen: 'app',
    tabla: 'credenciales',
    claves: ['usuario_id', 'id'],
  },
  // Extensión (§1.2)
  {
    id: 'ext/perfiles-preferencias',
    origen: 'extension',
    tabla: 'perfiles',
    claves: ['select', 'id'],
  },
  { id: 'ext/proyectos', origen: 'extension', ...pag('proyectos', ['usuario_id', 'eliminado_en']) },
  { id: 'ext/tareas', origen: 'extension', ...pag('tareas', ['usuario_id', 'eliminado_en']) },
  {
    id: 'ext/partes_detalle-in',
    origen: 'extension',
    tabla: 'partes_detalle',
    claves: ['select', 'usuario_id', 'id'],
  },
  {
    id: 'ext/tarea-maybeSingle',
    origen: 'extension',
    tabla: 'tareas',
    claves: ['select', 'usuario_id', 'id'],
  },
  {
    id: 'ext/proyecto-maybeSingle',
    origen: 'extension',
    tabla: 'proyectos',
    claves: ['select', 'usuario_id', 'id'],
  },
  {
    id: 'ext/fichajes-abiertos',
    origen: 'extension',
    tabla: 'fichajes',
    claves: ['select', 'usuario_id', 'eliminado_en', 'or', 'order', 'limit'],
  },
  { id: 'ext/perfiles-zona', origen: 'extension', tabla: 'perfiles', claves: ['select', 'id'] },
  {
    id: 'ext/fichajes-rango',
    origen: 'extension',
    tabla: 'fichajes',
    claves: ['select', 'usuario_id', 'inicio_en', 'order'],
  },
  {
    id: 'ext/recordatorios-perfiles',
    origen: 'extension',
    tabla: 'perfiles',
    claves: ['select', 'id'],
  },
  {
    id: 'ext/recordatorios-tareas',
    origen: 'extension',
    tabla: 'tareas',
    claves: ['select', 'eliminado_en'],
  },
  {
    id: 'ext/recordatorios-partes_detalle',
    origen: 'extension',
    tabla: 'partes_detalle',
    claves: ['select', 'fecha'],
  },
  {
    id: 'ext/recordatorios-configuraciones_semanales',
    origen: 'extension',
    tabla: 'configuraciones_semanales',
    claves: ['select'],
  },
  {
    id: 'ext/recordatorios-dias_configuracion_semanal',
    origen: 'extension',
    tabla: 'dias_configuracion_semanal',
    claves: ['select'],
  },
  {
    id: 'ext/recordatorios-jornadas',
    origen: 'extension',
    tabla: 'jornadas',
    claves: ['select', 'fecha'],
  },
  {
    id: 'ext/recordatorios-fichajes_detalle',
    origen: 'extension',
    tabla: 'fichajes_detalle',
    claves: ['select', 'fecha'],
  },
  {
    id: 'ext/recordatorios-ausencias',
    origen: 'extension',
    tabla: 'ausencias',
    claves: ['select'],
  },
  {
    id: 'ext/recordatorios-descansos',
    origen: 'extension',
    tabla: 'descansos',
    claves: ['select'],
  },
  { id: 'ext/bovedas', origen: 'extension', tabla: 'bovedas', claves: ['usuario_id'] },
  {
    id: 'ext/credenciales_detalle',
    origen: 'extension',
    ...pag('credenciales_detalle', ['usuario_id']),
  },
  // MCP (§1.3): sin Origin, limit=1000
  ...[
    ['perfiles', []],
    ['proyectos', ['order', 'eliminado_en']],
    ['tareas', ['order', 'eliminado_en']],
    ['partes_detalle', ['order']],
    ['configuraciones_semanales', ['order']],
    ['dias_configuracion_semanal', ['order']],
    ['jornadas', ['order']],
    ['fichajes_detalle', ['order']],
    ['ausencias', ['order']],
    ['descansos', ['order']],
  ].map(([tabla, extra]) => ({
    id: `mcp/${tabla}`,
    origen: 'mcp',
    tabla,
    claves: ['select', ...extra, 'limit', 'offset'],
    sinOrigin: true,
  })),
];

// --- RPC que no son acciones ----------------------------------------------------------------------
export const RPC_SUELTAS = [
  'chambapp_copia_estado',
  'chambapp_copia_exportar',
  'chambapp_copia_importar',
];

// --- Acciones y herramientas, leídas del código fuente -----------------------------------------------
export function acciones() {
  const src = readFileSync(join(RAIZ, 'src/domain/models.ts'), 'utf8');
  const bloque = src.match(/export type CommandAction =([\s\S]*?);/)[1];
  return [...bloque.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
}
export function herramientasMcp() {
  const src = readFileSync(join(RAIZ, 'tools/mcp/tools.ts'), 'utf8');
  return [...src.matchAll(/\btool\(\s*'([a-z_]+)'/g)].map((m) => m[1]);
}

// --- Códigos de error ----------------------------------------------------------------------------
// clase: HTTP (alcanzable con peticiones normales), fixture (necesita SQL en la pila de prueba) o
// inalcanzable (solo con razón escrita).
const dura = (razon) => ({ clase: 'inalcanzable', razon });
const DISPARADOR =
  'Disparador de tabla: solo salta con un INSERT/UPDATE directo en la tabla, y el rol web no tiene esos permisos (REST devuelve 42501) y las funciones validan antes.';
export const CODIGOS = {
  // Mensajes P0001 (message = código)
  SESION_REQUERIDA: dura(
    'El shim de autenticación (docker/db/shim) hace que auth.uid() devuelva siempre el usuario fijo; nunca es nulo.',
  ),
  PERFIL_NO_DISPONIBLE: {
    clase: 'fixture',
    razon: 'Hay que borrar el perfil por SQL (la API no lo borra): escenario d05.',
  },
  IDENTIDAD_INMUTABLE: dura(DISPARADOR),
  REGISTRO_ELIMINADO: dura(DISPARADOR),
  HISTORIAL_JORNADA_INMUTABLE: dura(DISPARADOR),
  CREAR_NUEVA_VERSION_SEMANAL: dura(DISPARADOR),
  CONFIGURACION_YA_UTILIZADA: dura(DISPARADOR),
  ENLACE_AJENO: dura(
    'Disparador de enlaces; su cara HTTP es COPIA_INVALIDA "enlace ajeno" (fixture e03).',
  ),
  REDONDEO_INVALIDO: dura(
    'Defensivo: los CHECK de perfiles/partes_horas aceptan exactamente los mismos intervalos que la función y rechazan antes duraciones negativas.',
  ),
  ...Object.fromEntries(
    [
      'ACCION_NO_ADMITIDA',
      'BOVEDA_CAMBIADA',
      'BOVEDA_DATOS_INVALIDOS',
      'BOVEDA_EXISTENTE',
      'CONFIGURACION_SEMANAL_REQUERIDA',
      'CONFIRMACION_CASCADA_REQUERIDA',
      'CONFIRMACION_REQUERIDA',
      'CONFIRMAR_CAMBIO_ZONA',
      'CONFLICTO_VERSION',
      'COPIA_INVALIDA',
      'CREDENCIAL_DATOS_INVALIDOS',
      'CREDENCIAL_DEMASIADO_GRANDE',
      'CREDENCIAL_ID_REUTILIZADO',
      'CREDENCIAL_NO_DISPONIBLE',
      'DATOS_INVALIDOS',
      'DESCANSOS_SOLAPADOS',
      'DESCANSO_DEMASIADO_LARGO',
      'DESCANSO_NO_DISPONIBLE',
      'DETENER_O_DESCARTAR_ACTIVO',
      'DIAS_INVALIDOS',
      'ENTRADA_REQUERIDA',
      'FECHA_INICIO_INVALIDA',
      'FICHAJE_ID_REQUERIDO',
      'FICHAJE_ID_REUTILIZADO',
      'FICHAJE_NO_DISPONIBLE',
      'HIJOS_ACTIVOS_EN_PADRE_ELIMINADO_O_ARCHIVADO',
      'IMPUTACION_DATOS_INVALIDOS',
      'IMPUTACION_NO_DISPONIBLE',
      'IMPUTACION_ODOO_INVALIDA',
      'INTERVALO_COMPLETO_REQUERIDO',
      'INTERVALO_REAL_FUTURO',
      'JORNADA_NO_DISPONIBLE',
      'LUNES_REQUERIDO',
      'MINUTOS_REQUERIDOS',
      'NOTA_DATOS_INVALIDOS',
      'NOTA_DEBE_CIFRARSE',
      'NOTA_DEMASIADOS_VINCULOS',
      'NOTA_DEMASIADO_GRANDE',
      'NOTA_ID_REUTILIZADO',
      'NOTA_NO_DISPONIBLE',
      'NO_REABRIR_PARTE',
      'OPERACION_ID_REQUERIDO',
      'OPERACION_ID_REUTILIZADO',
      'PARTES_DE_DISTINTO_GRUPO',
      'PARTE_EN_CURSO',
      'PARTE_NO_DISPONIBLE',
      'PARTE_YA_IMPUTADO',
      'PROYECTO_NO_DISPONIBLE',
      'REPARTO_SEMANAL_INVALIDO',
      'TAREA_NO_DISPONIBLE',
      'TOTAL_SEMANAL_INVALIDO',
      'ZONA_HORARIA_INVALIDA',
      'ZONA_HORARIA_REQUERIDA',
      'Ausencia no disponible',
      'GENERACION_CAMBIADA',
    ].map((c) => [c, { clase: 'HTTP' }]),
  ),
  // Cuerpo `ok:false` con estado 200 (no son excepciones)
  CRONOMETRO_ACTIVO: { clase: 'HTTP', nota: 'Respuesta 200 con {ok:false, codigo}.' },
  PARTE_ELIMINADO: { clase: 'HTTP', nota: 'Respuesta 200 con {ok:false, codigo}.' },
  // Traspasos: alcanzables en Docker, no se portan (D10)
  TRASPASO_DATOS_INVALIDOS: {
    clase: 'HTTP',
    nota: 'D10: no se porta a Rust, se captura la diferencia.',
  },
  TRASPASO_ID_REUTILIZADO: { clase: 'HTTP', nota: 'D10: no se porta a Rust.' },
  TRASPASO_ID_EXISTENTE: { clase: 'HTTP', nota: 'D10: no se porta a Rust.' },
};

// Razones de COPIA_INVALIDA (details). `patron` se busca al principio del detalle.
export const COPIA_RAZONES = [
  ['peticion', /^peticion$/],
  ['formato', /^formato$/],
  ['tabla desconocida', /^tabla desconocida: /],
  ['falta la tabla', /^falta la tabla /],
  ['fila de', /^fila de /],
  ['perfil ajeno', /^perfil ajeno$/],
  ['fila ajena en', /^fila ajena en /],
  ['<tabla>: <error de inserción>', /^public\.\w+: /],
  ['referencia rota', /^referencia rota: /],
  ['perfil', /^perfil$/],
  ['zona horaria', /^zona horaria$/],
  ['reparto semanal', /^reparto semanal$/],
  ['hijos activos de un padre borrado', /^hijos activos de un padre borrado$/],
  ['intervalo futuro', /^intervalo futuro$/],
  ['generacion de la boveda', /^generacion de la boveda$/],
  ['enlace ajeno', /^enlace ajeno$/],
];

// Filas de la tabla de estados de §3: [código SQLSTATE/PostgREST, estado HTTP esperado, clase, razón]
export const ESTADOS = [
  ['P0001', 400, 'HTTP'],
  ['42501', 401, 'HTTP'],
  ['PT409', 409, 'HTTP'],
  ['23P01', 400, 'HTTP'],
  ['23505', 409, 'HTTP'],
  ['23514', 400, 'HTTP'],
  ['PGRST100', 400, 'HTTP'],
  ['PGRST116', 406, 'HTTP'],
  ['PGRST205', 404, 'HTTP'],
  ['PGRST202', 404, 'HTTP'],
  [
    '23503',
    409,
    'inalcanzable',
    'El rol web no puede escribir en las tablas (42501) y la importación convierte la FK rota en COPIA_INVALIDA "referencia rota".',
  ],
];
// Otros códigos que PostgREST/Postgres devuelven y están capturados (hallazgos no listados en §3).
export const ESTADOS_EXTRA = [
  '22003',
  '22007',
  '22008',
  '22P02',
  '42703',
  '55000',
  'PGRST101',
  'PGRST102',
  'PGRST126',
];

// Restricciones únicas parciales que el plan menciona; ninguna es alcanzable tal cual.
export const RESTRICCIONES = [
  [
    'un_cronometro_por_usuario',
    'inalcanzable',
    'operar devuelve CRONOMETRO_ACTIVO / DETENER_O_DESCARTAR_ACTIVO antes de insertar un segundo cronómetro.',
  ],
  [
    'un_fichaje_abierto_por_usuario',
    'inalcanzable',
    'La restricción de exclusión por solape (23P01) salta antes que el índice único.',
  ],
];

// Tokens en mayúsculas de la sección "Errores que lanza cada función" del inventario (control de deriva).
export function codigosDelDocumento() {
  const doc = readFileSync(join(RAIZ, 'docs/planes/PLAN-16-inventario.md'), 'utf8');
  const ini = doc.indexOf('Errores que lanza cada función');
  const fin = doc.indexOf('## 3. Contrato de errores');
  const tramo = doc.slice(ini, fin);
  const filtro = new Set(['HTTP', 'PT409']);
  return [...new Set([...tramo.matchAll(/\b([A-Z]{2,}(?:_[A-Z]+)+)\b/g)].map((m) => m[1]))].filter(
    (t) => !filtro.has(t),
  );
}
