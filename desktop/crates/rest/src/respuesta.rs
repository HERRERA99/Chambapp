//! Respuesta REST independiente de la librería HTTP.

/// `Content-Type` normal de PostgREST.
pub const CONTENT_TYPE_JSON: &str = "application/json; charset=utf-8";
/// `Content-Type` cuando se pidió un objeto único.
pub const CONTENT_TYPE_OBJETO: &str = "application/vnd.pgrst.object+json; charset=utf-8";
/// `Accept` que pide un objeto único (`.single()` de postgrest-js).
pub const ACCEPT_OBJETO: &str = "application/vnd.pgrst.object+json";

/// Respuesta lista para enviar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Respuesta {
    /// Estado HTTP.
    pub estado: u16,
    /// `Content-Type`.
    pub content_type: &'static str,
    /// `Content-Range`, si procede.
    pub content_range: Option<String>,
    /// Cuerpo (JSON; vacío en `OPTIONS`).
    pub cuerpo: String,
    /// Cabeceras adicionales (p. ej. `WWW-Authenticate: Bearer` en los 401).
    pub extra: Vec<(&'static str, &'static str)>,
}
