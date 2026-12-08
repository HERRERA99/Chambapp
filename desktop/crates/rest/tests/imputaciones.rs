//! Pruebas de `chambapp_imputaciones` (`imputar_partes` y `deshacer_imputacion`) y de los
//! triggers de imputación de `partes_horas` (`sincronizar_imputacion_odoo` y
//! `limpiar_imputacion_odoo`) vistos a través de `chambapp_operar`.
#![allow(
    missing_docs,
    clippy::many_single_char_names,
    clippy::unreadable_literal,
    clippy::needless_pass_by_value
)]

mod comun;

use comun::*;
use serde_json::{Value, json};

/// Imputación de Odoo con tarea, jornada y estado `manual`.
fn imputacion(id: u64, tarea_id: u64, jornada_id: u64) -> Value {
    json!({"id": uuid(id), "usuario_id": U, "tarea_id": uuid(tarea_id), "jornada_id": uuid(jornada_id),
        "estado": "manual", "creado_en": SELLO})
}

/// Proyecto 1; tareas 10 y 11; jornadas 20 (06-01), 21 (06-02) y 22 (06-05).
///
/// Partes del 06-01 en la tarea 10 y jornada 20: 30 (08-09), 31 (09-10) y 32 (10-11), todos
/// cerrados. El 34 es de la tarea 11 (12-13), el 35 es de la jornada 21 (06-02 08-09), el 36
/// (13-14) ya está imputado a la imputación 40 y el 38 (14-15) está eliminado. El 33 está en
/// curso desde el 06-05: al ser el último en el tiempo no solapa a los partes de las pruebas.
fn base() -> Banco {
    let b = banco();
    con(
        &b,
        json!({
            "proyectos": [proyecto(1, "Alfa", json!({}))],
            "tareas": [tarea(10, 1, "Diseñar", json!({})), tarea(11, 1, "Revisar", json!({}))],
            "jornadas": [
                jornada(20, "2026-06-01", 480),
                jornada(21, "2026-06-02", 480),
                jornada(22, "2026-06-05", 480)
            ],
            "imputaciones_odoo": [imputacion(40, 10, 20)],
            "partes_horas": [
                parte(30, 20, 10, "2026-06-01T08:00:00Z", Some("2026-06-01T09:00:00Z"), 15, json!({})),
                parte(31, 20, 10, "2026-06-01T09:00:00Z", Some("2026-06-01T10:00:00Z"), 15, json!({})),
                parte(32, 20, 10, "2026-06-01T10:00:00Z", Some("2026-06-01T11:00:00Z"), 15, json!({})),
                parte(33, 22, 10, "2026-06-05T08:00:00Z", None, 15, json!({})),
                parte(34, 20, 11, "2026-06-01T12:00:00Z", Some("2026-06-01T13:00:00Z"), 15, json!({})),
                parte(35, 21, 10, "2026-06-02T08:00:00Z", Some("2026-06-02T09:00:00Z"), 15, json!({})),
                parte(36, 20, 10, "2026-06-01T13:00:00Z", Some("2026-06-01T14:00:00Z"), 15,
                    json!({"imputado_en_odoo": true, "imputacion_odoo_id": uuid(40)})),
                parte(38, 20, 10, "2026-06-01T14:00:00Z", Some("2026-06-01T15:00:00Z"), 15,
                    json!({"eliminado_en": SELLO})),
            ],
        }),
    );
    b
}

/// Entrada de `partes` con id y versión.
fn entrada(n: u64, version: i64) -> Value {
    json!({"id": uuid(n), "version": version})
}

fn pedido(entradas: Vec<Value>) -> Value {
    json!({"partes": entradas})
}

fn imputar(b: &Banco, entradas: Vec<Value>) -> Resp {
    imputaciones(b, "imputar_partes", pedido(entradas))
}

fn deshacer(b: &Banco, id: &str) -> Resp {
    imputaciones(b, "deshacer_imputacion", json!({"id": id}))
}

/// Fila de una tabla por su id.
fn fila_por_id(b: &Banco, tabla: &str, id: &str) -> Option<Value> {
    filas(b, tabla, "")
        .into_iter()
        .find(|f| f["id"].as_str() == Some(id))
}

fn parte_n(b: &Banco, n: u64) -> Value {
    fila_por_id(b, "partes_horas", &uuid(n)).expect("parte")
}

fn cuantas_imputaciones(b: &Banco) -> usize {
    filas(b, "imputaciones_odoo", "").len()
}

/// Estado observable de las dos tablas que tocan las imputaciones.
fn foto(b: &Banco) -> (Vec<Value>, Vec<Value>) {
    (
        filas(b, "partes_horas", ""),
        filas(b, "imputaciones_odoo", ""),
    )
}

/// Comprueba un error de `imputar_partes` y que no ha cambiado nada.
fn assert_imputar_error(b: &Banco, datos: Value, codigo: &str) {
    let antes = foto(b);
    let r = imputaciones(b, "imputar_partes", datos);
    assert_excepcion(&r, codigo);
    assert_eq!(foto(b), antes, "{codigo} no debe tocar nada");
}

// ---------------------------------------------------------------------------------------------
// imputar_partes: casos felices
// ---------------------------------------------------------------------------------------------

#[test]
fn imputar_un_parte() {
    let b = base();
    let r = imputar(&b, vec![entrada(30, 1)]);
    assert_eq!(r.estado, 200, "{}", r.json);
    let id = r.json["id"].as_str().unwrap().to_owned();
    assert_eq!(r.json["tarea_id"], json!(uuid(10)));
    assert_eq!(r.json["jornada_id"], json!(uuid(20)));
    assert_eq!(r.json["estado"], "manual");
    assert_eq!(
        r.json["partes"],
        json!([{"id": uuid(30), "version": 2, "imputacion_odoo_id": id, "imputado_en_odoo": true}])
    );
    assert_eq!(cuantas_imputaciones(&b), 2);
    let p = parte_n(&b, 30);
    assert_eq!(p["version"], 2);
    assert_eq!(p["imputacion_odoo_id"], json!(id));
    assert_eq!(p["imputado_en_odoo"], true);
}

#[test]
fn imputar_tres_partes_ordenadas_por_inicio_y_una_sola_imputacion() {
    let b = base();
    let r = imputar(&b, vec![entrada(32, 1), entrada(30, 1), entrada(31, 1)]);
    assert_eq!(r.estado, 200, "{}", r.json);
    let id = r.json["id"].as_str().unwrap().to_owned();
    let partes = r.json["partes"].as_array().unwrap();
    let ids: Vec<&str> = partes.iter().map(|p| p["id"].as_str().unwrap()).collect();
    assert_eq!(ids, [uuid(30), uuid(31), uuid(32)]);
    for p in partes {
        assert_eq!(p["version"], 2);
        assert_eq!(p["imputacion_odoo_id"], json!(id));
        assert_eq!(p["imputado_en_odoo"], true);
    }
    assert_eq!(cuantas_imputaciones(&b), 2, "solo se crea una fila nueva");
    for n in [30, 31, 32] {
        let p = parte_n(&b, n);
        assert_eq!(p["version"], 2);
        assert_eq!(p["imputacion_odoo_id"], json!(id));
        assert_eq!(p["imputado_en_odoo"], true);
    }
}

#[test]
fn imputar_acepta_uuid_en_mayusculas() {
    let b = base();
    let r = imputar(
        &b,
        vec![json!({"id": uuid(30).to_uppercase(), "version": 1})],
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["partes"][0]["id"], json!(uuid(30)));
    assert_eq!(parte_n(&b, 30)["version"], 2);
}

// ---------------------------------------------------------------------------------------------
// imputar_partes: IMPUTACION_DATOS_INVALIDOS
// ---------------------------------------------------------------------------------------------

#[test]
fn imputar_datos_invalidos_partes_ausente_o_no_array() {
    let b = base();
    for datos in [
        json!({}),
        json!({"partes": null}),
        json!({"partes": "x"}),
        json!({"partes": {}}),
        json!({"partes": entrada(30, 1)}),
    ] {
        assert_imputar_error(&b, datos, "IMPUTACION_DATOS_INVALIDOS");
    }
}

#[test]
fn imputar_datos_invalidos_partes_vacio() {
    let b = base();
    assert_imputar_error(&b, pedido(vec![]), "IMPUTACION_DATOS_INVALIDOS");
}

#[test]
fn imputar_datos_invalidos_mas_de_mil_partes() {
    let b = base();
    assert_imputar_error(
        &b,
        pedido(vec![entrada(30, 1); 1001]),
        "IMPUTACION_DATOS_INVALIDOS",
    );
}

#[test]
fn imputar_datos_invalidos_elemento_no_objeto() {
    let b = base();
    for entradas in [
        vec![json!("x")],
        vec![json!(null)],
        vec![json!([uuid(30), 1])],
        vec![entrada(30, 1), json!(5)],
    ] {
        assert_imputar_error(&b, pedido(entradas), "IMPUTACION_DATOS_INVALIDOS");
    }
}

#[test]
fn imputar_datos_invalidos_id_no_uuid() {
    let b = base();
    let sin_guiones = uuid(30).replace('-', "");
    for id in [
        json!("x"),
        json!(format!("{} ", uuid(30))),
        json!(sin_guiones),
        json!(format!("g{}", &uuid(30)[1..])),
        json!(30),
        json!(null),
    ] {
        assert_imputar_error(
            &b,
            pedido(vec![json!({"id": id, "version": 1})]),
            "IMPUTACION_DATOS_INVALIDOS",
        );
    }
}

#[test]
fn imputar_datos_invalidos_id_ausente() {
    let b = base();
    assert_imputar_error(
        &b,
        pedido(vec![json!({"version": 1})]),
        "IMPUTACION_DATOS_INVALIDOS",
    );
}

#[test]
fn imputar_datos_invalidos_version_ausente() {
    let b = base();
    assert_imputar_error(
        &b,
        pedido(vec![json!({"id": uuid(30)})]),
        "IMPUTACION_DATOS_INVALIDOS",
    );
}

#[test]
fn imputar_datos_invalidos_version_no_numerica() {
    let b = base();
    for version in [json!("1"), json!(null), json!(true)] {
        assert_imputar_error(
            &b,
            pedido(vec![json!({"id": uuid(30), "version": version})]),
            "IMPUTACION_DATOS_INVALIDOS",
        );
    }
}

#[test]
fn imputar_datos_invalidos_version_cero_o_negativa() {
    let b = base();
    for version in [json!(0), json!(-1)] {
        assert_imputar_error(
            &b,
            pedido(vec![json!({"id": uuid(30), "version": version})]),
            "IMPUTACION_DATOS_INVALIDOS",
        );
    }
}

#[test]
fn imputar_datos_invalidos_version_con_decimales() {
    let b = base();
    for version in [json!(1.5), json!(1.0)] {
        assert_imputar_error(
            &b,
            pedido(vec![json!({"id": uuid(30), "version": version})]),
            "IMPUTACION_DATOS_INVALIDOS",
        );
    }
}

#[test]
fn imputar_datos_invalidos_version_de_19_digitos() {
    let b = base();
    assert_imputar_error(
        &b,
        pedido(vec![
            json!({"id": uuid(30), "version": 1000000000000000000u64}),
        ]),
        "IMPUTACION_DATOS_INVALIDOS",
    );
}

#[test]
fn imputar_datos_invalidos_ids_repetidos() {
    let b = base();
    assert_imputar_error(
        &b,
        pedido(vec![entrada(30, 1), entrada(30, 1)]),
        "IMPUTACION_DATOS_INVALIDOS",
    );
}

#[test]
fn imputar_datos_invalidos_ids_repetidos_con_distinta_capitalizacion() {
    let b = base();
    assert_imputar_error(
        &b,
        pedido(vec![
            json!({"id": uuid(30).to_uppercase(), "version": 1}),
            entrada(30, 1),
        ]),
        "IMPUTACION_DATOS_INVALIDOS",
    );
}

#[test]
fn imputar_p_datos_no_objeto() {
    let b = base();
    for datos in [json!(null), json!([]), json!("x"), json!(5), json!(true)] {
        let antes = foto(&b);
        let r = rpc(&b, "chambapp_imputaciones", json!("imputar_partes"), datos);
        assert_excepcion(&r, "DATOS_INVALIDOS");
        assert_eq!(foto(&b), antes);
    }
}

#[test]
fn imputar_accion_no_admitida() {
    let b = base();
    for accion in ["inventada", "", "IMPUTAR_PARTES"] {
        let antes = foto(&b);
        let r = imputaciones(&b, accion, pedido(vec![entrada(30, 1)]));
        assert_excepcion(&r, "ACCION_NO_ADMITIDA");
        assert_eq!(foto(&b), antes);
    }
    let antes = foto(&b);
    let r = rpc(
        &b,
        "chambapp_imputaciones",
        json!(null),
        pedido(vec![entrada(30, 1)]),
    );
    assert_excepcion(&r, "ACCION_NO_ADMITIDA");
    assert_eq!(foto(&b), antes);
}

// ---------------------------------------------------------------------------------------------
// imputar_partes: errores de existencia, estado y grupo
// ---------------------------------------------------------------------------------------------

#[test]
fn imputar_parte_no_disponible_inexistente() {
    let b = base();
    assert_imputar_error(&b, pedido(vec![entrada(999, 1)]), "PARTE_NO_DISPONIBLE");
}

#[test]
fn imputar_parte_no_disponible_eliminado() {
    let b = base();
    assert_imputar_error(&b, pedido(vec![entrada(38, 1)]), "PARTE_NO_DISPONIBLE");
}

#[test]
fn imputar_conflicto_version() {
    let b = base();
    assert_imputar_error(&b, pedido(vec![entrada(30, 2)]), "CONFLICTO_VERSION");
}

#[test]
fn imputar_parte_en_curso() {
    let b = base();
    assert_imputar_error(&b, pedido(vec![entrada(33, 1)]), "PARTE_EN_CURSO");
}

#[test]
fn imputar_parte_ya_imputado() {
    let b = base();
    assert_imputar_error(&b, pedido(vec![entrada(36, 1)]), "PARTE_YA_IMPUTADO");
}

#[test]
fn imputar_partes_de_distinta_tarea() {
    let b = base();
    assert_imputar_error(
        &b,
        pedido(vec![entrada(30, 1), entrada(34, 1)]),
        "PARTES_DE_DISTINTO_GRUPO",
    );
}

#[test]
fn imputar_partes_de_distinta_jornada() {
    let b = base();
    assert_imputar_error(
        &b,
        pedido(vec![entrada(30, 1), entrada(35, 1)]),
        "PARTES_DE_DISTINTO_GRUPO",
    );
}

#[test]
fn imputar_orden_version_antes_que_en_curso() {
    let b = base();
    // El 33 está en curso y además su versión no coincide: gana el conflicto de versión.
    assert_imputar_error(&b, pedido(vec![entrada(33, 2)]), "CONFLICTO_VERSION");
}

#[test]
fn imputar_orden_no_disponible_antes_que_version() {
    let b = base();
    assert_imputar_error(
        &b,
        pedido(vec![entrada(30, 2), entrada(999, 1)]),
        "PARTE_NO_DISPONIBLE",
    );
}

#[test]
fn imputar_orden_en_curso_antes_que_ya_imputado_y_grupo() {
    let b = base();
    // El 33 (en curso) y el 36 (ya imputado) están en grupos distintos: gana el estado.
    assert_imputar_error(
        &b,
        pedido(vec![entrada(33, 1), entrada(36, 1)]),
        "PARTE_EN_CURSO",
    );
    assert_imputar_error(
        &b,
        pedido(vec![entrada(36, 1), entrada(34, 1)]),
        "PARTE_YA_IMPUTADO",
    );
}

#[test]
fn imputar_errores_no_dejan_imputacion_ni_partes_tocados() {
    let b = base();
    let antes = foto(&b);
    for entradas in [
        vec![entrada(30, 1), entrada(33, 1)],
        vec![entrada(30, 1), entrada(999, 1)],
        vec![entrada(30, 1), entrada(34, 1)],
        vec![entrada(30, 1), entrada(36, 1)],
    ] {
        assert!(imputar(&b, entradas).estado >= 400);
    }
    assert_eq!(foto(&b), antes);
    assert_eq!(parte_n(&b, 30)["version"], 1);
}

// ---------------------------------------------------------------------------------------------
// deshacer_imputacion
// ---------------------------------------------------------------------------------------------

#[test]
fn deshacer_libera_los_partes_y_borra_la_imputacion() {
    let b = base();
    let r = deshacer(&b, &uuid(40));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(
        r.json,
        json!({"id": uuid(40), "partes": [
            {"id": uuid(36), "version": 2, "imputacion_odoo_id": null, "imputado_en_odoo": false}
        ]})
    );
    assert!(fila_por_id(&b, "imputaciones_odoo", &uuid(40)).is_none());
    let p = parte_n(&b, 36);
    assert_eq!(p["version"], 2);
    assert_eq!(p["imputacion_odoo_id"], Value::Null);
    assert_eq!(p["imputado_en_odoo"], false);
}

#[test]
fn deshacer_tres_partes_ordenadas_y_sin_restos() {
    let b = base();
    let imp = imputar(&b, vec![entrada(32, 1), entrada(30, 1), entrada(31, 1)]);
    assert_eq!(imp.estado, 200, "{}", imp.json);
    let id = imp.json["id"].as_str().unwrap().to_owned();
    let r = deshacer(&b, &id);
    assert_eq!(r.estado, 200, "{}", r.json);
    let partes = r.json["partes"].as_array().unwrap();
    let ids: Vec<&str> = partes.iter().map(|p| p["id"].as_str().unwrap()).collect();
    assert_eq!(ids, [uuid(30), uuid(31), uuid(32)]);
    for p in partes {
        assert_eq!(p["version"], 3);
        assert_eq!(p["imputacion_odoo_id"], Value::Null);
        assert_eq!(p["imputado_en_odoo"], false);
    }
    assert!(fila_por_id(&b, "imputaciones_odoo", &id).is_none());
    assert_eq!(cuantas_imputaciones(&b), 1, "solo queda la de la base");
}

#[test]
fn deshacer_con_lapida_conserva_la_imputacion_y_su_referencia() {
    let b = base();
    let imp = imputar(&b, vec![entrada(30, 1), entrada(31, 1)]);
    assert_eq!(imp.estado, 200, "{}", imp.json);
    let id = imp.json["id"].as_str().unwrap().to_owned();
    let del = operar(&b, "eliminar_parte", json!({"id": uuid(30), "version": 2}));
    assert_eq!(del.estado, 200, "{}", del.json);

    let r = deshacer(&b, &id);
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(
        r.json["partes"],
        json!([{"id": uuid(31), "version": 3, "imputacion_odoo_id": null, "imputado_en_odoo": false}])
    );
    assert!(
        fila_por_id(&b, "imputaciones_odoo", &id).is_some(),
        "la lápida todavía la referencia"
    );
    let lapida = parte_n(&b, 30);
    assert_eq!(lapida["imputacion_odoo_id"], json!(id));
    assert!(lapida["eliminado_en"].is_string());
}

#[test]
fn deshacer_acepta_uuid_en_mayusculas() {
    let b = base();
    let r = deshacer(&b, &uuid(40).to_uppercase());
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], json!(uuid(40)));
    assert_eq!(r.json["partes"].as_array().unwrap().len(), 1);
}

#[test]
fn deshacer_datos_invalidos_id() {
    let b = base();
    for datos in [
        json!({"id": "x"}),
        json!({"id": null}),
        json!({"id": 5}),
        json!({}),
        json!({"id": uuid(40).replace('-', "")}),
    ] {
        let antes = foto(&b);
        let r = imputaciones(&b, "deshacer_imputacion", datos);
        assert_excepcion(&r, "IMPUTACION_DATOS_INVALIDOS");
        assert_eq!(foto(&b), antes);
    }
}

#[test]
fn deshacer_imputacion_no_disponible() {
    let b = base();
    let antes = foto(&b);
    let r = deshacer(&b, &uuid(999));
    assert_excepcion(&r, "IMPUTACION_NO_DISPONIBLE");
    assert_eq!(foto(&b), antes);
}

#[test]
fn deshacer_dos_veces_la_segunda_no_esta_disponible() {
    let b = base();
    assert_eq!(deshacer(&b, &uuid(40)).estado, 200);
    let antes = foto(&b);
    let r = deshacer(&b, &uuid(40));
    assert_excepcion(&r, "IMPUTACION_NO_DISPONIBLE");
    assert_eq!(foto(&b), antes);
}

// ---------------------------------------------------------------------------------------------
// Triggers de imputación de partes (vía chambapp_operar)
// ---------------------------------------------------------------------------------------------

#[test]
fn crear_parte_imputado_crea_su_imputacion() {
    let b = base();
    let r = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(10), "inicio_en": "2026-06-03T08:00:00Z",
            "fin_en": "2026-06-03T09:00:00Z", "imputado_en_odoo": true}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    let p = fila_por_id(&b, "partes_horas", r.json["id"].as_str().unwrap()).unwrap();
    assert_eq!(p["imputado_en_odoo"], true);
    let imp = p["imputacion_odoo_id"]
        .as_str()
        .expect("imputacion")
        .to_owned();
    let i = fila_por_id(&b, "imputaciones_odoo", &imp).unwrap();
    assert_eq!(i["tarea_id"], json!(uuid(10)));
    assert_eq!(i["jornada_id"], p["jornada_id"]);
    assert_eq!(cuantas_imputaciones(&b), 2);
}

#[test]
fn crear_parte_sin_marca_no_crea_imputacion() {
    let b = base();
    let r = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(10), "inicio_en": "2026-06-03T08:00:00Z",
            "fin_en": "2026-06-03T09:00:00Z"}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    let p = fila_por_id(&b, "partes_horas", r.json["id"].as_str().unwrap()).unwrap();
    assert_eq!(p["imputado_en_odoo"], false);
    assert_eq!(p["imputacion_odoo_id"], Value::Null);
    assert_eq!(cuantas_imputaciones(&b), 1);
}

#[test]
fn editar_parte_activa_y_desactiva_la_marca() {
    let b = base();
    let on = operar(
        &b,
        "editar_parte",
        json!({"id": uuid(31), "version": 1, "imputado_en_odoo": true}),
    );
    assert_eq!(on.estado, 200, "{}", on.json);
    let p = parte_n(&b, 31);
    assert_eq!(p["imputado_en_odoo"], true);
    let imp = p["imputacion_odoo_id"]
        .as_str()
        .expect("imputacion")
        .to_owned();
    let i = fila_por_id(&b, "imputaciones_odoo", &imp).unwrap();
    assert_eq!(i["tarea_id"], json!(uuid(10)));
    assert_eq!(i["jornada_id"], json!(uuid(20)));
    assert_eq!(cuantas_imputaciones(&b), 2);

    let off = operar(
        &b,
        "editar_parte",
        json!({"id": uuid(31), "version": 2, "imputado_en_odoo": false}),
    );
    assert_eq!(off.estado, 200, "{}", off.json);
    let p = parte_n(&b, 31);
    assert_eq!(p["imputado_en_odoo"], false);
    assert_eq!(p["imputacion_odoo_id"], Value::Null);
    assert!(
        fila_por_id(&b, "imputaciones_odoo", &imp).is_none(),
        "huérfana"
    );
    assert!(fila_por_id(&b, "imputaciones_odoo", &uuid(40)).is_some());
    assert_eq!(cuantas_imputaciones(&b), 1);
}

#[test]
fn editar_parte_imputado_a_otra_tarea_crea_imputacion_nueva_y_limpia_la_vieja() {
    let b = base();
    let imp = imputar(&b, vec![entrada(31, 1)]);
    assert_eq!(imp.estado, 200, "{}", imp.json);
    let vieja = imp.json["id"].as_str().unwrap().to_owned();

    let r = operar(
        &b,
        "editar_parte",
        json!({"id": uuid(31), "version": 2, "tarea_id": uuid(11)}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    let p = parte_n(&b, 31);
    let nueva = p["imputacion_odoo_id"]
        .as_str()
        .expect("imputacion")
        .to_owned();
    assert_ne!(nueva, vieja);
    assert_eq!(p["imputado_en_odoo"], true);
    let i = fila_por_id(&b, "imputaciones_odoo", &nueva).unwrap();
    assert_eq!(i["tarea_id"], json!(uuid(11)));
    assert!(fila_por_id(&b, "imputaciones_odoo", &vieja).is_none());
    assert_eq!(cuantas_imputaciones(&b), 2);
}

#[test]
fn editar_parte_imputado_a_otra_tarea_conserva_la_vieja_si_otro_parte_la_usa() {
    let b = base();
    let imp = imputar(&b, vec![entrada(30, 1), entrada(31, 1)]);
    assert_eq!(imp.estado, 200, "{}", imp.json);
    let vieja = imp.json["id"].as_str().unwrap().to_owned();

    let r = operar(
        &b,
        "editar_parte",
        json!({"id": uuid(30), "version": 2, "tarea_id": uuid(11)}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    let movido = parte_n(&b, 30);
    let nueva = movido["imputacion_odoo_id"]
        .as_str()
        .expect("imputacion")
        .to_owned();
    assert_ne!(nueva, vieja);
    assert_eq!(parte_n(&b, 31)["imputacion_odoo_id"], json!(vieja));
    assert!(fila_por_id(&b, "imputaciones_odoo", &vieja).is_some());
    assert_eq!(cuantas_imputaciones(&b), 3);
}

#[test]
fn eliminar_parte_imputado_deja_lapida_referenciando_la_imputacion() {
    let b = base();
    let imp = imputar(&b, vec![entrada(31, 1)]);
    assert_eq!(imp.estado, 200, "{}", imp.json);
    let id = imp.json["id"].as_str().unwrap().to_owned();

    let r = operar(&b, "eliminar_parte", json!({"id": uuid(31), "version": 2}));
    assert_eq!(r.estado, 200, "{}", r.json);
    let lapida = parte_n(&b, 31);
    assert!(lapida["eliminado_en"].is_string());
    assert_eq!(lapida["imputacion_odoo_id"], json!(id));
    assert!(
        fila_por_id(&b, "imputaciones_odoo", &id).is_some(),
        "la imputación no se borra mientras la lápida la referencia"
    );
}
