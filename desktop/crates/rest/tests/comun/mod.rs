//! Utilidades de las pruebas: base temporal, fixtures y peticiones.
#![allow(dead_code, missing_docs, clippy::needless_pass_by_value)]

use std::sync::Arc;

use chambapp_core::BaseDatos;
use chambapp_core::catalogo::TABLAS_COPIA;
use chambapp_core::fixture::cargar_copia;
use chambapp_core::reloj::{GeneradorSecuencial, RelojFijo};
use chambapp_rest::{PeticionRest, Respuesta, manejar};
use serde_json::{Value, json};

pub const U: &str = "00000000-0000-4000-8000-000000000001";
pub const SELLO: &str = "2026-01-01T00:00:00+00:00";

pub fn uuid(n: u64) -> String {
    format!("a0000000-0000-4000-8000-{n:012x}")
}

pub struct Banco {
    pub bd: BaseDatos,
    /// Reloj de la base: `reloj.avanzar(µs)` / `reloj.fijar(µs)` mueven el "ahora" del servidor.
    pub reloj: Arc<RelojFijo>,
    _tmp: tempfile::TempDir,
}

/// Instante inicial del reloj de las pruebas (2027-01-15T08:00:00Z).
pub const AHORA_MICROS: i64 = 1_800_000_000_000_000;

pub fn banco() -> Banco {
    let tmp = tempfile::tempdir().unwrap();
    let reloj = Arc::new(RelojFijo::nuevo(AHORA_MICROS));
    let bd = BaseDatos::abrir_en(
        &tmp.path().join("chambapp.db"),
        reloj.clone(),
        Arc::new(GeneradorSecuencial::desde(1)),
    )
    .unwrap();
    Banco {
        bd,
        reloj,
        _tmp: tmp,
    }
}

/// Copia con el perfil por defecto y las filas dadas (claves sin `public.`).
pub fn copia(extra: Value) -> Value {
    let mut tablas: serde_json::Map<String, Value> = TABLAS_COPIA
        .iter()
        .map(|t| (format!("public.{t}"), json!([])))
        .collect();
    tablas.insert("public.perfiles".into(), json!([perfil(json!({}))]));
    for (k, v) in extra.as_object().unwrap() {
        tablas.insert(format!("public.{k}"), v.clone());
    }
    json!({"formato": "chambapp-servidor-datos", "version": 1, "usuario_id": U, "tablas": tablas})
}

pub fn con(b: &Banco, extra: Value) {
    cargar_copia(&b.bd, &copia(extra)).unwrap();
}

fn mezclar(mut base: Value, extra: Value) -> Value {
    for (k, v) in extra.as_object().unwrap() {
        base[k] = v.clone();
    }
    base
}

pub fn perfil(extra: Value) -> Value {
    mezclar(
        json!({"id": U, "nombre": "Usuario", "zona_horaria": "Europe/Madrid",
        "intervalo_redondeo_minutos": 15, "modo_redondeo": "superior", "creado_en": SELLO,
        "actualizado_en": SELLO, "version": 1, "onboarding_completado": false, "preferencias": {}}),
        extra,
    )
}
pub fn proyecto(id: u64, nombre: &str, extra: Value) -> Value {
    mezclar(
        json!({"id": uuid(id), "usuario_id": U, "nombre": nombre, "descripcion": null,
        "archivado_en": null, "eliminado_en": null, "creado_en": SELLO, "actualizado_en": SELLO,
        "version": 1, "cliente": null, "presupuesto_minutos": null}),
        extra,
    )
}
pub fn tarea(id: u64, proyecto: u64, titulo: &str, extra: Value) -> Value {
    mezclar(
        json!({"id": uuid(id), "usuario_id": U, "proyecto_id": uuid(proyecto), "titulo": titulo,
        "descripcion": null, "estado": "pendiente", "estimacion_minutos": null, "archivado_en": null,
        "eliminado_en": null, "creado_en": SELLO, "actualizado_en": SELLO, "version": 1,
        "odoo_id": null, "odoo_url": null, "notas_temporales": []}),
        extra,
    )
}
pub fn jornada(id: u64, fecha: &str, minutos: i64) -> Value {
    json!({"id": uuid(id), "usuario_id": U, "fecha": fecha, "zona_horaria": "Europe/Madrid",
        "configuracion_id": null, "minutos_objetivo": minutos, "notas": null, "creado_en": SELLO,
        "actualizado_en": SELLO, "version": 1})
}
pub fn parte(
    id: u64,
    jornada: u64,
    tarea: u64,
    inicio: &str,
    fin: Option<&str>,
    intervalo: i64,
    extra: Value,
) -> Value {
    mezclar(
        json!({"id": uuid(id), "usuario_id": U, "jornada_id": uuid(jornada), "tarea_id": uuid(tarea),
        "inicio_en": inicio, "fin_en": fin, "intervalo_redondeo_minutos": intervalo,
        "modo_redondeo": "superior", "descripcion": null, "eliminado_en": null, "creado_en": SELLO,
        "actualizado_en": SELLO, "version": 1, "imputado_en_odoo": false, "imputacion_odoo_id": null}),
        extra,
    )
}
pub fn ausencia(id: u64, tipo: &str, inicio: &str, fin: &str, minutos: Option<i64>) -> Value {
    json!({"id": uuid(id), "usuario_id": U, "titulo": "Ausencia", "tipo": tipo, "inicio": inicio,
        "fin": fin, "fuente": "manual", "ambito": null, "creado_en": SELLO, "actualizado_en": SELLO,
        "version": 1, "minutos": minutos})
}

pub struct Resp {
    pub estado: u16,
    pub tipo: &'static str,
    pub rango: Option<String>,
    pub json: Value,
}

pub fn pedir(
    b: &Banco,
    metodo: &str,
    ruta: &str,
    query: &str,
    accept: Option<&str>,
    cuerpo: &str,
) -> Resp {
    pedir_con_generacion(b, metodo, ruta, query, accept, None, cuerpo)
}

pub fn pedir_con_generacion(
    b: &Banco,
    metodo: &str,
    ruta: &str,
    query: &str,
    accept: Option<&str>,
    generacion: Option<&str>,
    cuerpo: &str,
) -> Resp {
    let r: Respuesta = manejar(
        &b.bd,
        &PeticionRest {
            metodo,
            ruta,
            query: Some(query),
            accept,
            generacion,
            cuerpo: cuerpo.as_bytes(),
        },
    );
    let json = if r.cuerpo.is_empty() {
        Value::Null
    } else {
        serde_json::from_str(&r.cuerpo).unwrap()
    };
    Resp {
        estado: r.estado,
        tipo: r.content_type,
        rango: r.content_range,
        json,
    }
}

/// `GET /rest/v1/<tabla>?<query>`.
pub fn get(b: &Banco, tabla: &str, query: &str) -> Resp {
    pedir(b, "GET", tabla, query, None, "")
}

pub fn filas(b: &Banco, tabla: &str, query: &str) -> Vec<Value> {
    let r = get(b, tabla, query);
    assert_eq!(r.estado, 200, "{tabla}?{query}: {}", r.json);
    r.json.as_array().unwrap().clone()
}

/// `POST /rest/v1/rpc/chambapp_operar` con la generación vigente.
pub fn operar(b: &Banco, accion: &str, datos: Value) -> Resp {
    let generacion = b.bd.copia_estado().unwrap().generacion;
    pedir_con_generacion(
        b,
        "POST",
        "rpc/chambapp_operar",
        "",
        None,
        Some(&generacion),
        &json!({"p_accion": accion, "p_datos": datos}).to_string(),
    )
}

/// `POST /rest/v1/rpc/<funcion>` con `{p_accion, p_datos}` y la generación vigente.
pub fn rpc(b: &Banco, funcion: &str, accion: Value, datos: Value) -> Resp {
    let generacion = b.bd.copia_estado().unwrap().generacion;
    pedir_con_generacion(
        b,
        "POST",
        &format!("rpc/{funcion}"),
        "",
        None,
        Some(&generacion),
        &json!({"p_accion": accion, "p_datos": datos}).to_string(),
    )
}

/// `chambapp_descansos`.
pub fn descansos(b: &Banco, accion: &str, datos: Value) -> Resp {
    rpc(b, "chambapp_descansos", json!(accion), datos)
}

/// `chambapp_calendario`.
pub fn calendario(b: &Banco, accion: &str, datos: Value) -> Resp {
    rpc(b, "chambapp_calendario", json!(accion), datos)
}

/// `chambapp_imputaciones`.
pub fn imputaciones(b: &Banco, accion: &str, datos: Value) -> Resp {
    rpc(b, "chambapp_imputaciones", json!(accion), datos)
}

/// Comprueba un error `raise exception` (400 `P0001`) con su código en `message`.
pub fn assert_excepcion(r: &Resp, codigo: &str) {
    assert_eq!(r.estado, 400, "{codigo}: {}", r.json);
    assert_eq!(r.json["code"], "P0001", "{codigo}: {}", r.json);
    assert_eq!(r.json["message"], codigo, "{}", r.json);
}

/// Comprueba el error de una restricción (código SQLSTATE y nombre en el mensaje).
pub fn assert_restriccion(r: &Resp, estado: u16, code: &str, nombre: &str) {
    assert_eq!(r.estado, estado, "{nombre}: {}", r.json);
    assert_eq!(r.json["code"], code, "{}", r.json);
    assert!(
        r.json["message"]
            .as_str()
            .unwrap()
            .contains(&format!("\"{nombre}\"")),
        "{}",
        r.json
    );
}
