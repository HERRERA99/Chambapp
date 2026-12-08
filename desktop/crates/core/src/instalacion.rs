//! Instalación: identificador, generación de datos y perfil por defecto.
//!
//! Equivale a `chambapp_local.instalacion` y al usuario único de la edición local (el shim de
//! Docker crea `auth.users` con este uuid y el disparador `crear_perfil_auth` inserta el perfil
//! con los valores por defecto de `perfiles`).

use rusqlite::{OptionalExtension, Transaction};

use crate::error::ErrorBase;
use crate::reloj::{GeneradorId, Reloj};

/// Usuario único de la edición local (`LOCAL_USER_ID` en `src/lib/edition.ts`).
pub const USUARIO_LOCAL: &str = "00000000-0000-4000-8000-000000000001";

/// Resultado de `chambapp_copia_estado`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EstadoCopia {
    /// Identificador de la instalación.
    pub instalacion: String,
    /// Generación vigente de los datos.
    pub generacion: String,
}

impl EstadoCopia {
    /// JSON de la RPC: `{"instalacion":…,"generacion":…}`.
    #[must_use]
    pub fn a_json(&self) -> String {
        serde_json::json!({ "instalacion": self.instalacion, "generacion": self.generacion })
            .to_string()
    }
}

/// Si la base no tiene instalación, la crea junto con el perfil por defecto.
/// Devuelve `true` si la ha creado.
pub fn asegurar(
    tx: &Transaction<'_>,
    reloj: &dyn Reloj,
    ids: &dyn GeneradorId,
) -> Result<bool, ErrorBase> {
    let existe: Option<i64> = tx
        .query_row("SELECT unica FROM instalacion", [], |f| f.get(0))
        .optional()?;
    if existe.is_some() {
        return Ok(false);
    }
    let ahora = reloj.ahora_micros();
    tx.execute(
        "INSERT INTO instalacion (unica, id, generacion_datos, creado_en) VALUES (1, ?1, ?2, ?3)",
        (
            ids.nuevo().hyphenated().to_string(),
            ids.nuevo().hyphenated().to_string(),
            ahora,
        ),
    )?;
    // Valores por defecto de `perfiles` (nombre 'Usuario', Europe/Madrid, 15 min, 'superior').
    tx.execute(
        "INSERT INTO perfiles (id, creado_en, actualizado_en) VALUES (?1, ?2, ?2)",
        (USUARIO_LOCAL, ahora),
    )?;
    Ok(true)
}

/// Lee el estado (instalación y generación).
pub fn estado(tx: &Transaction<'_>) -> Result<EstadoCopia, ErrorBase> {
    tx.query_row("SELECT id, generacion_datos FROM instalacion", [], |f| {
        Ok(EstadoCopia {
            instalacion: f.get(0)?,
            generacion: f.get(1)?,
        })
    })
    .optional()?
    .ok_or_else(|| ErrorBase::Inconsistente("la base no tiene fila de instalación".into()))
}
