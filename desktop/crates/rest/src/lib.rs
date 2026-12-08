//! `chambapp-rest`: la API REST compatible con PostgREST de Chambapp escritorio.
//!
//! Sustituye al contenedor `api` (PostgREST v13) de la edición Docker para el tráfico real de la
//! app, la extensión y el MCP (anexo §1 del plan):
//!
//! * lecturas `GET`/`HEAD /rest/v1/<tabla|vista>` con la gramática cerrada de [`consulta`]
//!   (cualquier otra cosa -> 400 `PGRST100`), tope de 1000 filas, `Content-Range`, orden de
//!   nulos de Postgres y los formatos de salida de PostgREST (anexo §4);
//! * `.single()` (`Accept: application/vnd.pgrst.object+json`): objeto, o 406 `PGRST116` si la
//!   cardinalidad no es 1; `.maybeSingle()` es una lectura normal (array);
//! * tabla o vista desconocida -> 404 `PGRST205`; `POST/PATCH/DELETE/PUT` sobre una tabla o
//!   vista -> 401 `42501` con `WWW-Authenticate: Bearer` (como Docker), salvo `ausencias` ->
//!   405 `PGRST105` (diferencia aceptada D10: Docker deja escribir `ausencias` a mano);
//! * RPC `chambapp_copia_estado`; cualquier otra -> 404 `PGRST202` (llegan en hitos 3-6).
//!
//! La entrada es una [`PeticionRest`] independiente del servidor HTTP: el crate `chambapp-server`
//! solo traduce `axum` <-> estas estructuras. `Authorization` y `apikey` no existen aquí.

pub mod consulta;
mod ejecutar;
pub mod error;
pub mod respuesta;

use chambapp_core::BaseDatos;
use chambapp_core::catalogo;

pub use error::ErrorRest;
pub use respuesta::Respuesta;

/// Petición REST ya separada de la capa HTTP.
#[derive(Debug, Clone)]
pub struct PeticionRest<'a> {
    /// Método HTTP en mayúsculas.
    pub metodo: &'a str,
    /// Ruta **después** de `/rest/v1/` (`proyectos`, `rpc/chambapp_copia_estado`, o vacía).
    pub ruta: &'a str,
    /// Query cruda (sin `?`).
    pub query: Option<&'a str>,
    /// Cabecera `Accept`.
    pub accept: Option<&'a str>,
    /// Cuerpo.
    pub cuerpo: &'a [u8],
}

/// Atiende una petición REST completa.
#[must_use]
pub fn manejar(bd: &BaseDatos, p: &PeticionRest<'_>) -> Respuesta {
    resolver(bd, p).unwrap_or_else(|e| e.respuesta())
}

fn resolver(bd: &BaseDatos, p: &PeticionRest<'_>) -> Result<Respuesta, ErrorRest> {
    let ruta = p.ruta.trim_matches('/');
    if ruta.is_empty() {
        return Err(ErrorRest::raiz_deshabilitada());
    }
    if let Some(funcion) = ruta.strip_prefix("rpc/") {
        return rpc(bd, p, funcion);
    }
    let rel = catalogo::relacion(ruta).ok_or_else(|| ErrorRest::tabla_inexistente(ruta))?;
    match p.metodo {
        "GET" | "HEAD" => {
            let consulta = consulta::analizar(p.query.unwrap_or(""))?;
            ejecutar::ejecutar(bd, rel, &consulta, p.accept)
        }
        "OPTIONS" => Ok(vacia()),
        // Docker: el rol `authenticated` solo tiene permisos de escritura sobre `ausencias`
        // (los clientes no los usan). Aquí `ausencias` responde 405 (diferencia aceptada D10);
        // el resto, el 401 `42501` que da PostgREST.
        otro if rel.nombre == "ausencias" => Err(ErrorRest::tabla_solo_lectura(otro, rel.nombre)),
        _ => Err(ErrorRest::sin_permiso(rel.nombre, rel.es_vista)),
    }
}

fn vacia() -> Respuesta {
    Respuesta {
        estado: 200,
        content_type: respuesta::CONTENT_TYPE_JSON,
        content_range: None,
        cuerpo: String::new(),
        extra: Vec::new(),
    }
}

/// Nombres de los argumentos de la petición RPC (ordenados), o error de JSON.
fn argumentos_rpc(p: &PeticionRest<'_>) -> Result<Vec<String>, ErrorRest> {
    if p.metodo == "GET" || p.metodo == "HEAD" {
        let mut nombres: Vec<String> = consulta::pares(p.query.unwrap_or(""))
            .into_iter()
            .map(|(k, _)| k)
            .collect();
        nombres.sort();
        nombres.dedup();
        return Ok(nombres);
    }
    if p.cuerpo.iter().all(u8::is_ascii_whitespace) {
        return Ok(Vec::new());
    }
    match serde_json::from_slice::<serde_json::Value>(p.cuerpo) {
        Ok(serde_json::Value::Object(o)) => {
            let mut nombres: Vec<String> = o.keys().cloned().collect();
            nombres.sort();
            Ok(nombres)
        }
        _ => Err(ErrorRest::json_invalido()),
    }
}

fn rpc(bd: &BaseDatos, p: &PeticionRest<'_>, funcion: &str) -> Result<Respuesta, ErrorRest> {
    match p.metodo {
        "OPTIONS" => return Ok(vacia()),
        "GET" | "HEAD" | "POST" => {}
        otro => return Err(ErrorRest::metodo_rpc(otro)),
    }
    let argumentos = argumentos_rpc(p)?;
    if funcion == "chambapp_copia_estado" && argumentos.is_empty() {
        let estado = bd
            .copia_estado()
            .map_err(|e| ErrorRest::interno(e.to_string()))?;
        return Ok(Respuesta {
            estado: 200,
            content_type: respuesta::CONTENT_TYPE_JSON,
            content_range: Some("0-0/*".to_owned()),
            cuerpo: estado.a_json(),
            extra: Vec::new(),
        });
    }
    // TODO(hitos 3-6): chambapp_operar, _imputaciones, _notas, _notas_tarea, _credenciales,
    // _boveda, _descansos, _calendario y las copias.
    Err(ErrorRest::funcion_inexistente(funcion, &argumentos))
}
