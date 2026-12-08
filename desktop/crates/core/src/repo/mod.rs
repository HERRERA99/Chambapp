//! Repositorios por tabla: la **única** vía de escritura sobre cada tabla.
//!
//! Cada repositorio aplica los "triggers" del anexo §8 (`validar_fila`, `sincronizar_imputacion_odoo`,
//! versiones y `actualizado_en`...), las restricciones que SQLite no expresa (regex, EXCLUDE) y, con
//! el nombre y el texto de Postgres, las que sí (NOT NULL y CHECK, comprobadas antes de escribir
//! y por orden alfabético como Postgres). El orden en cada escritura es el de Postgres:
//! triggers `BEFORE` -> `NOT NULL` -> `CHECK` -> índices (únicos y `EXCLUDE`) -> claves foráneas.
//!
//! Las filas se manejan como [`Fila`]: valores en el orden de columnas del catálogo
//! ([`crate::catalogo`]), con salida JSON (`to_jsonb`) y texto de registro de Postgres
//! (`Failing row contains (...)`).

pub mod ausencias;
pub mod bovedas;
pub mod configuraciones;
pub mod credenciales;
pub mod descansos;
pub mod fichajes;
pub mod imputaciones_odoo;
pub mod jornadas;
pub mod notas;
pub mod operaciones;
pub mod partes;
pub mod perfiles;
pub mod proyectos;
pub mod tareas;

use rusqlite::types::{Value as Sql, ValueRef};
use rusqlite::{OptionalExtension, Transaction, params_from_iter};
use serde_json::{Map, Value};

use crate::catalogo::{Relacion, Tipo};
use crate::jsonb;
use crate::pg::{recortar_valor, ts_pg};
use crate::rpc::error::{ClaseRestriccion, ErrorRpc, Violacion};
use crate::tiempo::formatear_timestamptz;

/// Valor de una celda.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Valor {
    /// `NULL`.
    Nulo,
    /// Entero (también `bool` 0/1 y `timestamptz` en µs).
    Entero(i64),
    /// Texto (uuid, fecha, JSON).
    Texto(String),
}

impl Valor {
    /// Texto desde un `&str`.
    #[must_use]
    pub fn texto(s: &str) -> Self {
        Self::Texto(s.to_owned())
    }

    /// Texto opcional (`None` -> `NULL`).
    #[must_use]
    pub fn texto_opt(s: Option<String>) -> Self {
        s.map_or(Self::Nulo, Self::Texto)
    }

    /// Entero opcional (`None` -> `NULL`).
    #[must_use]
    pub fn entero_opt(n: Option<i64>) -> Self {
        n.map_or(Self::Nulo, Self::Entero)
    }

    /// Booleano.
    #[must_use]
    pub fn booleano(b: bool) -> Self {
        Self::Entero(i64::from(b))
    }

    fn a_sql(&self) -> Sql {
        match self {
            Self::Nulo => Sql::Null,
            Self::Entero(n) => Sql::Integer(*n),
            Self::Texto(t) => Sql::Text(t.clone()),
        }
    }
}

/// Una fila de una tabla del catálogo.
#[derive(Debug, Clone)]
pub struct Fila {
    /// Tabla.
    pub rel: &'static Relacion,
    /// Valores, en el orden de `rel.columnas`.
    pub valores: Vec<Valor>,
}

impl Fila {
    /// Fila con todo a `NULL`.
    #[must_use]
    pub fn vacia(rel: &'static Relacion) -> Self {
        Self {
            rel,
            valores: vec![Valor::Nulo; rel.columnas.len()],
        }
    }

    fn indice(&self, col: &str) -> usize {
        self.rel
            .columnas
            .iter()
            .position(|c| c.nombre == col)
            .unwrap_or_else(|| panic!("columna {col} inexistente en {}", self.rel.nombre))
    }

    /// Valor de una columna.
    #[must_use]
    pub fn get(&self, col: &str) -> &Valor {
        &self.valores[self.indice(col)]
    }

    /// Asigna una columna.
    pub fn set(&mut self, col: &str, v: Valor) {
        let i = self.indice(col);
        self.valores[i] = v;
    }

    /// Texto de una columna (`None` si es `NULL`).
    #[must_use]
    pub fn texto(&self, col: &str) -> Option<&str> {
        match self.get(col) {
            Valor::Texto(t) => Some(t),
            _ => None,
        }
    }

    /// Entero de una columna (`None` si es `NULL`).
    #[must_use]
    pub fn entero(&self, col: &str) -> Option<i64> {
        match self.get(col) {
            Valor::Entero(n) => Some(*n),
            _ => None,
        }
    }

    /// `true` si la columna es `NULL`.
    #[must_use]
    pub fn es_nulo(&self, col: &str) -> bool {
        matches!(self.get(col), Valor::Nulo)
    }

    /// Booleano de una columna (`None` si es `NULL`).
    #[must_use]
    pub fn booleano(&self, col: &str) -> Option<bool> {
        self.entero(col).map(|n| n != 0)
    }

    fn de_fila(rel: &'static Relacion, f: &rusqlite::Row<'_>) -> rusqlite::Result<Self> {
        let mut valores = Vec::with_capacity(rel.columnas.len());
        for i in 0..rel.columnas.len() {
            valores.push(match f.get_ref(i)? {
                ValueRef::Null | ValueRef::Blob(_) => Valor::Nulo,
                ValueRef::Integer(n) => Valor::Entero(n),
                #[allow(clippy::cast_possible_truncation)]
                ValueRef::Real(x) => Valor::Entero(x as i64),
                ValueRef::Text(t) => Valor::Texto(String::from_utf8_lossy(t).into_owned()),
            });
        }
        Ok(Self { rel, valores })
    }

    /// `to_jsonb(fila)`: objeto con el formato de salida de PostgREST (anexo §4).
    #[must_use]
    pub fn a_json(&self) -> Value {
        let mut o = Map::new();
        for (c, v) in self.rel.columnas.iter().zip(&self.valores) {
            o.insert(c.nombre.to_owned(), json_de(c.tipo, v));
        }
        Value::Object(o)
    }

    /// Texto de registro de Postgres: `a, b, null, t, ...` (sin paréntesis) como en
    /// `Failing row contains (...)`; cada valor se recorta a 64 bytes.
    #[must_use]
    pub fn a_registro(&self) -> String {
        self.rel
            .columnas
            .iter()
            .zip(&self.valores)
            .map(|(c, v)| recortar_valor(&registro_de(c.tipo, v)))
            .collect::<Vec<_>>()
            .join(", ")
    }

    /// Primera fila de `SELECT <columnas> FROM <tabla> <donde>`.
    pub fn leer(
        tx: &Transaction<'_>,
        rel: &'static Relacion,
        donde: &str,
        params: &[Valor],
    ) -> Result<Option<Self>, ErrorRpc> {
        let sql = format!(
            "SELECT {} FROM \"{}\" {donde} LIMIT 1",
            lista(rel),
            rel.nombre
        );
        Ok(tx
            .query_row(
                &sql,
                params_from_iter(params.iter().map(Valor::a_sql)),
                |f| Self::de_fila(rel, f),
            )
            .optional()?)
    }

    /// Todas las filas de `SELECT <columnas> FROM <tabla> <donde>`.
    pub fn leer_todas(
        tx: &Transaction<'_>,
        rel: &'static Relacion,
        donde: &str,
        params: &[Valor],
    ) -> Result<Vec<Self>, ErrorRpc> {
        let sql = format!("SELECT {} FROM \"{}\" {donde}", lista(rel), rel.nombre);
        let mut st = tx.prepare(&sql)?;
        let filas = st
            .query_map(params_from_iter(params.iter().map(Valor::a_sql)), |f| {
                Self::de_fila(rel, f)
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(filas)
    }

    /// `INSERT` de la fila completa.
    pub fn insertar(&self, tx: &Transaction<'_>) -> Result<(), ErrorRpc> {
        let cols = lista(self.rel);
        let marcas = vec!["?"; self.valores.len()].join(", ");
        let sql = format!(
            "INSERT INTO \"{}\" ({cols}) VALUES ({marcas})",
            self.rel.nombre
        );
        tx.execute(
            &sql,
            params_from_iter(self.valores.iter().map(Valor::a_sql)),
        )?;
        Ok(())
    }

    /// `UPDATE` de todas las columnas salvo las de la clave `clave`, que filtran.
    pub fn actualizar(&self, tx: &Transaction<'_>, clave: &[&str]) -> Result<(), ErrorRpc> {
        let mut sets = Vec::new();
        let mut params: Vec<Sql> = Vec::new();
        for (c, v) in self.rel.columnas.iter().zip(&self.valores) {
            if !clave.contains(&c.nombre) {
                sets.push(format!("\"{}\" = ?", c.nombre));
                params.push(v.a_sql());
            }
        }
        let cond = clave
            .iter()
            .map(|c| {
                params.push(self.get(c).a_sql());
                format!("\"{c}\" = ?")
            })
            .collect::<Vec<_>>()
            .join(" AND ");
        let sql = format!(
            "UPDATE \"{}\" SET {} WHERE {cond}",
            self.rel.nombre,
            sets.join(", ")
        );
        tx.execute(&sql, params_from_iter(params))?;
        Ok(())
    }
}

fn lista(rel: &Relacion) -> String {
    rel.columnas
        .iter()
        .map(|c| format!("\"{}\"", c.nombre))
        .collect::<Vec<_>>()
        .join(", ")
}

fn json_de(tipo: Tipo, v: &Valor) -> Value {
    match (tipo, v) {
        (_, Valor::Nulo) => Value::Null,
        (Tipo::Bool, Valor::Entero(n)) => Value::Bool(*n != 0),
        (Tipo::Ts, Valor::Entero(n)) => {
            formatear_timestamptz(*n).map_or(Value::Null, Value::String)
        }
        (Tipo::Json | Tipo::ArrUuid, Valor::Texto(t)) => {
            serde_json::from_str(t).unwrap_or(Value::Null)
        }
        (_, Valor::Entero(n)) => Value::from(*n),
        (_, Valor::Texto(t)) => Value::String(t.clone()),
    }
}

fn registro_de(tipo: Tipo, v: &Valor) -> String {
    match (tipo, v) {
        (_, Valor::Nulo) => "null".to_owned(),
        (Tipo::Bool, Valor::Entero(n)) => (if *n == 0 { "f" } else { "t" }).to_owned(),
        (Tipo::Ts, Valor::Entero(n)) => ts_pg(*n),
        (Tipo::Json, Valor::Texto(t)) => {
            serde_json::from_str::<Value>(t).map_or_else(|_| t.clone(), |j| jsonb::texto(&j))
        }
        (_, Valor::Entero(n)) => n.to_string(),
        (_, Valor::Texto(t)) => t.clone(),
    }
}

/// Una restricción `CHECK`: `ok` sigue la lógica de tres valores de SQL (un resultado
/// desconocido, `NULL`, **pasa**).
pub struct Comprobacion {
    /// Nombre de la restricción en Postgres.
    pub nombre: &'static str,
    /// `false` solo si la expresión es falsa.
    pub ok: fn(&Fila) -> bool,
}

/// `NOT NULL` (23502): la primera columna obligatoria, en orden de columna, que sea `NULL`.
pub fn comprobar_no_nulos(fila: &Fila, nulables: &[&str]) -> Result<(), ErrorRpc> {
    for (c, v) in fila.rel.columnas.iter().zip(&fila.valores) {
        if matches!(v, Valor::Nulo) && !nulables.contains(&c.nombre) {
            return Err(ErrorRpc::Restriccion(Violacion {
                clase: ClaseRestriccion::NoNulo,
                mensaje: format!(
                    "null value in column \"{}\" of relation \"{}\" violates not-null constraint",
                    c.nombre, fila.rel.nombre
                ),
                detalle: Some(format!("Failing row contains ({}).", fila.a_registro())),
            }));
        }
    }
    Ok(())
}

/// `CHECK` (23514), por orden alfabético de nombre como Postgres.
pub fn comprobar_checks(fila: &Fila, checks: &[Comprobacion]) -> Result<(), ErrorRpc> {
    debug_assert!(checks.windows(2).all(|w| w[0].nombre < w[1].nombre));
    for c in checks {
        if !(c.ok)(fila) {
            return Err(ErrorRpc::Restriccion(Violacion {
                clase: ClaseRestriccion::Check,
                mensaje: format!(
                    "new row for relation \"{}\" violates check constraint \"{}\"",
                    fila.rel.nombre, c.nombre
                ),
                detalle: Some(format!("Failing row contains ({}).", fila.a_registro())),
            }));
        }
    }
    Ok(())
}

/// `UNIQUE` (23505).
#[must_use]
pub fn violacion_unica(nombre: &str, columnas: &[&str], valores: &[String]) -> ErrorRpc {
    ErrorRpc::Restriccion(Violacion {
        clase: ClaseRestriccion::Unica,
        mensaje: format!("duplicate key value violates unique constraint \"{nombre}\""),
        detalle: Some(format!(
            "Key ({})=({}) already exists.",
            columnas.join(", "),
            valores.join(", ")
        )),
    })
}

/// `FOREIGN KEY` (23503).
#[must_use]
pub fn violacion_foranea(
    tabla: &str,
    nombre: &str,
    columnas: &[&str],
    valores: &[String],
    tabla_padre: &str,
) -> ErrorRpc {
    ErrorRpc::Restriccion(Violacion {
        clase: ClaseRestriccion::Foranea,
        mensaje: format!(
            "insert or update on table \"{tabla}\" violates foreign key constraint \"{nombre}\""
        ),
        detalle: Some(format!(
            "Key ({})=({}) is not present in table \"{tabla_padre}\".",
            columnas.join(", "),
            valores.join(", ")
        )),
    })
}

/// Texto de un rango `[inicio, fin)` de `tstzrange` (el abierto no tiene extremo superior).
#[must_use]
pub fn rango_pg(inicio: i64, fin: Option<i64>) -> String {
    match fin {
        Some(f) => format!("[\"{}\",\"{}\")", ts_pg(inicio), ts_pg(f)),
        None => format!("[\"{}\",)", ts_pg(inicio)),
    }
}

/// `EXCLUDE` de solapes (23P01), con el texto de Postgres.
#[must_use]
pub fn violacion_exclusion(
    nombre: &str,
    usuario: &str,
    nuevo: (i64, Option<i64>),
    existente: (i64, Option<i64>),
) -> ErrorRpc {
    let clave = "(usuario_id, tstzrange(inicio_en, fin_en, '[)'::text))";
    ErrorRpc::Restriccion(Violacion {
        clase: ClaseRestriccion::Exclusion,
        mensaje: format!("conflicting key value violates exclusion constraint \"{nombre}\""),
        detalle: Some(format!(
            "Key {clave}=({usuario}, {}) conflicts with existing key {clave}=({usuario}, {}).",
            rango_pg(nuevo.0, nuevo.1),
            rango_pg(existente.0, existente.1)
        )),
    })
}

/// ¿Es `s` un texto de longitud (en caracteres, sin espacios de los extremos: `btrim`) dentro de
/// `[min, max]`? (`NULL` pasa.)
#[must_use]
pub fn longitud_btrim_ok(s: Option<&str>, min: usize, max: usize) -> bool {
    s.is_none_or(|t| {
        let n = t.trim_matches(' ').chars().count();
        n >= min && n <= max
    })
}
