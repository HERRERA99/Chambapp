//! Una prueba por cada regla de `docker/web/default.conf.template`.
//!
//! Donde es posible, los valores esperados se leen de la propia plantilla de
//! nginx, de modo que si cambia y el servidor no, las pruebas fallan.

use std::fs;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, Response, StatusCode, header};
use chambapp_server::estaticos::DirEstaticos;
use chambapp_server::{ConfigServidor, construir_router, enlazar, servir};
use http_body_util::BodyExt;
use tower::ServiceExt;

const PUERTO: u16 = 47800;
const HOST: &str = "127.0.0.1:47800";
const PLANTILLA: &str = include_str!("../../../../docker/web/default.conf.template");

struct Entorno {
    // Mantiene viva la carpeta temporal.
    _tmp: tempfile::TempDir,
    router: Router,
}

fn entorno() -> Entorno {
    let tmp = tempfile::tempdir().unwrap();
    let raiz = tmp.path();
    fs::create_dir_all(raiz.join("assets")).unwrap();
    fs::create_dir_all(raiz.join("downloads")).unwrap();
    fs::write(raiz.join("index.html"), "<html>INDICE</html>").unwrap();
    fs::write(raiz.join("favicon.svg"), "<svg/>").unwrap();
    fs::write(raiz.join("assets/app-123.js"), "console.log(1)").unwrap();
    fs::write(raiz.join("downloads/ext.zip"), "ZIP").unwrap();
    fs::write(raiz.join("downloads/ext.xpi"), "XPI").unwrap();
    fs::write(raiz.join("downloads/extension.json"), "{}").unwrap();
    fs::write(raiz.join("downloads/notas.txt"), "x").unwrap();
    let router = construir_router(ConfigServidor {
        puerto: PUERTO,
        estaticos: Arc::new(DirEstaticos::new(raiz)),
        nucleo: None,
        emisor: chambapp_server::EmisorRecordatorios::default(),
    });
    Entorno { _tmp: tmp, router }
}

fn peticion(metodo: Method, ruta: &str, host: Option<&str>, origin: Option<&str>) -> Request<Body> {
    let mut b = Request::builder().method(metodo).uri(ruta);
    if let Some(h) = host {
        b = b.header(header::HOST, h);
    }
    if let Some(o) = origin {
        b = b.header(header::ORIGIN, o);
    }
    b.body(Body::empty()).unwrap()
}

async fn pedir(e: &Entorno, metodo: Method, ruta: &str, origin: Option<&str>) -> Response<Body> {
    e.router
        .clone()
        .oneshot(peticion(metodo, ruta, Some(HOST), origin))
        .await
        .unwrap()
}

async fn get(e: &Entorno, ruta: &str) -> Response<Body> {
    pedir(e, Method::GET, ruta, None).await
}

async fn texto(r: Response<Body>) -> String {
    String::from_utf8(r.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap()
}

fn cabecera<'a>(r: &'a Response<Body>, nombre: &str) -> Option<&'a str> {
    r.headers().get(nombre).map(|v| v.to_str().unwrap())
}

/// Pares `add_header NOMBRE "VALOR" always;` de la plantilla de nginx.
fn cabeceras_de_nginx() -> Vec<(String, String)> {
    PLANTILLA
        .lines()
        .filter_map(|l| l.trim().strip_prefix("add_header "))
        .map(|l| {
            let (nombre, resto) = l.split_once(' ').unwrap();
            let valor = resto
                .strip_prefix('"')
                .unwrap()
                .strip_suffix("\" always;")
                .unwrap();
            (nombre.to_ascii_lowercase(), valor.to_owned())
        })
        .collect()
}

fn verificar_cabeceras_seguridad(r: &Response<Body>) {
    let esperadas = cabeceras_de_nginx();
    assert_eq!(esperadas.len(), 6, "la plantilla debe tener 6 add_header");
    for (nombre, valor) in esperadas {
        assert_eq!(cabecera(r, &nombre), Some(valor.as_str()), "{nombre}");
    }
}

fn verificar_sin_cors(r: &Response<Body>) {
    for (nombre, _) in r.headers() {
        assert!(
            !nombre.as_str().starts_with("access-control-"),
            "cabecera CORS inesperada: {nombre}"
        );
    }
}

// ---------------------------------------------------------------- Host

#[tokio::test]
async fn host_permitido_127_y_localhost() {
    let e = entorno();
    for host in ["127.0.0.1:47800", "localhost:47800"] {
        let r = e
            .router
            .clone()
            .oneshot(peticion(Method::GET, "/", Some(host), None))
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::OK, "{host}");
    }
}

#[tokio::test]
async fn host_no_permitido_da_403_en_todas_las_rutas() {
    let e = entorno();
    let hosts = [
        Some("127.0.0.1"),
        Some("127.0.0.1:47801"),
        Some("localhost"),
        Some("evil.example:47800"),
        Some("[::1]:47800"),
        None,
    ];
    for host in hosts {
        for ruta in [
            "/",
            "/assets/app-123.js",
            "/rest/v1/x",
            "/mcp",
            "/downloads/ext.zip",
        ] {
            let r = e
                .router
                .clone()
                .oneshot(peticion(Method::GET, ruta, host, None))
                .await
                .unwrap();
            assert_eq!(r.status(), StatusCode::FORBIDDEN, "{host:?} {ruta}");
            verificar_cabeceras_seguridad(&r);
        }
    }
}

// ---------------------------------------------------------- Origin /rest/

#[tokio::test]
async fn origin_rest_permitidos() {
    let e = entorno();
    let permitidos = [
        None,
        Some(""),
        Some("http://127.0.0.1:47800"),
        Some("http://localhost:47800"),
        Some("chrome-extension://bpaahhebkaiaihnkjhgnkojhagpaepoc"),
        Some("moz-extension://01234567-89ab-cdef-0123-456789abcdef"),
    ];
    for origin in permitidos {
        let r = pedir(&e, Method::GET, "/rest/v1/tabla", origin).await;
        assert_eq!(r.status(), StatusCode::SERVICE_UNAVAILABLE, "{origin:?}");
    }
}

#[tokio::test]
async fn origin_rest_rechazados() {
    let e = entorno();
    let rechazados = [
        "http://evil.example",
        "https://127.0.0.1:47800",
        "http://127.0.0.1:47801",
        "null",
        "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "moz-extension://no-es-uuid",
        "moz-extension://01234567-89ab-cdef-0123-456789abcdefX",
    ];
    for origin in rechazados {
        for metodo in [Method::GET, Method::POST, Method::OPTIONS] {
            let r = pedir(&e, metodo.clone(), "/rest/v1/tabla", Some(origin)).await;
            assert_eq!(r.status(), StatusCode::FORBIDDEN, "{metodo} {origin}");
            verificar_cabeceras_seguridad(&r);
        }
    }
}

#[tokio::test]
async fn origin_no_se_comprueba_fuera_de_rest_y_mcp() {
    let e = entorno();
    let r = pedir(&e, Method::GET, "/", Some("http://evil.example")).await;
    assert_eq!(r.status(), StatusCode::OK);
}

#[tokio::test]
async fn rest_responde_503_json_sin_nucleo() {
    let e = entorno();
    let r = pedir(&e, Method::POST, "/rest/v1/rpc/algo", None).await;
    assert_eq!(r.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(cabecera(&r, "content-type"), Some("application/json"));
    let cuerpo: serde_json_mini::Valor = serde_json_mini::analizar(&texto(r).await);
    assert_eq!(cuerpo.code, "CHAMBAPP_SIN_NUCLEO");
    assert_ne!(cuerpo.message, "");
}

#[tokio::test]
async fn rest_sin_barra_final_redirige_como_nginx() {
    let e = entorno();
    let r = get(&e, "/rest/v1").await;
    assert_eq!(r.status(), StatusCode::MOVED_PERMANENTLY);
    assert_eq!(cabecera(&r, "location"), Some("/rest/v1/"));
}

// ------------------------------------------------------------------ /mcp

#[tokio::test]
async fn mcp_rechaza_origenes_web_extension_y_null() {
    let e = entorno();
    let rechazados = [
        "http://127.0.0.1:47800",
        "http://localhost:47800",
        "https://example.com",
        "HTTPS://EXAMPLE.COM",
        "chrome-extension://bpaahhebkaiaihnkjhgnkojhagpaepoc",
        "moz-extension://01234567-89ab-cdef-0123-456789abcdef",
        "safari-web-extension://x",
        "null",
        "NULL",
    ];
    for origin in rechazados {
        let r = pedir(&e, Method::POST, "/mcp", Some(origin)).await;
        assert_eq!(r.status(), StatusCode::FORBIDDEN, "{origin}");
        verificar_cabeceras_seguridad(&r);
    }
}

#[tokio::test]
async fn mcp_sin_origin_responde_el_503_jsonrpc_de_nginx() {
    let e = entorno();
    // Cuerpo esperado, leído de `@mcp_unavailable` en la plantilla.
    let esperado = PLANTILLA
        .split("return 503 '")
        .nth(1)
        .unwrap()
        .split("';")
        .next()
        .unwrap();
    for origin in [None, Some("")] {
        let r = pedir(&e, Method::POST, "/mcp", origin).await;
        assert_eq!(r.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(cabecera(&r, "content-type"), Some("application/json"));
        verificar_cabeceras_seguridad(&r);
        assert_eq!(texto(r).await, esperado);
    }
}

#[tokio::test]
async fn mcp_es_ubicacion_exacta() {
    let e = entorno();
    // `location = /mcp`: `/mcp/` y `/mcpx` caen en la SPA.
    for ruta in ["/mcp/", "/mcpx"] {
        let r = get(&e, ruta).await;
        assert_eq!(r.status(), StatusCode::OK, "{ruta}");
        assert_eq!(texto(r).await, "<html>INDICE</html>");
    }
    // Y la cadena de consulta no cuenta.
    let r = get(&e, "/mcp?a=b").await;
    assert_eq!(r.status(), StatusCode::SERVICE_UNAVAILABLE);
}

// ------------------------------------------------- Cabeceras y CORS

#[tokio::test]
async fn cabeceras_de_seguridad_en_toda_respuesta() {
    let e = entorno();
    for ruta in [
        "/",
        "/index.html",
        "/assets/app-123.js",
        "/assets/no-existe.js",
        "/downloads/ext.zip",
        "/downloads/no-existe.zip",
        "/rest/v1/x",
        "/mcp",
        "/cualquier/ruta",
    ] {
        let r = get(&e, ruta).await;
        verificar_cabeceras_seguridad(&r);
    }
}

#[tokio::test]
async fn csp_es_el_literal_de_nginx() {
    let e = entorno();
    let r = get(&e, "/").await;
    assert_eq!(
        cabecera(&r, "content-security-policy"),
        Some(
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self'; connect-src 'self' https://nagerholidays.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
        )
    );
}

#[tokio::test]
async fn sin_cors_nunca() {
    let e = entorno();
    let origenes = [
        None,
        Some("http://127.0.0.1:47800"),
        Some("chrome-extension://bpaahhebkaiaihnkjhgnkojhagpaepoc"),
        Some("http://evil.example"),
    ];
    for origin in origenes {
        for metodo in [Method::GET, Method::OPTIONS] {
            for ruta in ["/", "/rest/v1/x", "/mcp", "/assets/app-123.js"] {
                let r = pedir(&e, metodo.clone(), ruta, origin).await;
                verificar_sin_cors(&r);
            }
        }
    }
}

// ------------------------------------------------------ Límite de cuerpo

#[tokio::test]
async fn el_limite_de_cuerpo_es_64_mib_como_nginx() {
    assert!(PLANTILLA.contains("client_max_body_size 64m;"));
    let e = entorno();
    let limite = 64 * 1024 * 1024;
    let con_largo = |n: usize| {
        Request::builder()
            .method(Method::POST)
            .uri("/rest/v1/rpc/chambapp_copia_importar")
            .header(header::HOST, HOST)
            .header(header::CONTENT_LENGTH, n.to_string())
            .body(Body::empty())
            .unwrap()
    };
    let r = e.router.clone().oneshot(con_largo(limite)).await.unwrap();
    assert_eq!(r.status(), StatusCode::SERVICE_UNAVAILABLE);
    let r = e
        .router
        .clone()
        .oneshot(con_largo(limite + 1))
        .await
        .unwrap();
    assert_eq!(r.status(), StatusCode::PAYLOAD_TOO_LARGE);
    verificar_cabeceras_seguridad(&r);
}

#[tokio::test]
async fn el_host_se_comprueba_antes_que_el_limite() {
    let e = entorno();
    let peticion = Request::builder()
        .method(Method::POST)
        .uri("/rest/v1/x")
        .header(header::HOST, "evil.example")
        .header(header::CONTENT_LENGTH, (64 * 1024 * 1024 + 1).to_string())
        .body(Body::empty())
        .unwrap();
    let r = e.router.clone().oneshot(peticion).await.unwrap();
    assert_eq!(r.status(), StatusCode::FORBIDDEN);
}

// ------------------------------------------------------------ Estáticos

fn expires(r: &Response<Body>) -> SystemTime {
    httpdate::parse_http_date(cabecera(r, "expires").expect("falta Expires")).unwrap()
}

#[tokio::test]
async fn assets_con_cache_de_un_anio() {
    let e = entorno();
    let r = get(&e, "/assets/app-123.js").await;
    assert_eq!(r.status(), StatusCode::OK);
    assert_eq!(cabecera(&r, "cache-control"), Some("max-age=31536000"));
    let cuando = expires(&r);
    let ahora = SystemTime::now();
    let anio = Duration::from_hours(8760);
    assert!(cuando > ahora + anio - Duration::from_secs(60));
    assert!(cuando < ahora + anio + Duration::from_secs(60));
    assert_eq!(texto(r).await, "console.log(1)");
}

#[tokio::test]
async fn assets_inexistente_es_404_sin_respaldo_spa_ni_cache() {
    let e = entorno();
    let r = get(&e, "/assets/no-existe.js").await;
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
    // `expires` solo se aplica a respuestas 200/301/…, no a 404.
    assert!(r.headers().get("cache-control").is_none());
    assert!(r.headers().get("expires").is_none());
    assert_ne!(texto(r).await, "<html>INDICE</html>");
}

#[tokio::test]
async fn index_y_resto_sin_cache() {
    let e = entorno();
    for ruta in ["/", "/index.html", "/favicon.svg"] {
        let r = get(&e, ruta).await;
        assert_eq!(r.status(), StatusCode::OK, "{ruta}");
        assert_eq!(cabecera(&r, "cache-control"), Some("no-cache"), "{ruta}");
        assert!(expires(&r) <= SystemTime::now(), "{ruta}");
    }
    let r = get(&e, "/").await;
    assert_eq!(cabecera(&r, "content-type"), Some("text/html"));
}

#[tokio::test]
async fn fallback_spa_a_index_html() {
    let e = entorno();
    for ruta in [
        "/cronometro",
        "/a/b/c",
        "/assets",
        "/downloads",
        "/rest/v1x",
        "/mcp/",
    ] {
        let r = get(&e, ruta).await;
        assert_eq!(r.status(), StatusCode::OK, "{ruta}");
        assert_eq!(cabecera(&r, "cache-control"), Some("no-cache"), "{ruta}");
        assert_eq!(texto(r).await, "<html>INDICE</html>", "{ruta}");
    }
}

#[tokio::test]
async fn downloads_con_sus_tipos_sin_cache_y_404() {
    let e = entorno();
    let casos = [
        ("/downloads/ext.zip", "application/zip"),
        ("/downloads/ext.xpi", "application/x-xpinstall"),
        ("/downloads/extension.json", "application/json"),
        ("/downloads/notas.txt", "application/octet-stream"),
    ];
    for (ruta, tipo) in casos {
        let r = get(&e, ruta).await;
        assert_eq!(r.status(), StatusCode::OK, "{ruta}");
        assert_eq!(cabecera(&r, "content-type"), Some(tipo), "{ruta}");
        assert_eq!(cabecera(&r, "cache-control"), Some("no-cache"), "{ruta}");
        assert!(expires(&r) <= SystemTime::now(), "{ruta}");
    }
    for ruta in ["/downloads/no-existe.zip", "/downloads/", "/downloads/sub/"] {
        let r = get(&e, ruta).await;
        assert_eq!(r.status(), StatusCode::NOT_FOUND, "{ruta}");
        assert!(r.headers().get("cache-control").is_none(), "{ruta}");
    }
}

#[tokio::test]
async fn head_no_lleva_cuerpo_pero_si_largo() {
    let e = entorno();
    let r = pedir(&e, Method::HEAD, "/downloads/ext.zip", None).await;
    assert_eq!(r.status(), StatusCode::OK);
    assert_eq!(cabecera(&r, "content-length"), Some("3"));
    assert_eq!(texto(r).await, "");
}

#[tokio::test]
async fn metodos_de_escritura_sobre_estaticos_dan_405() {
    let e = entorno();
    for ruta in [
        "/",
        "/favicon.svg",
        "/assets/app-123.js",
        "/downloads/ext.zip",
    ] {
        let r = pedir(&e, Method::POST, ruta, None).await;
        assert_eq!(r.status(), StatusCode::METHOD_NOT_ALLOWED, "{ruta}");
    }
    // Inexistente en una ubicación con `=404`: 404 antes que 405.
    let r = pedir(&e, Method::POST, "/assets/no-existe.js", None).await;
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn no_se_sale_de_la_carpeta_de_estaticos() {
    let e = entorno();
    for ruta in [
        "/../Cargo.toml",
        "/%2e%2e/Cargo.toml",
        "/assets/../../x",
        "/..%2f..%2fx",
    ] {
        let r = get(&e, ruta).await;
        assert_eq!(texto(r).await, "<html>INDICE</html>", "{ruta}");
    }
    let r = get(&e, "/%zz").await;
    assert_eq!(r.status(), StatusCode::BAD_REQUEST);
}

// ------------------------------------------------- Arranque en un socket real

#[tokio::test(flavor = "multi_thread")]
async fn escucha_solo_en_loopback_y_atiende_peticiones() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let tmp = tempfile::tempdir().unwrap();
    fs::write(tmp.path().join("index.html"), "<html>REAL</html>").unwrap();
    let listener = enlazar(0).await.unwrap();
    let puerto = listener.local_addr().unwrap().port();
    assert!(listener.local_addr().unwrap().ip().is_loopback());
    let (parar, esperar) = tokio::sync::oneshot::channel::<()>();
    let config = ConfigServidor {
        puerto,
        estaticos: Arc::new(DirEstaticos::new(tmp.path())),
        nucleo: None,
        emisor: chambapp_server::EmisorRecordatorios::default(),
    };
    let tarea = tokio::spawn(servir(listener, config, async {
        let _ = esperar.await;
    }));

    let mut socket = tokio::net::TcpStream::connect(("127.0.0.1", puerto))
        .await
        .unwrap();
    let pedido = format!("GET / HTTP/1.1\r\nHost: 127.0.0.1:{puerto}\r\nConnection: close\r\n\r\n");
    socket.write_all(pedido.as_bytes()).await.unwrap();
    let mut respuesta = String::new();
    socket.read_to_string(&mut respuesta).await.unwrap();
    assert!(respuesta.starts_with("HTTP/1.1 200"), "{respuesta}");
    assert!(respuesta.ends_with("<html>REAL</html>"), "{respuesta}");

    parar.send(()).unwrap();
    tarea.await.unwrap().unwrap();
}

#[tokio::test]
async fn rechaza_escuchar_fuera_de_loopback_o_en_otro_puerto() {
    let tmp = tempfile::tempdir().unwrap();
    let config = |puerto| ConfigServidor {
        puerto,
        estaticos: Arc::new(DirEstaticos::new(tmp.path())),
        nucleo: None,
        emisor: chambapp_server::EmisorRecordatorios::default(),
    };
    let publico = tokio::net::TcpListener::bind(("0.0.0.0", 0)).await.unwrap();
    let puerto = publico.local_addr().unwrap().port();
    assert!(servir(publico, config(puerto), async {}).await.is_err());

    let local = enlazar(0).await.unwrap();
    let puerto = local.local_addr().unwrap().port();
    assert!(
        servir(local, config(puerto.wrapping_add(1)), async {})
            .await
            .is_err()
    );
}

/// Lector mínimo del JSON `{"code":"…","message":"…"}` para no añadir `serde_json`.
mod serde_json_mini {
    pub struct Valor {
        pub code: String,
        pub message: String,
    }

    fn campo(texto: &str, nombre: &str) -> String {
        let clave = format!("\"{nombre}\":\"");
        let inicio = texto.find(&clave).expect("falta el campo") + clave.len();
        let fin = texto[inicio..].find('"').expect("cadena sin cerrar");
        texto[inicio..inicio + fin].to_owned()
    }

    pub fn analizar(texto: &str) -> Valor {
        assert!(texto.starts_with('{') && texto.ends_with('}'), "{texto}");
        Valor {
            code: campo(texto, "code"),
            message: campo(texto, "message"),
        }
    }
}
