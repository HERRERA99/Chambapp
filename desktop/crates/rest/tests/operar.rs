//! Pruebas de `chambapp_operar` (hito 3): casos felices, marco de escritura y rarezas del SQL.
#![allow(
    missing_docs,
    clippy::many_single_char_names,
    clippy::unreadable_literal,
    clippy::needless_pass_by_value
)]

mod comun;

use comun::*;
use serde_json::json;

fn base() -> Banco {
    let b = banco();
    con(
        &b,
        json!({
            "proyectos": [proyecto(1, "Alfa", json!({}))],
            "tareas": [tarea(10, 1, "Diseñar", json!({}))],
            "jornadas": [jornada(20, "2026-06-01", 480)],
        }),
    );
    b
}

#[test]
fn generacion_ausente_o_vieja_es_409_y_no_escribe() {
    let b = base();
    let cuerpo = json!({"p_accion": "crear_proyecto", "p_datos": {"nombre": "X"}}).to_string();
    for g in [None, Some("00000000-0000-4000-8000-0000000000ff")] {
        let r = pedir_con_generacion(&b, "POST", "rpc/chambapp_operar", "", None, g, &cuerpo);
        assert_eq!(r.estado, 409);
        assert_eq!(r.json["code"], "PT409");
        assert_eq!(r.json["message"], "GENERACION_CAMBIADA");
    }
    assert_eq!(filas(&b, "proyectos", "").len(), 1);
}

#[test]
fn un_error_deshace_todo_lo_escrito_antes() {
    let b = base();
    // Dos partes solapados no pueden coexistir: el segundo falla y la jornada creada se deshace.
    let ok = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(10), "inicio_en": "2026-06-02T08:00:00Z", "fin_en": "2026-06-02T09:00:00Z"}),
    );
    assert_eq!(ok.estado, 200, "{}", ok.json);
    let antes = filas(&b, "jornadas", "").len();
    let mal = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(10), "inicio_en": "2026-06-03T08:00:00Z", "fin_en": "2026-06-03T07:00:00Z"}),
    );
    assert_restriccion(&mal, 400, "23514", "partes_horas_check");
    assert_eq!(filas(&b, "jornadas", "").len(), antes);
}

#[test]
fn proyecto_tarea_y_cascada_completa() {
    let b = banco();
    let p = operar(
        &b,
        "crear_proyecto",
        json!({"nombre": "P", "presupuesto_minutos": 60}),
    );
    assert_eq!(p.estado, 200);
    assert_eq!(p.rango.as_deref(), Some("0-0/*"));
    let pid = p.json["id"].as_str().unwrap().to_owned();
    let t = operar(
        &b,
        "crear_tarea",
        json!({"proyecto_id": pid, "titulo": "T", "odoo_id": "T7", "odoo_url": "https://odoo.example.com/x"}),
    );
    assert_eq!(t.estado, 200, "{}", t.json);
    let tid = t.json["id"].as_str().unwrap().to_owned();
    let h = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": tid, "inicio_en": "2026-06-01T08:00:00Z", "fin_en": "2026-06-01T09:01:00Z"}),
    );
    assert_eq!(h.estado, 200, "{}", h.json);
    let sin = operar(&b, "eliminar_proyecto", json!({"id": pid, "version": 1}));
    assert_excepcion(&sin, "CONFIRMACION_CASCADA_REQUERIDA");
    let del = operar(
        &b,
        "eliminar_proyecto",
        json!({"id": pid, "version": 1, "confirmar_cascada": true}),
    );
    assert_eq!(del.estado, 200, "{}", del.json);
    assert_eq!(del.json["version"], 2);
    assert!(del.json["eliminado_en"].is_string());
    let tareas = filas(&b, "tareas", "");
    assert!(tareas[0]["eliminado_en"].is_string());
    assert_eq!(tareas[0]["version"], 2);
    let partes = filas(&b, "partes_horas", "");
    assert!(partes[0]["eliminado_en"].is_string());
    // Idempotente: repetir devuelve la fila sin comprobar la versión.
    let otra = operar(
        &b,
        "eliminar_proyecto",
        json!({"id": pid, "version": 99, "confirmar_cascada": true}),
    );
    assert_eq!(otra.json["id"], p.json["id"]);
}

#[test]
fn eliminar_proyecto_borra_sus_credenciales() {
    let b = banco();
    let p = operar(&b, "crear_proyecto", json!({"nombre": "P"}));
    let pid = p.json["id"].as_str().unwrap().to_owned();
    // `credenciales` (hito 5) ya existe: se inserta una a mano con un cifrado de formato válido.
    let cifrado = format!("v1.{}.{}", "A".repeat(16), "B".repeat(22));
    b.bd.escribir::<_, rusqlite::Error>(|tx| {
        tx.execute("INSERT INTO credenciales (id, usuario_id, proyecto_id, boveda_generacion, cifrado, creado_en, actualizado_en, version) VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, 1)",
            (uuid(900), U, &pid, uuid(901), &cifrado))?;
        Ok(())
    }).unwrap();
    assert_eq!(filas(&b, "credenciales", "").len(), 1);
    let r = operar(
        &b,
        "eliminar_proyecto",
        json!({"id": pid, "version": 1, "confirmar_cascada": true}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(filas(&b, "credenciales", "").len(), 0);
}

#[test]
fn marca_odoo_en_alta_y_edicion_crea_y_limpia_imputaciones() {
    let b = base();
    let h = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(10), "inicio_en": "2026-06-01T08:00:00Z", "fin_en": "2026-06-01T09:00:00Z", "imputado_en_odoo": true}),
    );
    assert_eq!(h.estado, 200, "{}", h.json);
    assert_eq!(h.json["imputado_en_odoo"], true);
    let imp = h.json["imputacion_odoo_id"].as_str().unwrap().to_owned();
    assert_eq!(filas(&b, "imputaciones_odoo", "").len(), 1);
    let hid = h.json["id"].as_str().unwrap().to_owned();
    // Desmarcar: la imputación huérfana se borra.
    let off = operar(
        &b,
        "editar_parte",
        json!({"id": hid, "version": 1, "imputado_en_odoo": false}),
    );
    assert_eq!(off.json["imputacion_odoo_id"], json!(null));
    assert_eq!(
        filas(&b, "imputaciones_odoo", &format!("id=eq.{imp}")).len(),
        0
    );
    // Marcar otra vez, y mover a otro día: nueva imputación para el nuevo día.
    let on = operar(
        &b,
        "editar_parte",
        json!({"id": hid, "version": 2, "imputado_en_odoo": true}),
    );
    let primera = on.json["imputacion_odoo_id"].as_str().unwrap().to_owned();
    let mv = operar(
        &b,
        "editar_parte",
        json!({"id": hid, "version": 3, "inicio_en": "2026-06-02T08:00:00Z", "fin_en": "2026-06-02T09:00:00Z"}),
    );
    assert_eq!(mv.estado, 200, "{}", mv.json);
    let nueva = mv.json["imputacion_odoo_id"].as_str().unwrap();
    assert_ne!(nueva, primera);
    let imps = filas(&b, "imputaciones_odoo", "");
    assert_eq!(imps.len(), 1);
    assert_eq!(imps[0]["id"], nueva);
}

#[test]
fn marca_odoo_con_tarea_inexistente_es_fk_antes_que_validar_fila() {
    // Rareza: `sincronizar_imputacion_odoo` corre antes que `validar_fila` e inserta la
    // imputación, así que la tarea desconocida da 23503 y no TAREA_NO_DISPONIBLE.
    let b = base();
    let r = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(999), "inicio_en": "2026-06-01T08:00:00Z", "fin_en": "2026-06-01T09:00:00Z", "imputado_en_odoo": true}),
    );
    assert_restriccion(
        &r,
        409,
        "23503",
        "imputaciones_odoo_tarea_id_usuario_id_fkey",
    );
    let sin_marca = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(999), "inicio_en": "2026-06-01T08:00:00Z", "fin_en": "2026-06-01T09:00:00Z"}),
    );
    assert_excepcion(&sin_marca, "TAREA_NO_DISPONIBLE");
}

#[test]
fn cronometro_idempotente_y_consultas() {
    let b = base();
    let op = "0c000000-0000-4000-8000-000000000001";
    let datos =
        json!({"operacion_id": op, "tarea_id": uuid(10), "inicio_en": "2026-06-01T08:00:00Z"});
    let a = operar(&b, "iniciar", datos.clone());
    assert_eq!(a.estado, 200, "{}", a.json);
    assert_eq!(a.json["ok"], true);
    let repetida = operar(&b, "iniciar", datos.clone());
    assert_eq!(repetida.json, a.json);
    let mut distinta = datos.clone();
    distinta["descripcion"] = json!("otra");
    assert_excepcion(&operar(&b, "iniciar", distinta), "OPERACION_ID_REUTILIZADO");
    assert_excepcion(
        &operar(&b, "detener", datos.clone()),
        "OPERACION_ID_REUTILIZADO",
    );
    let activo = operar(
        &b,
        "iniciar",
        json!({"operacion_id": "0c000000-0000-4000-8000-000000000002", "tarea_id": uuid(10)}),
    );
    assert_eq!(activo.json["ok"], false);
    assert_eq!(activo.json["codigo"], "CRONOMETRO_ACTIVO");
    let c = operar(&b, "consultar_cronometro", json!({}));
    assert_eq!(c.json["parte"]["id"], a.json["parte"]["id"]);
    let q = operar(&b, "consultar_operacion", json!({"operacion_id": op}));
    assert_eq!(q.json["encontrada"], true);
    assert_eq!(q.json["resultado"], a.json);
    let desconocida = operar(
        &b,
        "consultar_operacion",
        json!({"operacion_id": "0c000000-0000-4000-8000-0000000000ff"}),
    );
    assert_eq!(desconocida.json["encontrada"], false);
    let det = json!({"operacion_id": "0c000000-0000-4000-8000-000000000003", "parte_id": a.json["parte"]["id"]});
    let d = operar(&b, "detener", det.clone());
    assert_eq!(d.json["ok"], true);
    assert!(d.json["parte"]["fin_en"].is_string());
    assert_eq!(operar(&b, "detener", det).json, d.json);
    assert_eq!(
        operar(&b, "consultar_cronometro", json!({})).json["parte"],
        json!(null)
    );
}

#[test]
fn fichajes_son_del_hito_4() {
    let b = base();
    for a in [
        "fichar_entrada",
        "fichar_salida",
        "crear_fichaje",
        "editar_fichaje",
        "eliminar_fichaje",
    ] {
        let r = operar(&b, a, json!({"id": uuid(1)}));
        assert_eq!(r.estado, 501, "{a}");
        assert!(r.json["message"].as_str().unwrap().contains("TODO(hito 4)"));
    }
}

#[test]
fn semana_y_configuracion() {
    let b = banco();
    let c = operar(
        &b,
        "crear_configuracion_semanal",
        json!({"minutos_semanales": 1000, "dias": [3, 1, 5], "vigente_desde": "2026-07-06"}),
    );
    assert_eq!(c.estado, 200, "{}", c.json);
    let dias = filas(&b, "dias_configuracion_semanal", "order=dia_semana");
    // 1000 / 3 = 333 resto 1: el primer día (ordenado) recibe el minuto extra.
    let objetivos: Vec<i64> = dias
        .iter()
        .map(|d| d["minutos_objetivo"].as_i64().unwrap())
        .collect();
    assert_eq!(objetivos, vec![334, 333, 333]);
    let s = operar(&b, "generar_semana", json!({"lunes": "2026-07-06"}));
    assert_eq!(s.estado, 200, "{}", s.json);
    let js = s.json["jornadas"].as_array().unwrap();
    assert_eq!(js.len(), 3);
    assert_eq!(js[0]["fecha"], "2026-07-06");
    assert_eq!(js[0]["minutos_objetivo"], 334);
    // Repetir no duplica.
    operar(&b, "generar_semana", json!({"lunes": "2026-07-06"}));
    assert_eq!(filas(&b, "jornadas", "").len(), 3);
    // Una configuración con jornadas ya no admite días nuevos (validar_dia_nuevo), vía repositorio.
    let r =
        b.bd.escribir_rpc::<()>(Some(&b.bd.copia_estado().unwrap().generacion), |ctx| {
            let id = c.json["id"].as_str().unwrap();
            chambapp_core::repo::configuraciones::insertar_dia(ctx, id, 2, Some(1)).map(|_| ())
        });
    assert!(r.unwrap_err().es_excepcion("CONFIGURACION_YA_UTILIZADA"));
}

#[test]
fn la_hora_local_decide_la_jornada() {
    let b = banco();
    operar(
        &b,
        "editar_perfil",
        json!({"version": 1, "zona_horaria": "America/New_York"}),
    );
    let p = operar(&b, "crear_proyecto", json!({"nombre": "P"}));
    let t = operar(
        &b,
        "crear_tarea",
        json!({"proyecto_id": p.json["id"], "titulo": "T"}),
    );
    // 02:30Z del 2 de junio es aún el 1 de junio en Nueva York.
    let h = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": t.json["id"], "inicio_en": "2026-06-02T02:30:00Z", "fin_en": "2026-06-02T03:00:00Z"}),
    );
    assert_eq!(h.estado, 200, "{}", h.json);
    let j = filas(&b, "jornadas", "");
    assert_eq!(j[0]["fecha"], "2026-06-01");
    assert_eq!(j[0]["zona_horaria"], "America/New_York");
}
