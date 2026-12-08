//! Errores con el formato de PostgREST (anexo §3 y capturas de conformidad).

use crate::respuesta::{CONTENT_TYPE_JSON, Respuesta};

/// Error HTTP con cuerpo `{"code","details","hint","message"}`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ErrorRest {
    /// Estado HTTP.
    pub estado: u16,
    /// Código (`PGRST100`, `42703`...).
    pub code: &'static str,
    /// Mensaje.
    pub message: String,
    /// Detalles.
    pub details: Option<String>,
    /// Pista.
    pub hint: Option<String>,
}

impl ErrorRest {
    fn nuevo(estado: u16, code: &'static str, message: String, details: Option<String>) -> Self {
        Self {
            estado,
            code,
            message,
            details,
            hint: None,
        }
    }

    /// `PGRST100`: consulta fuera de la gramática (400).
    #[must_use]
    pub fn gramatica(message: impl Into<String>, details: impl Into<String>) -> Self {
        Self::nuevo(400, "PGRST100", message.into(), Some(details.into()))
    }

    /// `42703`: columna inexistente (400).
    #[must_use]
    pub fn columna_inexistente(relacion: &str, columna: &str) -> Self {
        Self::nuevo(
            400,
            "42703",
            format!("column {relacion}.{columna} does not exist"),
            None,
        )
    }

    /// `22P02` / `22007`: valor con sintaxis inválida para el tipo (400).
    #[must_use]
    pub fn sintaxis_tipo(code: &'static str, tipo: &str, valor: &str) -> Self {
        Self::nuevo(
            400,
            code,
            format!("invalid input syntax for type {tipo}: \"{valor}\""),
            None,
        )
    }

    /// `PGRST116`: cardinalidad distinta de uno con `Accept` de objeto (406).
    #[must_use]
    pub fn cardinalidad(filas: usize) -> Self {
        Self::nuevo(
            406,
            "PGRST116",
            "Cannot coerce the result to a single JSON object".into(),
            Some(format!("The result contains {filas} rows")),
        )
    }

    /// `PGRST205`: tabla o vista desconocida (404).
    #[must_use]
    pub fn tabla_inexistente(nombre: &str) -> Self {
        Self::nuevo(
            404,
            "PGRST205",
            format!("Could not find the table 'public.{nombre}' in the schema cache"),
            None,
        )
    }

    /// `42501`: escritura REST directa sobre una tabla o vista sin permiso de escritura para
    /// `authenticated` (401 sin JWT, como PostgREST en Docker).
    #[must_use]
    pub fn sin_permiso(relacion: &str, es_vista: bool) -> Self {
        let clase = if es_vista { "view" } else { "table" };
        Self::nuevo(
            401,
            "42501",
            format!("permission denied for {clase} {relacion}"),
            None,
        )
    }

    /// `PGRST105`: escritura REST directa sobre una tabla (405). Diferencia aceptada D10.
    #[must_use]
    pub fn tabla_solo_lectura(metodo: &str, nombre: &str) -> Self {
        Self::nuevo(
            405,
            "PGRST105",
            format!(
                "Cannot use the {metodo} method on 'public.{nombre}': the local API is read-only; use the RPC functions"
            ),
            None,
        )
    }

    /// `PGRST101`: método no admitido en RPC (405).
    #[must_use]
    pub fn metodo_rpc(metodo: &str) -> Self {
        Self::nuevo(
            405,
            "PGRST101",
            format!("Cannot use the {metodo} method on RPC"),
            None,
        )
    }

    /// `PGRST102`: cuerpo vacío o JSON inválido (400).
    #[must_use]
    pub fn json_invalido() -> Self {
        Self::nuevo(400, "PGRST102", "Empty or invalid json".into(), None)
    }

    /// `PGRST126`: la raíz no devuelve metadatos (404).
    #[must_use]
    pub fn raiz_deshabilitada() -> Self {
        Self::nuevo(
            404,
            "PGRST126",
            "Root endpoint metadata is disabled".into(),
            None,
        )
    }

    /// `PGRST202`: función desconocida o con otros argumentos (404).
    #[must_use]
    pub fn funcion_inexistente(nombre: &str, argumentos: &[String]) -> Self {
        let (firma, buscada) = if argumentos.is_empty() {
            (
                "without parameters".to_owned(),
                "without parameters".to_owned(),
            )
        } else if argumentos.len() == 1 {
            (
                format!("({})", argumentos[0]),
                format!("with parameter {}", argumentos[0]),
            )
        } else {
            (
                format!("({})", argumentos.join(", ")),
                format!("with parameters {}", argumentos.join(", ")),
            )
        };
        let mensaje = if argumentos.is_empty() {
            format!("Could not find the function public.{nombre} {firma} in the schema cache")
        } else {
            format!("Could not find the function public.{nombre}{firma} in the schema cache")
        };
        Self::nuevo(
            404,
            "PGRST202",
            mensaje,
            Some(format!(
                "Searched for the function public.{nombre} {buscada} or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache."
            )),
        )
    }

    /// Error de una RPC con su SQLSTATE, estado y texto de PostgREST v13.0.7 (anexo §3).
    #[must_use]
    pub fn de_rpc(e: &chambapp_core::rpc::ErrorRpc) -> Self {
        let code: &'static str = e.code();
        Self {
            estado: e.estado(),
            code,
            message: e.mensaje(),
            details: e.detalle(),
            hint: e.pista(),
        }
    }

    /// Fallo interno (500).
    #[must_use]
    pub fn interno(message: impl Into<String>) -> Self {
        Self::nuevo(500, "XX000", message.into(), None)
    }

    /// Cuerpo JSON.
    #[must_use]
    pub fn cuerpo(&self) -> String {
        serde_json::json!({
            "code": self.code, "details": self.details, "hint": self.hint, "message": self.message,
        })
        .to_string()
    }

    /// Respuesta HTTP.
    #[must_use]
    pub fn respuesta(&self) -> Respuesta {
        Respuesta {
            estado: self.estado,
            content_type: CONTENT_TYPE_JSON,
            content_range: None,
            cuerpo: self.cuerpo(),
            extra: if self.estado == 401 {
                vec![("www-authenticate", "Bearer")]
            } else {
                Vec::new()
            },
        }
    }
}

impl std::fmt::Display for ErrorRest {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} {}", self.code, self.message)
    }
}

impl std::error::Error for ErrorRest {}

impl From<rusqlite::Error> for ErrorRest {
    fn from(e: rusqlite::Error) -> Self {
        Self::interno(e.to_string())
    }
}
