//! `/rest/v1/*` conectado al núcleo real (SQLite temporal): de HTTP a `chambapp-rest` y vuelta.

use std::sync::Arc;

use axum::body::Body;
use axum::http::{Method, Request, Response, StatusCode, header};
use chambapp_core::BaseDatos;
use chambapp_core::reloj::{GeneradorSecuencial, RelojFijo};
use chambapp_server::estaticos::DirEstaticos;
use chambapp_server::{ConfigServidor, construir_router};
use http_body_util::BodyExt;
use tower::ServiceExt;

const PUERTO: u16 = 47800;
const HOST: &str = "127.0.0.1:47800";

struct Entorno {
    _tmp: tempfile::TempDir,
    router: axum::Router,
}

fn entorno() -> Entorno {
    let tmp = tempfile::tempdir().unwrap();
    let bd = BaseDatos::abrir_en(
        &tmp.path().join("chambapp.db"),
        Arc::new(RelojFijo::nuevo(1_800_000_000_000_000)),
        Arc::new(GeneradorSecuencial::desde(1)),
    )
    .unwrap();
    let router = construir_router(ConfigServidor {
        puerto: PUERTO,
        estaticos: Arc::new(DirEstaticos::new(tmp.path())),
        nucleo: Some(Arc::new(bd)),
        emisor: chambapp_server::EmisorRecordatorios::default(),
    });
    Entorno { _tmp: tmp, router }
}

async fn pedir(
    e: &Entorno,
    metodo: Method,
    ruta: &str,
    extra: &[(&str, &str)],
    cuerpo: &str,
) -> Response<Body> {
    let mut b = Request::builder()
        .method(metodo)
        .uri(ruta)
        .header(header::HOST, HOST);
    for (k, v) in extra {
        b = b.header(*k, *v);
    }
    e.router
        .clone()
        .oneshot(b.body(Body::from(cuerpo.to_owned())).unwrap())
        .await
        .unwrap()
}

async fn json(r: Response<Body>) -> serde_json::Value {
    let bytes = r.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap()
}

fn cab<'a>(r: &'a Response<Body>, n: &str) -> Option<&'a str> {
    r.headers().get(n).map(|v| v.to_str().unwrap())
}

#[tokio::test]
async fn lectura_con_cabeceras_de_postgrest_y_de_seguridad() {
    let e = entorno();
    // `Authorization` y `apikey` se ignoran.
    let r = pedir(
        &e,
        Method::GET,
        "/rest/v1/perfiles?select=nombre,zona_horaria&id=eq.00000000-0000-4000-8000-000000000001",
        &[("authorization", "Bearer x"), ("apikey", "k")],
        "",
    )
    .await;
    assert_eq!(r.status(), StatusCode::OK);
    assert_eq!(
        cab(&r, "content-type"),
        Some("application/json; charset=utf-8")
    );
    assert_eq!(cab(&r, "content-range"), Some("0-0/*"));
    assert_eq!(
        cab(&r, "x-frame-options"),
        Some("DENY"),
        "las cabeceras de seguridad siguen"
    );
    assert_eq!(
        json(r).await,
        serde_json::json!([{"nombre": "Usuario", "zona_horaria": "Europe/Madrid"}])
    );
}

#[tokio::test]
async fn single_head_y_errores() {
    let e = entorno();
    let r = pedir(
        &e,
        Method::GET,
        "/rest/v1/perfiles?select=nombre",
        &[("accept", "application/vnd.pgrst.object+json")],
        "",
    )
    .await;
    assert_eq!(
        cab(&r, "content-type"),
        Some("application/vnd.pgrst.object+json; charset=utf-8")
    );
    assert_eq!(json(r).await, serde_json::json!({"nombre": "Usuario"}));

    let r = pedir(
        &e,
        Method::GET,
        "/rest/v1/proyectos?select=*",
        &[("accept", "application/vnd.pgrst.object+json")],
        "",
    )
    .await;
    assert_eq!(r.status(), StatusCode::NOT_ACCEPTABLE);
    assert_eq!(json(r).await["code"], "PGRST116");

    let r = pedir(&e, Method::HEAD, "/rest/v1/perfiles?select=id", &[], "").await;
    assert_eq!(r.status(), StatusCode::OK);
    assert_eq!(cab(&r, "content-range"), Some("0-0/*"));
    assert!(r.into_body().collect().await.unwrap().to_bytes().is_empty());

    let r = pedir(&e, Method::GET, "/rest/v1/perfiles?limit=abc", &[], "").await;
    assert_eq!(r.status(), StatusCode::BAD_REQUEST);
    assert_eq!(json(r).await["code"], "PGRST100");

    let r = pedir(
        &e,
        Method::POST,
        "/rest/v1/proyectos",
        &[("content-type", "application/json")],
        "{}",
    )
    .await;
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(cab(&r, "www-authenticate"), Some("Bearer"));
    assert_eq!(json(r).await["code"], "42501");

    let r = pedir(
        &e,
        Method::POST,
        "/rest/v1/ausencias",
        &[("content-type", "application/json")],
        "{}",
    )
    .await;
    assert_eq!(r.status(), StatusCode::METHOD_NOT_ALLOWED);
    assert_eq!(json(r).await["code"], "PGRST105");

    let r = pedir(&e, Method::GET, "/rest/v1/nada", &[], "").await;
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
    assert_eq!(json(r).await["code"], "PGRST205");

    let r = pedir(&e, Method::GET, "/rest/v1/", &[], "").await;
    assert_eq!(json(r).await["code"], "PGRST126");
}

#[tokio::test]
async fn rpc_copia_estado_por_http() {
    let e = entorno();
    let r = pedir(
        &e,
        Method::POST,
        "/rest/v1/rpc/chambapp_copia_estado",
        &[("content-type", "application/json")],
        "{}",
    )
    .await;
    assert_eq!(r.status(), StatusCode::OK);
    let v = json(r).await;
    assert_eq!(v["instalacion"], "00000000-0000-4000-8000-000000000001");
    assert_eq!(v["generacion"], "00000000-0000-4000-8000-000000000002");

    let r = pedir(
        &e,
        Method::POST,
        "/rest/v1/rpc/chambapp_copia_exportar",
        &[],
        "{\"p_accion\":\"x\"}",
    )
    .await;
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
    assert_eq!(json(r).await["code"], "PGRST202");

    let r = pedir(
        &e,
        Method::POST,
        "/rest/v1/rpc/chambapp_copia_estado",
        &[],
        "no es json",
    )
    .await;
    assert_eq!(r.status(), StatusCode::BAD_REQUEST);
    assert_eq!(json(r).await["code"], "PGRST102");
}
