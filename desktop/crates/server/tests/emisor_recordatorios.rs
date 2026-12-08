//! D9: la cabecera `X-Chambapp-Emisor-Recordatorios` solo aparece en respuestas a peticiones con
//! `Origin` de extensión y solo mientras el estado compartido diga que la ventana puede notificar.

use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, Response, header};
use chambapp_server::estaticos::DirEstaticos;
use chambapp_server::{ConfigServidor, EmisorRecordatorios, construir_router};
use tower::ServiceExt;

const CABECERA: &str = "x-chambapp-emisor-recordatorios";
const HOST: &str = "127.0.0.1:47800";
const EXTENSION_CHROME: &str = "chrome-extension://bpaahhebkaiaihnkjhgnkojhagpaepoc";

fn router(emisor: &EmisorRecordatorios) -> (tempfile::TempDir, Router) {
    let tmp = tempfile::tempdir().unwrap();
    std::fs::write(tmp.path().join("index.html"), "<html/>").unwrap();
    let router = construir_router(ConfigServidor {
        puerto: 47800,
        estaticos: Arc::new(DirEstaticos::new(tmp.path())),
        nucleo: None,
        emisor: emisor.clone(),
    });
    (tmp, router)
}

async fn pedir(router: &Router, ruta: &str, host: &str, origin: Option<&str>) -> Response<Body> {
    let mut b = Request::builder()
        .method(Method::GET)
        .uri(ruta)
        .header(header::HOST, host);
    if let Some(o) = origin {
        b = b.header(header::ORIGIN, o);
    }
    router
        .clone()
        .oneshot(b.body(Body::empty()).unwrap())
        .await
        .unwrap()
}

fn emisor_de(r: &Response<Body>) -> Option<&str> {
    r.headers().get(CABECERA).and_then(|v| v.to_str().ok())
}

#[tokio::test]
async fn sin_ventana_capaz_no_hay_cabecera() {
    let emisor = EmisorRecordatorios::new();
    let (_tmp, router) = router(&emisor);
    let r = pedir(&router, "/rest/v1/perfiles", HOST, Some(EXTENSION_CHROME)).await;
    assert_eq!(emisor_de(&r), None);
}

#[tokio::test]
async fn con_ventana_capaz_la_extension_recibe_la_cabecera_en_todas_las_respuestas() {
    let emisor = EmisorRecordatorios::new();
    emisor.establecer(true);
    let (_tmp, router) = router(&emisor);
    for origin in [EXTENSION_CHROME, "moz-extension://4f6e-uuid"] {
        // Respuesta de la API (sin núcleo: 503), de estáticos (200) y de error (404).
        for ruta in ["/rest/v1/perfiles", "/index.html", "/assets/no-existe.js"] {
            let r = pedir(&router, ruta, HOST, Some(origin)).await;
            assert_eq!(emisor_de(&r), Some("escritorio"), "{origin} {ruta}");
        }
    }
    // También en un rechazo (Host no permitido: 403).
    let r = pedir(&router, "/", "evil.example", Some(EXTENSION_CHROME)).await;
    assert_eq!(r.status(), 403);
    assert_eq!(emisor_de(&r), Some("escritorio"));
}

#[tokio::test]
async fn sin_origen_de_extension_no_hay_cabecera_aunque_haya_ventana() {
    let emisor = EmisorRecordatorios::new();
    emisor.establecer(true);
    let (_tmp, router) = router(&emisor);
    for origin in [None, Some("http://127.0.0.1:47800")] {
        let r = pedir(&router, "/", HOST, origin).await;
        assert_eq!(emisor_de(&r), None, "{origin:?}");
    }
}

#[tokio::test]
async fn el_estado_se_lee_en_cada_peticion() {
    let emisor = EmisorRecordatorios::new();
    let (_tmp, router) = router(&emisor);
    emisor.establecer(true);
    let r = pedir(&router, "/", HOST, Some(EXTENSION_CHROME)).await;
    assert_eq!(emisor_de(&r), Some("escritorio"));
    emisor.establecer(false);
    let r = pedir(&router, "/", HOST, Some(EXTENSION_CHROME)).await;
    assert_eq!(emisor_de(&r), None);
}
