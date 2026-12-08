//! Catálogo de relaciones expuestas por REST: tablas y vistas con sus columnas y tipos.
//!
//! SQLite no distingue `timestamptz` de un entero ni `uuid` de un texto; este catálogo es la
//! fuente de verdad para convertir tipos al entrar (filtros) y al salir (JSON de PostgREST).
//! Solo están las relaciones que Docker expone (anexo §5 "Lectura REST" y §6); `instalacion` y
//! las tablas `privado_*` no se exponen. Un test comprueba que coincide con el esquema real.

/// Tipo lógico (Postgres) de una columna.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tipo {
    /// `uuid` (TEXT en minúsculas).
    Uuid,
    /// `text`.
    Texto,
    /// `int2/int4/int8` (INTEGER).
    Entero,
    /// `bool` (INTEGER 0/1).
    Bool,
    /// `timestamptz` (INTEGER, µs UTC).
    Ts,
    /// `date` (TEXT `AAAA-MM-DD`).
    Fecha,
    /// `jsonb` (TEXT JSON).
    Json,
    /// `numeric` de duración (INTEGER, µs; sale como segundos).
    Num,
    /// `uuid[]` (TEXT con un array JSON ya ordenado).
    ArrUuid,
}

/// Columna de una relación.
#[derive(Debug, Clone, Copy)]
pub struct Columna {
    /// Nombre de la columna.
    pub nombre: &'static str,
    /// Tipo lógico.
    pub tipo: Tipo,
}

/// Tabla o vista expuesta.
#[derive(Debug, Clone, Copy)]
pub struct Relacion {
    /// Nombre en el esquema `public`.
    pub nombre: &'static str,
    /// `true` si es una vista.
    pub es_vista: bool,
    /// Columnas, en el orden de `select=*`.
    pub columnas: &'static [Columna],
}

impl Relacion {
    /// Busca una columna por nombre.
    #[must_use]
    pub fn columna(&self, nombre: &str) -> Option<&'static Columna> {
        self.columnas.iter().find(|c| c.nombre == nombre)
    }
}

macro_rules! cols {
    ($($n:ident : $t:ident),+ $(,)?) => {
        &[$(Columna { nombre: stringify!($n), tipo: Tipo::$t }),+]
    };
}

macro_rules! rel {
    ($n:literal, $v:expr, $c:expr) => {
        Relacion {
            nombre: $n,
            es_vista: $v,
            columnas: $c,
        }
    };
}

/// Todas las relaciones expuestas por `/rest/v1/<nombre>`.
pub static RELACIONES: &[Relacion] = &[
    rel!(
        "ausencias",
        false,
        cols![id: Uuid, usuario_id: Uuid, titulo: Texto, tipo: Texto, inicio: Fecha, fin: Fecha, fuente: Texto, ambito: Texto, creado_en: Ts, actualizado_en: Ts, version: Entero, minutos: Entero]
    ),
    rel!(
        "bovedas",
        false,
        cols![usuario_id: Uuid, generacion: Uuid, sal: Texto, iteraciones: Entero, clave_envuelta: Texto, creado_en: Ts, actualizado_en: Ts, version: Entero]
    ),
    rel!(
        "configuraciones_semanales",
        false,
        cols![id: Uuid, usuario_id: Uuid, minutos_semanales: Entero, vigente_desde: Fecha, creado_en: Ts]
    ),
    rel!(
        "credenciales",
        false,
        cols![id: Uuid, usuario_id: Uuid, proyecto_id: Uuid, boveda_generacion: Uuid, cifrado: Texto, creado_en: Ts, actualizado_en: Ts, version: Entero]
    ),
    rel!(
        "descansos",
        false,
        cols![id: Uuid, usuario_id: Uuid, inicio_en: Ts, fin_en: Ts, nota: Texto, creado_en: Ts, actualizado_en: Ts, version: Entero]
    ),
    rel!(
        "dias_configuracion_semanal",
        false,
        cols![configuracion_id: Uuid, dia_semana: Entero, minutos_objetivo: Entero]
    ),
    rel!(
        "fichajes",
        false,
        cols![id: Uuid, usuario_id: Uuid, jornada_id: Uuid, inicio_en: Ts, fin_en: Ts, eliminado_en: Ts, creado_en: Ts, actualizado_en: Ts, version: Entero]
    ),
    rel!(
        "imputaciones_odoo",
        false,
        cols![id: Uuid, usuario_id: Uuid, tarea_id: Uuid, jornada_id: Uuid, estado: Texto, creado_en: Ts]
    ),
    rel!(
        "jornadas",
        false,
        cols![id: Uuid, usuario_id: Uuid, fecha: Fecha, zona_horaria: Texto, configuracion_id: Uuid, minutos_objetivo: Entero, notas: Texto, creado_en: Ts, actualizado_en: Ts, version: Entero]
    ),
    rel!(
        "nota_proyectos",
        false,
        cols![nota_id: Uuid, proyecto_id: Uuid, usuario_id: Uuid]
    ),
    rel!(
        "nota_tareas",
        false,
        cols![nota_id: Uuid, tarea_id: Uuid, usuario_id: Uuid]
    ),
    rel!(
        "notas",
        false,
        cols![id: Uuid, usuario_id: Uuid, titulo: Texto, contenido_md: Texto, creado_en: Ts, actualizado_en: Ts, version: Entero, cifrado: Texto, boveda_generacion: Uuid]
    ),
    rel!(
        "partes_horas",
        false,
        cols![id: Uuid, usuario_id: Uuid, jornada_id: Uuid, tarea_id: Uuid, inicio_en: Ts, fin_en: Ts, intervalo_redondeo_minutos: Entero, modo_redondeo: Texto, descripcion: Texto, eliminado_en: Ts, creado_en: Ts, actualizado_en: Ts, version: Entero, imputado_en_odoo: Bool, imputacion_odoo_id: Uuid]
    ),
    rel!(
        "perfiles",
        false,
        cols![id: Uuid, nombre: Texto, zona_horaria: Texto, intervalo_redondeo_minutos: Entero, modo_redondeo: Texto, creado_en: Ts, actualizado_en: Ts, version: Entero, onboarding_completado: Bool, preferencias: Json]
    ),
    rel!(
        "proyectos",
        false,
        cols![id: Uuid, usuario_id: Uuid, nombre: Texto, descripcion: Texto, archivado_en: Ts, eliminado_en: Ts, creado_en: Ts, actualizado_en: Ts, version: Entero, cliente: Texto, presupuesto_minutos: Entero]
    ),
    rel!(
        "tareas",
        false,
        cols![id: Uuid, usuario_id: Uuid, proyecto_id: Uuid, titulo: Texto, descripcion: Texto, estado: Texto, estimacion_minutos: Entero, archivado_en: Ts, eliminado_en: Ts, creado_en: Ts, actualizado_en: Ts, version: Entero, odoo_id: Texto, odoo_url: Texto, notas_temporales: Json]
    ),
    // Vistas.
    rel!(
        "credenciales_detalle",
        true,
        cols![id: Uuid, usuario_id: Uuid, proyecto_id: Uuid, boveda_generacion: Uuid, cifrado: Texto, creado_en: Ts, actualizado_en: Ts, version: Entero]
    ),
    rel!(
        "fichajes_detalle",
        true,
        cols![id: Uuid, usuario_id: Uuid, jornada_id: Uuid, inicio_en: Ts, fin_en: Ts, eliminado_en: Ts, creado_en: Ts, actualizado_en: Ts, version: Entero, fecha: Fecha, zona_horaria: Texto, duracion_segundos: Num]
    ),
    rel!(
        "notas_detalle",
        true,
        cols![id: Uuid, usuario_id: Uuid, titulo: Texto, contenido_md: Texto, creado_en: Ts, actualizado_en: Ts, version: Entero, cifrado: Texto, boveda_generacion: Uuid, proyecto_ids: ArrUuid, tarea_ids: ArrUuid]
    ),
    rel!(
        "partes_detalle",
        true,
        cols![id: Uuid, usuario_id: Uuid, jornada_id: Uuid, tarea_id: Uuid, inicio_en: Ts, fin_en: Ts, intervalo_redondeo_minutos: Entero, modo_redondeo: Texto, descripcion: Texto, eliminado_en: Ts, creado_en: Ts, actualizado_en: Ts, version: Entero, proyecto_id: Uuid, fecha: Fecha, zona_horaria: Texto, inicio_imputado_en: Ts, fin_imputado_en: Ts, duracion_real_segundos: Num, duracion_imputada_segundos: Num, odoo_id: Texto, odoo_url: Texto, imputado_en_odoo: Bool, imputacion_odoo_id: Uuid]
    ),
    rel!(
        "resumen_jornadas",
        true,
        cols![jornada_id: Uuid, usuario_id: Uuid, fecha: Fecha, zona_horaria: Texto, minutos_objetivo: Entero, segundos_reales: Num, segundos_imputados: Num, saldo_segundos: Num, partes_en_curso: Entero]
    ),
    rel!(
        "resumen_proyectos",
        true,
        cols![proyecto_id: Uuid, usuario_id: Uuid, segundos_reales: Num, segundos_imputados: Num]
    ),
    rel!(
        "resumen_semanas",
        true,
        cols![usuario_id: Uuid, lunes: Fecha, minutos_objetivo: Entero, segundos_reales: Num, segundos_imputados: Num, saldo_segundos: Num]
    ),
    rel!(
        "resumen_tareas",
        true,
        cols![tarea_id: Uuid, usuario_id: Uuid, proyecto_id: Uuid, segundos_reales: Num, segundos_imputados: Num]
    ),
];

/// Relaciones del esquema que NO se exponen por REST.
pub const RELACIONES_OCULTAS: [&str; 4] = [
    "instalacion",
    "privado_operaciones_cronometro",
    "privado_operaciones_fichajes",
    "privado_traspasos",
];

/// Busca una relación expuesta por nombre.
#[must_use]
pub fn relacion(nombre: &str) -> Option<&'static Relacion> {
    RELACIONES.iter().find(|r| r.nombre == nombre)
}

/// Tablas en orden de inserción para copias y fixtures (`chambapp_local.tablas_copia()`).
pub const TABLAS_COPIA: [&str; 16] = [
    "perfiles",
    "configuraciones_semanales",
    "dias_configuracion_semanal",
    "jornadas",
    "proyectos",
    "tareas",
    "imputaciones_odoo",
    "partes_horas",
    "fichajes",
    "ausencias",
    "descansos",
    "bovedas",
    "notas",
    "nota_proyectos",
    "nota_tareas",
    "credenciales",
];
