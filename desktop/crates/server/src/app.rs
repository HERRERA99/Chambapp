//! Router y arranque del servidor.

use std::future::Future;
use std::io;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use axum::Router;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::header::{
    AUTHORIZATION, CACHE_CONTROL, CONTENT_LENGTH, CONTENT_TYPE, EXPIRES, HOST, LOCATION, ORIGIN,
};
use axum::http::{HeaderName, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::Response;
use chambapp_core::BaseDatos;
use chambapp_rest::{PeticionRest, Respuesta};
use tokio::net::TcpListener;
use tower_http::limit::RequestBodyLimitLayer;

use crate::emisor::{
    CABECERA_EMISOR, EmisorRecordatorios, VALOR_EMISOR_ESCRITORIO, origen_de_extension,
};
use crate::estaticos::Estaticos;
use crate::reglas;

/// Configuración del servidor.
#[derive(Clone)]
pub struct ConfigServidor {
    /// Puerto en el que se escucha (y que `Host`/`Origin` deben nombrar).
    pub puerto: u16,
    /// Origen de los ficheros estáticos.
    pub estaticos: Arc<dyn Estaticos>,
    /// Núcleo de datos. Con `None`, `/rest/v1/*` responde 503 (como en el hito 1).
    pub nucleo: Option<Arc<BaseDatos>>,
    /// Estado «ventana de escritorio capaz de notificar» (D9). Con el valor por defecto
    /// (siempre apagado) la cabecera de emisor nunca se envía.
    pub emisor: EmisorRecordatorios,
}

/// Errores de arranque del servidor.
#[derive(Debug, thiserror::Error)]
pub enum ErrorServidor {
    /// No se pudo abrir el puerto.
    #[error("no se puede escuchar en 127.0.0.1:{puerto}: {fuente}")]
    Enlazar {
        /// Puerto solicitado.
        puerto: u16,
        /// Error original.
        #[source]
        fuente: io::Error,
    },
    /// El `listener` recibido no está en `127.0.0.1` o su puerto no es el configurado.
    #[error("el servidor solo puede escuchar en 127.0.0.1:{esperado} (recibido {recibido})")]
    DireccionNoPermitida {
        /// Puerto configurado.
        esperado: u16,
        /// Dirección recibida.
        recibido: SocketAddr,
    },
    /// Fallo de entrada/salida al servir.
    #[error("error del servidor: {0}")]
    Io(#[from] io::Error),
}

/// Abre `127.0.0.1:<puerto>` (nunca otra interfaz).
pub async fn enlazar(puerto: u16) -> Result<TcpListener, ErrorServidor> {
    TcpListener::bind((Ipv4Addr::LOCALHOST, puerto))
        .await
        .map_err(|fuente| ErrorServidor::Enlazar { puerto, fuente })
}

/// Sirve hasta que `apagado` se resuelva. Comprueba que `listener` está en
/// `127.0.0.1:<config.puerto>`.
pub async fn servir(
    listener: TcpListener,
    config: ConfigServidor,
    apagado: impl Future<Output = ()> + Send + 'static,
) -> Result<(), ErrorServidor> {
    let local = listener.local_addr()?;
    if local.ip() != Ipv4Addr::LOCALHOST || local.port() != config.puerto {
        return Err(ErrorServidor::DireccionNoPermitida {
            esperado: config.puerto,
            recibido: local,
        });
    }
    tracing::info!("Chambapp escuchando en http://127.0.0.1:{}", config.puerto);
    axum::serve(listener, construir_router(config))
        .with_graceful_shutdown(apagado)
        .await?;
    Ok(())
}

#[derive(Clone)]
struct Estado {
    puerto: u16,
    estaticos: Arc<dyn Estaticos>,
    nucleo: Option<Arc<BaseDatos>>,
    emisor: EmisorRecordatorios,
}

/// Ruta ya normalizada (ver [`reglas::normalizar_ruta`]) de la petición.
#[derive(Clone)]
struct RutaNormalizada(String);

/// Construye el router con todas las reglas de nginx aplicadas.
///
/// Orden de las capas (de fuera adentro): cabeceras de seguridad → `Host` →
/// reglas por ruta (normalización, redirección y `Origin`) → límite de cuerpo →
/// despacho. Es el orden de fases de nginx (reescritura antes que contenido).
pub fn construir_router(config: ConfigServidor) -> Router {
    let estado = Estado {
        puerto: config.puerto,
        estaticos: config.estaticos,
        nucleo: config.nucleo,
        emisor: config.emisor,
    };
    Router::new()
        .fallback(despachar)
        .layer(RequestBodyLimitLayer::new(reglas::LIMITE_CUERPO))
        .layer(middleware::from_fn_with_state(
            estado.clone(),
            reglas_por_ruta,
        ))
        .layer(middleware::from_fn_with_state(
            estado.clone(),
            comprobar_host,
        ))
        .layer(middleware::from_fn(cabeceras_seguridad))
        .layer(middleware::from_fn_with_state(
            estado.clone(),
            cabecera_emisor,
        ))
        .with_state(estado)
}

fn valor(texto: &str) -> HeaderValue {
    HeaderValue::from_str(texto).expect("valor de cabecera ASCII fijo")
}

/// `add_header ... always`: todas las respuestas, también 403/404/413/503.
async fn cabeceras_seguridad(peticion: Request, siguiente: Next) -> Response {
    let mut respuesta = siguiente.run(peticion).await;
    let cabeceras = respuesta.headers_mut();
    for (nombre, contenido) in reglas::CABECERAS_SEGURIDAD {
        cabeceras.insert(HeaderName::from_static(nombre), valor(contenido));
    }
    respuesta
}

/// D9: mientras una ventana de escritorio pueda notificar, todas las respuestas a peticiones
/// con `Origin` de extensión (también 403 o 404) llevan `X-Chambapp-Emisor-Recordatorios`.
async fn cabecera_emisor(
    State(estado): State<Estado>,
    peticion: Request,
    siguiente: Next,
) -> Response {
    let de_extension =
        origen_de_extension(peticion.headers().get(ORIGIN).and_then(|v| v.to_str().ok()));
    let mut respuesta = siguiente.run(peticion).await;
    if de_extension && estado.emisor.activo() {
        respuesta.headers_mut().insert(
            HeaderName::from_static(CABECERA_EMISOR),
            valor(VALOR_EMISOR_ESCRITORIO),
        );
    }
    respuesta
}

fn cabecera_texto<'a>(peticion: &'a Request, nombre: &HeaderName) -> Option<&'a str> {
    peticion.headers().get(nombre).and_then(|v| v.to_str().ok())
}

/// `if ($chambapp_host_ok = 0) { return 403; }` (contexto `server`).
async fn comprobar_host(
    State(estado): State<Estado>,
    peticion: Request,
    siguiente: Next,
) -> Response {
    if reglas::host_permitido(cabecera_texto(&peticion, &HOST), estado.puerto) {
        siguiente.run(peticion).await
    } else {
        tracing::debug!("Host rechazado");
        error_html(StatusCode::FORBIDDEN)
    }
}

/// Normalización de la ruta, redirección de `/rest/v1`, `Origin` por ruta y
/// vaciado de `Authorization`/`apikey` (`proxy_set_header ... ""`).
async fn reglas_por_ruta(
    State(estado): State<Estado>,
    mut peticion: Request,
    siguiente: Next,
) -> Response {
    let Some(ruta) = reglas::normalizar_ruta(peticion.uri().path()) else {
        return error_html(StatusCode::BAD_REQUEST);
    };
    let origin = peticion
        .headers()
        .get(ORIGIN)
        .map(|v| String::from_utf8_lossy(v.as_bytes()).into_owned());
    let origin = origin.as_deref();

    if ruta == "/rest/v1" {
        // Ubicación de prefijo con `/` final y `proxy_pass`: nginx redirige (301).
        return redirigir_permanente("/rest/v1/");
    }
    if ruta.starts_with("/rest/v1/") {
        if !reglas::origin_rest_permitido(origin, estado.puerto) {
            tracing::debug!("Origin rechazado en /rest/v1/");
            return error_html(StatusCode::FORBIDDEN);
        }
        limpiar_credenciales(&mut peticion);
    } else if ruta == "/mcp" && reglas::origin_mcp_bloqueado(origin) {
        tracing::debug!("Origin rechazado en /mcp");
        return error_html(StatusCode::FORBIDDEN);
    }
    peticion.extensions_mut().insert(RutaNormalizada(ruta));
    siguiente.run(peticion).await
}

/// La API local no tiene usuarios: ninguna credencial del cliente llega al núcleo.
fn limpiar_credenciales(peticion: &mut Request) {
    peticion.headers_mut().remove(AUTHORIZATION);
    peticion.headers_mut().remove("apikey");
}

/// Tope de cuerpo que se lee para las RPC (el mismo que `client_max_body_size`).
const MAX_CUERPO: usize = reglas::LIMITE_CUERPO;

async fn despachar(State(estado): State<Estado>, peticion: Request) -> Response {
    let ruta = peticion
        .extensions()
        .get::<RutaNormalizada>()
        .map_or_else(|| "/".to_owned(), |r| r.0.clone());
    let metodo = peticion.method().clone();

    if ruta.starts_with("/rest/v1/") {
        let Some(nucleo) = estado.nucleo.clone() else {
            return json(
                StatusCode::SERVICE_UNAVAILABLE,
                r#"{"code":"CHAMBAPP_SIN_NUCLEO","message":"El núcleo de datos de Chambapp escritorio todavía no está disponible en esta versión."}"#,
            );
        };
        return rest(nucleo, &ruta, peticion).await;
    }
    if ruta == "/mcp" {
        return json(StatusCode::SERVICE_UNAVAILABLE, reglas::MCP_NO_DISPONIBLE);
    }
    // Clave del fichero: la ruta completa sin la barra inicial (`assets/app.js`).
    let rel = ruta.trim_start_matches('/');
    if ruta.starts_with("/downloads/") {
        // `try_files $uri =404`; `expires -1`.
        return estatico(&estado, &metodo, rel, Cache::SinCache, true, false);
    }
    if ruta.starts_with("/assets/") {
        // `try_files $uri =404`; `expires 1y`.
        return estatico(&estado, &metodo, rel, Cache::UnAnio, false, false);
    }
    // `try_files $uri /index.html` con `expires -1`.
    estatico(&estado, &metodo, rel, Cache::SinCache, false, true)
}

/// `/rest/v1/*`: traduce la petición HTTP al núcleo (`chambapp-rest`) y vuelve.
/// `Authorization` y `apikey` ya se quitaron en `reglas_por_ruta`.
async fn rest(nucleo: Arc<BaseDatos>, ruta: &str, peticion: Request) -> Response {
    let metodo = peticion.method().as_str().to_owned();
    let query = peticion.uri().query().map(str::to_owned);
    let accept = peticion
        .headers()
        .get(axum::http::header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let generacion = peticion
        .headers()
        .get("x-chambapp-generacion")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let sub = ruta.strip_prefix("/rest/v1/").unwrap_or("").to_owned();
    let Ok(cuerpo) = axum::body::to_bytes(peticion.into_body(), MAX_CUERPO).await else {
        return error_html(StatusCode::PAYLOAD_TOO_LARGE);
    };
    let es_head = metodo == "HEAD";
    let resultado = tokio::task::spawn_blocking(move || {
        chambapp_rest::manejar(
            &nucleo,
            &PeticionRest {
                metodo: &metodo,
                ruta: &sub,
                query: query.as_deref(),
                accept: accept.as_deref(),
                generacion: generacion.as_deref(),
                cuerpo: &cuerpo,
            },
        )
    })
    .await;
    match resultado {
        Ok(r) => respuesta_rest(r, es_head),
        Err(e) => {
            tracing::error!("fallo interno en /rest/v1: {e}");
            json(
                StatusCode::INTERNAL_SERVER_ERROR,
                r#"{"code":"XX000","details":null,"hint":null,"message":"internal error"}"#,
            )
        }
    }
}

fn respuesta_rest(r: Respuesta, es_head: bool) -> Response {
    let largo = r.cuerpo.len();
    let mut resp = Response::new(if es_head {
        Body::empty()
    } else {
        Body::from(r.cuerpo)
    });
    *resp.status_mut() =
        StatusCode::from_u16(r.estado).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    let cabeceras = resp.headers_mut();
    cabeceras.insert(CONTENT_TYPE, valor(r.content_type));
    cabeceras.insert(CONTENT_LENGTH, valor(&largo.to_string()));
    for (nombre, contenido) in r.extra {
        cabeceras.insert(HeaderName::from_static(nombre), valor(contenido));
    }
    if let Some(rango) = r.content_range {
        cabeceras.insert(HeaderName::from_static("content-range"), valor(&rango));
    }
    resp
}

#[derive(Clone, Copy)]
enum Cache {
    UnAnio,
    SinCache,
}

fn estatico(
    estado: &Estado,
    metodo: &Method,
    ruta: &str,
    cache: Cache,
    es_descarga: bool,
    respaldo_spa: bool,
) -> Response {
    let ruta_fichero = ruta.trim_end_matches('/');
    let hallado = if ruta.ends_with('/') {
        None // un directorio no es un fichero para `try_files $uri`
    } else {
        estado
            .estaticos
            .leer(ruta_fichero)
            .map(|d| (ruta_fichero, d))
    };
    let (nombre, datos) = match hallado {
        Some(par) => par,
        None if respaldo_spa => match estado.estaticos.leer("index.html") {
            Some(d) => ("index.html", d),
            // nginx: ciclo de redirección interna (500) si falta el índice.
            None => return error_html(StatusCode::INTERNAL_SERVER_ERROR),
        },
        None => return error_html(StatusCode::NOT_FOUND),
    };
    if metodo != Method::GET && metodo != Method::HEAD {
        return error_html(StatusCode::METHOD_NOT_ALLOWED);
    }

    let tipo = if es_descarga {
        tipo_descarga(nombre)
    } else {
        mime_guess::from_path(nombre)
            .first_raw()
            .unwrap_or("application/octet-stream")
    };
    let largo = datos.len();
    let cuerpo = if metodo == Method::HEAD {
        Body::empty()
    } else {
        Body::from(datos)
    };
    let mut respuesta = Response::new(cuerpo);
    let cabeceras = respuesta.headers_mut();
    cabeceras.insert(CONTENT_TYPE, valor(tipo));
    cabeceras.insert(CONTENT_LENGTH, valor(&largo.to_string()));
    // `expires` solo actúa sobre respuestas 200 (aquí lo son todas las llegadas).
    let ahora = SystemTime::now();
    match cache {
        Cache::UnAnio => {
            cabeceras.insert(
                CACHE_CONTROL,
                valor(&format!("max-age={}", reglas::SEGUNDOS_UN_ANIO)),
            );
            cabeceras.insert(
                EXPIRES,
                valor(&httpdate::fmt_http_date(
                    ahora + Duration::from_secs(reglas::SEGUNDOS_UN_ANIO),
                )),
            );
        }
        Cache::SinCache => {
            cabeceras.insert(CACHE_CONTROL, valor("no-cache"));
            cabeceras.insert(
                EXPIRES,
                valor(&httpdate::fmt_http_date(ahora - Duration::from_secs(1))),
            );
        }
    }
    respuesta
}

/// `types { zip; xpi; json }` de `/downloads/`; el resto, el tipo por defecto.
fn tipo_descarga(nombre: &str) -> &'static str {
    let ext = nombre.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
    match ext.as_deref() {
        Some("zip") => "application/zip",
        Some("xpi") => "application/x-xpinstall",
        Some("json") => "application/json",
        _ => "application/octet-stream",
    }
}

fn json(estado: StatusCode, cuerpo: &'static str) -> Response {
    let mut r = Response::new(Body::from(cuerpo));
    *r.status_mut() = estado;
    r.headers_mut()
        .insert(CONTENT_TYPE, valor("application/json"));
    r
}

fn redirigir_permanente(destino: &str) -> Response {
    let mut r = error_html(StatusCode::MOVED_PERMANENTLY);
    r.headers_mut().insert(LOCATION, valor(destino));
    r
}

/// Página de error mínima en HTML, como las de nginx (sin versión ni nombre).
fn error_html(estado: StatusCode) -> Response {
    let titulo = format!(
        "{} {}",
        estado.as_u16(),
        estado.canonical_reason().unwrap_or("Error")
    );
    let cuerpo = format!(
        "<html>\r\n<head><title>{titulo}</title></head>\r\n<body>\r\n<center><h1>{titulo}</h1></center>\r\n</body>\r\n</html>\r\n"
    );
    let mut r = Response::new(Body::from(cuerpo));
    *r.status_mut() = estado;
    r.headers_mut().insert(CONTENT_TYPE, valor("text/html"));
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limpiar_credenciales_vacia_authorization_y_apikey() {
        let mut peticion = Request::builder()
            .header(AUTHORIZATION, "Bearer x")
            .header("apikey", "k")
            .header("x-otra", "1")
            .body(Body::empty())
            .unwrap();
        limpiar_credenciales(&mut peticion);
        assert!(peticion.headers().get(AUTHORIZATION).is_none());
        assert!(peticion.headers().get("apikey").is_none());
        assert!(peticion.headers().get("x-otra").is_some());
    }
}
