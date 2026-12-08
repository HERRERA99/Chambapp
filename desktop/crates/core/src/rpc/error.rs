//! Errores de las RPC, con el código y el estado que daría PostgREST v13.0.7 (anexo §3).

use std::fmt;

/// Error de una RPC o de una escritura.
#[derive(Debug)]
pub enum ErrorRpc {
    /// `raise exception 'CODIGO'` (SQLSTATE `P0001`): 400, el código va en `message`.
    Excepcion(String),
    /// `raise exception '...' using errcode = '42501'` (p. ej. `PERFIL_NO_DISPONIBLE`): 401 sin JWT.
    SinPermiso(String),
    /// `raise sqlstate 'PT409' using message = 'GENERACION_CAMBIADA'`: 409.
    GeneracionCambiada,
    /// Violación de una restricción (`NOT NULL`, `CHECK`, `UNIQUE`, `EXCLUDE`, `FOREIGN KEY`).
    Restriccion(Violacion),
    /// Error de conversión de tipo (`22P02`, `22007`, `22008`, `22003`, `22023`): 400.
    Tipo {
        /// SQLSTATE.
        code: &'static str,
        /// Mensaje de Postgres.
        mensaje: String,
        /// `hint` de Postgres (`Perhaps you need a different "datestyle" setting.`).
        pista: Option<&'static str>,
    },
    /// Acción reconocida pero aún sin portar. `TODO(hito 4)`: los fichajes de `operar`.
    NoImplementada(String),
    /// Fallo de SQLite no previsto.
    Base(rusqlite::Error),
}

/// Clase de restricción violada.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClaseRestriccion {
    /// `23502`.
    NoNulo,
    /// `23514`.
    Check,
    /// `23505`.
    Unica,
    /// `23P01`.
    Exclusion,
    /// `23503`.
    Foranea,
}

/// Violación de una restricción con el texto de Postgres.
#[derive(Debug, Clone)]
pub struct Violacion {
    /// Clase.
    pub clase: ClaseRestriccion,
    /// Mensaje (`new row for relation "t" violates check constraint "c"`...).
    pub mensaje: String,
    /// `details` (`Failing row contains (...)`, `Key (...)=(...) already exists.`).
    pub detalle: Option<String>,
}

impl Violacion {
    /// SQLSTATE.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self.clase {
            ClaseRestriccion::NoNulo => "23502",
            ClaseRestriccion::Check => "23514",
            ClaseRestriccion::Unica => "23505",
            ClaseRestriccion::Exclusion => "23P01",
            ClaseRestriccion::Foranea => "23503",
        }
    }

    /// Estado HTTP de PostgREST v13.0.7: `23503` y `23505` son 409; el resto de clase 23, 400.
    #[must_use]
    pub fn estado(&self) -> u16 {
        match self.clase {
            ClaseRestriccion::Unica | ClaseRestriccion::Foranea => 409,
            _ => 400,
        }
    }
}

impl ErrorRpc {
    /// `raise exception 'MENSAJE'`.
    #[must_use]
    pub fn excepcion(mensaje: impl Into<String>) -> Self {
        Self::Excepcion(mensaje.into())
    }

    /// SQLSTATE.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::Excepcion(_) => "P0001",
            Self::SinPermiso(_) => "42501",
            Self::GeneracionCambiada => "PT409",
            Self::Restriccion(v) => v.code(),
            Self::Tipo { code, .. } => code,
            Self::NoImplementada(_) => "CHAMBAPP501",
            Self::Base(_) => "XX000",
        }
    }

    /// Estado HTTP.
    #[must_use]
    pub fn estado(&self) -> u16 {
        match self {
            Self::Excepcion(_) | Self::Tipo { .. } => 400,
            Self::SinPermiso(_) => 401,
            Self::GeneracionCambiada => 409,
            Self::Restriccion(v) => v.estado(),
            Self::NoImplementada(_) => 501,
            Self::Base(_) => 500,
        }
    }

    /// `message` del cuerpo.
    #[must_use]
    pub fn mensaje(&self) -> String {
        match self {
            Self::Excepcion(m) | Self::SinPermiso(m) | Self::NoImplementada(m) => m.clone(),
            Self::GeneracionCambiada => "GENERACION_CAMBIADA".to_owned(),
            Self::Restriccion(v) => v.mensaje.clone(),
            Self::Tipo { mensaje, .. } => mensaje.clone(),
            Self::Base(e) => e.to_string(),
        }
    }

    /// `hint` del cuerpo.
    #[must_use]
    pub fn pista(&self) -> Option<String> {
        match self {
            Self::Tipo { pista, .. } => pista.map(str::to_owned),
            _ => None,
        }
    }

    /// `details` del cuerpo.
    #[must_use]
    pub fn detalle(&self) -> Option<String> {
        match self {
            Self::Restriccion(v) => v.detalle.clone(),
            _ => None,
        }
    }

    /// Quita el `details` de una violación de restricción: Postgres no lo emite cuando la
    /// tabla tiene seguridad por filas y la función se ejecuta con el rol del llamante
    /// (`ausencias` en `chambapp_calendario`).
    #[must_use]
    pub fn sin_detalle(self) -> Self {
        match self {
            Self::Restriccion(v) => Self::Restriccion(Violacion { detalle: None, ..v }),
            otro => otro,
        }
    }

    /// `true` si es exactamente `raise exception '<codigo>'`.
    #[must_use]
    pub fn es_excepcion(&self, codigo: &str) -> bool {
        matches!(self, Self::Excepcion(m) if m == codigo)
    }
}

impl fmt::Display for ErrorRpc {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} {}", self.code(), self.mensaje())
    }
}

impl std::error::Error for ErrorRpc {}

impl From<rusqlite::Error> for ErrorRpc {
    /// Las restricciones se comprueban en Rust antes de escribir (con el nombre y el texto de
    /// Postgres); una que aun así salte en SQLite es un fallo interno (500), salvo las únicas,
    /// que se traducen por columnas (segunda red).
    fn from(e: rusqlite::Error) -> Self {
        Self::Base(e)
    }
}

/// Atajo: `Err(ErrorRpc::excepcion(...))`.
pub fn excepcion<T>(mensaje: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(mensaje))
}
