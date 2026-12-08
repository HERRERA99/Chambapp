//! Errores del núcleo.

use std::io;

use crate::migrar::ErrorMigracion;

/// Error al abrir o usar la base de datos.
#[derive(Debug, thiserror::Error)]
pub enum ErrorBase {
    /// Error de SQLite.
    #[error("error de la base de datos: {0}")]
    Sqlite(#[from] rusqlite::Error),
    /// Fallo de migración (ver [`ErrorMigracion`]).
    #[error(transparent)]
    Migracion(#[from] ErrorMigracion),
    /// Entrada/salida (crear el fichero de la base, etc.).
    #[error("error de entrada/salida: {0}")]
    Io(#[from] io::Error),
    /// La base existe pero no tiene el contenido esperado.
    #[error("{0}")]
    Inconsistente(String),
}
