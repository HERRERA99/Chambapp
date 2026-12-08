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
    /// Cabecera `X-Chambapp-Generacion` (solo la leen las RPC de escritura).
    pub generacion: Option<&'a str>,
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
    if let Some(rpc_accion) = RPC_ACCION.iter().find(|r| r.nombre == funcion)
        && p.metodo == "POST"
        && argumentos_accion_validos(&argumentos)
    {
        return llamar_accion(bd, p, rpc_accion.ejecutar);
    }
    // TODO(hito 6): las copias (`chambapp_copia_exportar` / `_importar`).
    let mut error = ErrorRest::funcion_inexistente(funcion, &argumentos);
    if RPC_ACCION.iter().any(|r| r.nombre == funcion) {
        // PostgREST sugiere la firma real cuando el nombre existe con otros argumentos.
        error.hint = Some(format!(
            "Perhaps you meant to call the function public.{funcion}(p_accion, p_datos)"
        ));
    }
    Err(error)
}

/// Cuerpo de una RPC `(p_accion, p_datos)`: núcleo de escritura con la generación y los datos.
type EjecutarAccion = fn(
    &BaseDatos,
    Option<&str>,
    Option<&str>,
    Option<&serde_json::Value>,
) -> Result<serde_json::Value, chambapp_core::rpc::ErrorRpc>;

/// RPC públicas con la firma `(p_accion text, p_datos jsonb default '{}')`.
struct RpcAccion {
    nombre: &'static str,
    ejecutar: EjecutarAccion,
}

const RPC_ACCION: [RpcAccion; 8] = [
    RpcAccion {
        nombre: "chambapp_operar",
        ejecutar: chambapp_core::rpc::operar::operar,
    },
    RpcAccion {
        nombre: "chambapp_imputaciones",
        ejecutar: chambapp_core::rpc::imputaciones::imputaciones,
    },
    RpcAccion {
        nombre: "chambapp_descansos",
        ejecutar: chambapp_core::rpc::descansos::descansos,
    },
    RpcAccion {
        nombre: "chambapp_calendario",
        ejecutar: chambapp_core::rpc::calendario::calendario,
    },
    RpcAccion {
        nombre: "chambapp_boveda",
        ejecutar: chambapp_core::rpc::boveda::boveda,
    },
    RpcAccion {
        nombre: "chambapp_notas",
        ejecutar: chambapp_core::rpc::notas::notas,
    },
    RpcAccion {
        nombre: "chambapp_notas_tarea",
        ejecutar: chambapp_core::rpc::notas::notas_tarea,
    },
    RpcAccion {
        nombre: "chambapp_credenciales",
        ejecutar: chambapp_core::rpc::credenciales::credenciales,
    },
];

/// `(p_accion text, p_datos jsonb default '{}')`: `p_accion` obligatorio.
fn argumentos_accion_validos(nombres: &[String]) -> bool {
    nombres.iter().any(|n| n == "p_accion")
        && nombres.iter().all(|n| n == "p_accion" || n == "p_datos")
}

/// Texto de `p_accion` (`None` si es `null`).
fn texto_accion(v: &serde_json::Value) -> Option<String> {
    match v {
        serde_json::Value::Null => None,
        serde_json::Value::String(s) => Some(s.clone()),
        otro => Some(otro.to_string()),
    }
}

fn llamar_accion(
    bd: &BaseDatos,
    p: &PeticionRest<'_>,
    ejecutar: EjecutarAccion,
) -> Result<Respuesta, ErrorRest> {
    let cuerpo: serde_json::Value =
        serde_json::from_slice(p.cuerpo).map_err(|_| ErrorRest::json_invalido())?;
    let accion = cuerpo.get("p_accion").and_then(texto_accion);
    let datos = match cuerpo.get("p_datos") {
        None => Some(serde_json::json!({})),
        Some(serde_json::Value::Null) => None,
        Some(d) => Some(d.clone()),
    };
    let resultado = ejecutar(bd, p.generacion, accion.as_deref(), datos.as_ref())
        .map_err(|e| ErrorRest::de_rpc(&e))?;
    Ok(Respuesta {
        estado: 200,
        content_type: respuesta::CONTENT_TYPE_JSON,
        content_range: Some("0-0/*".to_owned()),
        cuerpo: chambapp_core::jsonb::texto(&resultado),
        extra: Vec::new(),
    })
}
