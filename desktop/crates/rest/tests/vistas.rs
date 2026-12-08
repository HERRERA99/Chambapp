//! Las 8 vistas (anexo §6): redondeo, ausencias y casos límite.
#![allow(
    missing_docs,
    clippy::unreadable_literal,
    clippy::many_single_char_names,
    clippy::cast_possible_wrap,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss,
    clippy::assert_is_empty,
    clippy::too_many_lines
)]

mod comun;
use comun::*;
use serde_json::{Value, json};

fn una(b: &Banco, tabla: &str, query: &str) -> Value {
    let f = filas(b, tabla, query);
    assert_eq!(f.len(), 1, "{tabla}?{query}");
    f.into_iter().next().unwrap()
}

#[test]
fn partes_detalle_redondeo_y_duraciones() {
    let b = banco();
    con(
        &b,
        json!({
            "jornadas": [jornada(0x21, "2026-06-01", 480)],
            "proyectos": [proyecto(0x31, "P", json!({}))],
            "tareas": [
                tarea(0x41, 0x31, "T", json!({"odoo_id": "T9", "odoo_url": "https://odoo.example.com/x"})),
                tarea(0x42, 0x31, "Borrada", json!({"eliminado_en": SELLO})),
            ],
            "partes_horas": [
                parte(0x51, 0x21, 0x41, "2026-06-01T08:00:00+00:00", Some("2026-06-01T09:30:00+00:00"), 15, json!({})),
                parte(0x52, 0x21, 0x41, "2026-06-01T10:00:00+00:00", Some("2026-06-01T10:00:00.000001+00:00"), 15, json!({})),
                parte(0x53, 0x21, 0x41, "2026-06-01T11:00:00+00:00", Some("2026-06-01T11:15:00.000001+00:00"), 15, json!({})),
                parte(0x54, 0x21, 0x41, "2026-06-01T12:00:00+00:00", Some("2026-06-01T12:00:00.5+00:00"), 0, json!({})),
                parte(0x55, 0x21, 0x41, "2026-06-01T13:00:00+00:00", Some("2026-06-01T13:07:00+00:00"), 60, json!({})),
                parte(0x56, 0x21, 0x41, "2026-06-01T14:00:00+00:00", None, 15, json!({})),
                parte(0x57, 0x21, 0x41, "2026-06-01T15:00:00+00:00", Some("2026-06-01T16:00:00+00:00"), 5, json!({"eliminado_en": SELLO})),
                parte(0x58, 0x21, 0x42, "2026-06-01T17:00:00+00:00", Some("2026-06-01T18:00:00+00:00"), 5, json!({})),
            ],
        }),
    );
    let f = filas(
        &b,
        "partes_detalle",
        "select=id,duracion_real_segundos,duracion_imputada_segundos,fecha,zona_horaria,proyecto_id,odoo_id,inicio_imputado_en,fin_imputado_en&order=inicio_en",
    );
    assert_eq!(f.len(), 6, "sin partes borrados ni de tareas borradas");
    let d = |i: usize| {
        (
            f[i]["duracion_real_segundos"].clone(),
            f[i]["duracion_imputada_segundos"].clone(),
        )
    };
    assert_eq!(d(0), (json!(5400), json!(5400)), "exacto: sin pasarse");
    assert_eq!(
        d(1),
        (json!(0.000001), json!(900)),
        "1 µs sube al intervalo"
    );
    assert_eq!(d(2), (json!(900.000001), json!(1800)), "15 min + 1 µs");
    assert_eq!(d(3), (json!(0.5), json!(0.5)), "intervalo 0: sin redondeo");
    assert_eq!(d(4), (json!(420), json!(3600)), "60 min");
    assert_eq!(d(5), (Value::Null, Value::Null), "en curso: sin duración");
    assert_eq!(f[0]["fecha"], "2026-06-01");
    assert_eq!(f[0]["odoo_id"], "T9");
    assert_eq!(f[0]["proyecto_id"], uuid(0x31));
    assert_eq!(f[0]["inicio_imputado_en"], "2026-06-01T08:00:00+00:00");
    assert_eq!(f[0]["fin_imputado_en"], "2026-06-01T09:30:00+00:00");
}

fn semilla_resumenes() -> Banco {
    let b = banco();
    con(
        &b,
        json!({
            "jornadas": [
                jornada(0x21, "2026-06-01", 480), jornada(0x22, "2026-06-02", 480),
                jornada(0x23, "2026-06-03", 480), jornada(0x24, "2026-06-07", 480),
                jornada(0x25, "2026-06-08", 480),
            ],
            "proyectos": [proyecto(0x31, "P1", json!({})), proyecto(0x32, "P2", json!({})),
                          proyecto(0x33, "Borrado", json!({"eliminado_en": SELLO}))],
            "tareas": [
                tarea(0x41, 0x31, "T1", json!({})), tarea(0x42, 0x32, "T2", json!({})),
                tarea(0x43, 0x31, "Borrada", json!({"eliminado_en": SELLO})),
            ],
            "partes_horas": [
                parte(0x51, 0x21, 0x41, "2026-06-01T08:00:00+00:00", Some("2026-06-01T09:30:00+00:00"), 15, json!({})),
                parte(0x52, 0x21, 0x42, "2026-06-01T10:00:00+00:00", Some("2026-06-01T12:00:00.5+00:00"), 15, json!({})),
                parte(0x53, 0x21, 0x41, "2026-06-01T13:00:00+00:00", None, 15, json!({})),
                parte(0x54, 0x22, 0x41, "2026-06-02T09:00:00+00:00", Some("2026-06-02T10:00:00.5+00:00"), 0, json!({})),
                parte(0x55, 0x22, 0x43, "2026-06-02T11:00:00+00:00", Some("2026-06-02T12:00:00+00:00"), 15, json!({})),
            ],
            "ausencias": [
                ausencia(0x81, "asuntos_propios", "2026-06-01", "2026-06-01", Some(120)),
                ausencia(0x82, "vacaciones", "2026-06-02", "2026-06-02", None),
                ausencia(0x83, "asuntos_propios", "2026-06-02", "2026-06-02", Some(60)),
                ausencia(0x84, "asuntos_propios", "2026-06-03", "2026-06-03", Some(600)),
                ausencia(0x85, "vacaciones", "2026-06-07", "2026-06-08", None),
                ausencia(0x86, "asuntos_propios", "2026-06-07", "2026-06-07", Some(30)),
            ],
        }),
    );
    b
}

#[test]
fn resumen_jornadas_con_ausencias() {
    let b = semilla_resumenes();
    let por_fecha = |f: &str| una(&b, "resumen_jornadas", &format!("select=*&fecha=eq.{f}"));
    // 06-01: asuntos propios de 120 min restan; 12600.5 s reales; 5400 + 8100 imputados; 1 en curso.
    let j1 = por_fecha("2026-06-01");
    assert_eq!(j1["jornada_id"], uuid(0x21));
    assert_eq!(j1["minutos_objetivo"], 360);
    assert_eq!(j1["segundos_reales"], json!(12600.5));
    assert_eq!(j1["segundos_imputados"], 13500);
    assert_eq!(j1["saldo_segundos"], json!(13500 - 360 * 60));
    assert_eq!(j1["partes_en_curso"], 1);
    // 06-02: vacaciones -> objetivo 0 (los asuntos propios del mismo día no cuentan);
    // el parte de la tarea borrada no suma.
    let j2 = por_fecha("2026-06-02");
    assert_eq!(j2["minutos_objetivo"], 0);
    assert_eq!(j2["segundos_reales"], json!(3600.5));
    assert_eq!(j2["segundos_imputados"], json!(3600.5));
    assert_eq!(j2["saldo_segundos"], json!(3600.5));
    assert_eq!(j2["partes_en_curso"], 0);
    // 06-03: asuntos propios mayores que el objetivo -> GREATEST(0, ...) = 0.
    let j3 = por_fecha("2026-06-03");
    assert_eq!(
        (j3["minutos_objetivo"].clone(), j3["saldo_segundos"].clone()),
        (json!(0), json!(0))
    );
    // 06-07: vacaciones 06-07..06-08 cubren ambos días.
    assert_eq!(por_fecha("2026-06-07")["minutos_objetivo"], 0);
    assert_eq!(por_fecha("2026-06-08")["minutos_objetivo"], 0);
}

#[test]
fn resumen_semanas_agrupa_por_lunes() {
    let b = semilla_resumenes();
    let f = filas(&b, "resumen_semanas", "select=*&order=lunes");
    assert_eq!(f.len(), 2, "lunes 06-01 (06-01..06-07) y lunes 06-08");
    assert_eq!(f[0]["lunes"], "2026-06-01");
    assert_eq!(f[1]["lunes"], "2026-06-08");
    assert_eq!(f[0]["usuario_id"], U);
    assert_eq!(
        f[0]["minutos_objetivo"], 360,
        "360 + 0 + 0 + 0 (domingo con vacaciones)"
    );
    assert_eq!(f[0]["segundos_reales"].as_f64(), Some(12600.5 + 3600.5));
    assert_eq!(f[0]["segundos_imputados"].as_f64(), Some(13500.0 + 3600.5));
    assert_eq!(
        f[0]["saldo_segundos"].as_f64(),
        Some(13500.0 - 21600.0 + 3600.5)
    );
}

#[test]
fn resumen_tareas_y_proyectos() {
    let b = semilla_resumenes();
    let t1 = una(
        &b,
        "resumen_tareas",
        &format!("select=*&tarea_id=eq.{}", uuid(0x41)),
    );
    assert_eq!(t1["proyecto_id"], uuid(0x31));
    assert_eq!(t1["segundos_reales"].as_f64(), Some(5400.0 + 3600.5));
    assert_eq!(t1["segundos_imputados"].as_f64(), Some(5400.0 + 3600.5));
    let t2 = una(
        &b,
        "resumen_tareas",
        &format!("select=*&tarea_id=eq.{}", uuid(0x42)),
    );
    assert_eq!(t2["segundos_imputados"], 8100);
    assert_eq!(
        filas(&b, "resumen_tareas", "select=tarea_id").len(),
        2,
        "sin la tarea borrada"
    );
    let p1 = una(
        &b,
        "resumen_proyectos",
        &format!("select=*&proyecto_id=eq.{}", uuid(0x31)),
    );
    assert_eq!(p1["segundos_reales"], t1["segundos_reales"]);
    let p2 = una(
        &b,
        "resumen_proyectos",
        &format!("select=*&proyecto_id=eq.{}", uuid(0x32)),
    );
    assert_eq!(p2["segundos_reales"], json!(7200.5));
    assert_eq!(
        filas(&b, "resumen_proyectos", "select=proyecto_id").len(),
        2,
        "sin el proyecto borrado"
    );
    // Proyecto sin tareas: sumas a 0.
    con(
        &b,
        json!({"proyectos": [proyecto(0x31, "Vacío", json!({}))]}),
    );
    let v = una(
        &b,
        "resumen_proyectos",
        "select=segundos_reales,segundos_imputados",
    );
    assert_eq!(v, json!({"segundos_reales": 0, "segundos_imputados": 0}));
}

#[test]
fn fichajes_detalle() {
    let b = banco();
    let fichaje = |id: u64, ini: &str, fin: Option<&str>, borrado: Option<&str>| {
        json!({
        "id": uuid(id), "usuario_id": U, "jornada_id": uuid(0x21), "inicio_en": ini, "fin_en": fin,
        "eliminado_en": borrado, "creado_en": SELLO, "actualizado_en": SELLO, "version": 1})
    };
    con(
        &b,
        json!({
            "jornadas": [jornada(0x21, "2026-06-01", 480)],
            "fichajes": [
                fichaje(0x61, "2026-06-01T07:00:00.123456+00:00", Some("2026-06-01T15:00:00+00:00"), None),
                fichaje(0x62, "2026-06-01T16:00:00+00:00", None, None),
                fichaje(0x63, "2026-06-01T17:00:00+00:00", Some("2026-06-01T18:00:00+00:00"), Some(SELLO)),
            ],
        }),
    );
    let f = filas(
        &b,
        "fichajes_detalle",
        "select=id,fecha,zona_horaria,duracion_segundos,eliminado_en&order=inicio_en",
    );
    assert_eq!(f.len(), 2, "sin el borrado");
    assert_eq!(f[0]["duracion_segundos"], json!(28799.876544));
    assert_eq!(f[0]["fecha"], "2026-06-01");
    assert_eq!(f[0]["zona_horaria"], "Europe/Madrid");
    assert!(f[1]["duracion_segundos"].is_null(), "fichaje abierto");
    assert_eq!(
        filas(&b, "fichajes", "select=id").len(),
        3,
        "la tabla sí los incluye"
    );
}

#[test]
fn notas_detalle_y_credenciales_detalle() {
    let b = banco();
    let nota = |id: u64| {
        json!({"id": uuid(id), "usuario_id": U, "titulo": format!("Nota {id}"), "contenido_md": "x",
        "creado_en": SELLO, "actualizado_en": SELLO, "version": 1, "cifrado": null, "boveda_generacion": null})
    };
    let cifrado = "v1.iviviviviviviviv.AAAAAAAAAAAAAAAAAAAAAAAA";
    con(
        &b,
        json!({
            "proyectos": [proyecto(0x31, "Vivo", json!({})), proyecto(0x32, "Borrado", json!({"eliminado_en": SELLO}))],
            "tareas": [tarea(0x41, 0x31, "Viva", json!({})), tarea(0x42, 0x31, "Borrada", json!({"eliminado_en": SELLO})),
                       tarea(0x43, 0x32, "De proyecto borrado", json!({}))],
            "notas": [nota(0x91), nota(0x92)],
            "nota_proyectos": [
                {"nota_id": uuid(0x91), "proyecto_id": uuid(0x31), "usuario_id": U},
                {"nota_id": uuid(0x91), "proyecto_id": uuid(0x32), "usuario_id": U},
                {"nota_id": uuid(0x91), "proyecto_id": uuid(0xfff), "usuario_id": U},
            ],
            "nota_tareas": [
                {"nota_id": uuid(0x91), "tarea_id": uuid(0x43), "usuario_id": U},
                {"nota_id": uuid(0x91), "tarea_id": uuid(0x41), "usuario_id": U},
                {"nota_id": uuid(0x91), "tarea_id": uuid(0x42), "usuario_id": U},
            ],
            "bovedas": [{"usuario_id": U, "generacion": uuid(0xb0), "sal": "AAAAAAAAAAAAAAAAAAAAAA", "iteraciones": 600000,
                "clave_envuelta": cifrado, "creado_en": SELLO, "actualizado_en": SELLO, "version": 1}],
            "credenciales": [
                {"id": uuid(0xc1), "usuario_id": U, "proyecto_id": uuid(0x31), "boveda_generacion": uuid(0xb0), "cifrado": cifrado,
                 "creado_en": SELLO, "actualizado_en": SELLO, "version": 1},
                {"id": uuid(0xc2), "usuario_id": U, "proyecto_id": uuid(0x32), "boveda_generacion": uuid(0xb0), "cifrado": cifrado,
                 "creado_en": SELLO, "actualizado_en": SELLO, "version": 1},
                {"id": uuid(0xc3), "usuario_id": U, "proyecto_id": uuid(0xfff), "boveda_generacion": uuid(0xb0), "cifrado": cifrado,
                 "creado_en": SELLO, "actualizado_en": SELLO, "version": 1},
            ],
        }),
    );
    let n = una(
        &b,
        "notas_detalle",
        &format!("select=*&usuario_id=eq.{U}&id=eq.{}", uuid(0x91)),
    );
    // Proyectos: ordenados, sin los de proyectos borrados (el desconocido sí, como en Postgres).
    assert_eq!(n["proyecto_ids"], json!([uuid(0x31), uuid(0xfff)]));
    // Tareas: sin la borrada ni la de proyecto borrado.
    assert_eq!(n["tarea_ids"], json!([uuid(0x41)]));
    let vacia = una(
        &b,
        "notas_detalle",
        &format!("select=proyecto_ids,tarea_ids&id=eq.{}", uuid(0x92)),
    );
    assert_eq!(vacia, json!({"proyecto_ids": [], "tarea_ids": []}));
    assert_eq!(filas(&b, "notas_detalle", "select=id").len(), 2);
    let c = filas(&b, "credenciales_detalle", "select=id&order=id");
    assert_eq!(
        c,
        vec![json!({"id": uuid(0xc1)}), json!({"id": uuid(0xc3)})],
        "sin la de proyecto borrado"
    );
    assert_eq!(filas(&b, "credenciales", "select=id").len(), 3);
}

#[test]
fn el_redondeo_sql_coincide_con_la_funcion_de_rust() {
    use chambapp_core::redondeo::{INTERVALOS_REDONDEO, redondear_duracion_superior};
    let b = banco();
    let mut partes = Vec::new();
    let mut esperados = Vec::new();
    let base = chambapp_core::tiempo::parsear_timestamptz("2026-06-01T00:00:00+00:00").unwrap();
    let duraciones: [i64; 12] = [
        1,
        999_999,
        1_000_000,
        59_999_999,
        60_000_000,
        299_999_999,
        300_000_001,
        899_999_999,
        900_000_000,
        900_000_001,
        3_599_999_999,
        3_600_000_001,
    ];
    let mut n = 0x1000;
    for &i in &INTERVALOS_REDONDEO {
        for &d in &duraciones {
            n += 1;
            // Cada parte en su propio rango (el solape aún no se valida en este hito).
            let inicio = base + n as i64 * 10_000_000_000;
            let f = |m: i64| chambapp_core::tiempo::formatear_timestamptz(m).unwrap();
            partes.push(parte(
                n,
                0x21,
                0x41,
                &f(inicio),
                Some(&f(inicio + d)),
                i,
                json!({}),
            ));
            esperados.push((uuid(n), redondear_duracion_superior(d, i).unwrap()));
        }
    }
    con(
        &b,
        json!({
            "jornadas": [jornada(0x21, "2026-06-01", 480)],
            "proyectos": [proyecto(0x31, "P", json!({}))],
            "tareas": [tarea(0x41, 0x31, "T", json!({}))],
            "partes_horas": partes,
        }),
    );
    let f = filas(
        &b,
        "partes_detalle",
        "select=id,duracion_imputada_segundos&limit=1000",
    );
    assert_eq!(f.len(), esperados.len());
    for (id, micros) in esperados {
        let fila = f.iter().find(|x| x["id"] == id.as_str()).unwrap();
        let segundos = fila["duracion_imputada_segundos"].as_f64().unwrap();
        assert!(
            (segundos - micros as f64 / 1e6).abs() < 1e-9,
            "{id}: {segundos} frente a {micros} µs"
        );
    }
}
