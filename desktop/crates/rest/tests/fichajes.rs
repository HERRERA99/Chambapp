//! Pruebas de las acciones de fichajes de `chambapp_operar`: `fichar_entrada`, `fichar_salida`,
//! `crear_fichaje`, `editar_fichaje` y `eliminar_fichaje`, contra el SQL de referencia.
#![allow(
    missing_docs,
    clippy::many_single_char_names,
    clippy::unreadable_literal,
    clippy::needless_pass_by_value
)]

mod comun;

use comun::*;
use serde_json::{Value, json};

const HORA: i64 = 3_600_000_000;
/// "Ahora" del reloj de las pruebas (`AHORA_MICROS`) tal como lo devuelve la API.
const AHORA_ISO: &str = "2027-01-15T08:00:00+00:00";
/// `AHORA_ISO` mas una hora.
const UNA_HORA_DESPUES_ISO: &str = "2027-01-15T09:00:00+00:00";

/// Fichaje sembrado directamente en la base (sin pasar por la RPC). `extra` sobrescribe columnas.
fn fichaje(id: u64, jornada: u64, inicio: &str, fin: Option<&str>, extra: Value) -> Value {
    let mut f = json!({"id": uuid(id), "usuario_id": U, "jornada_id": uuid(jornada),
        "inicio_en": inicio, "fin_en": fin, "eliminado_en": null, "creado_en": SELLO,
        "actualizado_en": SELLO, "version": 1});
    for (k, v) in extra.as_object().unwrap() {
        f[k] = v.clone();
    }
    f
}

/// Banco con la jornada 20 (2026-06-01, Europe/Madrid) y los fichajes dados.
fn sembrar(fichajes: Vec<Value>) -> Banco {
    let b = banco();
    con(
        &b,
        json!({"jornadas": [jornada(20, "2026-06-01", 480)], "fichajes": fichajes}),
    );
    b
}

fn base() -> Banco {
    sembrar(vec![])
}

/// Banco con un fichaje creado por `crear_fichaje` 08:00-09:00Z del 1 de junio (versión 1).
fn con_fichaje_editable() -> Banco {
    let b = base();
    let r = crear(&b, 1, "2026-06-01T08:00:00Z", "2026-06-01T09:00:00Z");
    assert_eq!(r.estado, 200, "{}", r.json);
    b
}

fn entrada(b: &Banco, id: u64) -> Resp {
    operar(b, "fichar_entrada", json!({"id": uuid(id)}))
}

fn salida(b: &Banco, id: u64, version: i64) -> Resp {
    operar(
        b,
        "fichar_salida",
        json!({"id": uuid(id), "version": version}),
    )
}

fn crear(b: &Banco, id: u64, inicio: &str, fin: &str) -> Resp {
    operar(
        b,
        "crear_fichaje",
        json!({"id": uuid(id), "inicio_en": inicio, "fin_en": fin}),
    )
}

fn editar(b: &Banco, id: u64, version: i64, extra: Value) -> Resp {
    let mut datos = json!({"id": uuid(id), "version": version});
    for (k, v) in extra.as_object().unwrap() {
        datos[k] = v.clone();
    }
    operar(b, "editar_fichaje", datos)
}

fn eliminar(b: &Banco, id: u64, version: i64) -> Resp {
    operar(
        b,
        "eliminar_fichaje",
        json!({"id": uuid(id), "version": version}),
    )
}

/// Fila de `fichajes` con ese id (debe existir una sola).
fn fila(b: &Banco, id: u64) -> Value {
    let f = filas(b, "fichajes", &format!("id=eq.{}", uuid(id)));
    assert_eq!(f.len(), 1, "fichaje {id}");
    f[0].clone()
}

/// Número de filas de una tabla.
fn n(b: &Banco, tabla: &str) -> usize {
    filas(b, tabla, "").len()
}

/// Comprueba un error de tipo de Postgres (400) con su SQLSTATE en `code`.
fn assert_tipo(r: &Resp, codigo: &str) {
    assert_eq!(r.estado, 400, "{codigo}: {}", r.json);
    assert_eq!(r.json["code"], codigo, "{}", r.json);
}

// ---------------------------------------------------------------------------------------------
// fichar_entrada
// ---------------------------------------------------------------------------------------------

#[test]
fn fichar_entrada_crea_fichaje_abierto_y_jornada_local() {
    let b = base();
    let r = entrada(&b, 1);
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(1));
    assert_eq!(r.json["inicio_en"], AHORA_ISO);
    assert!(r.json["fin_en"].is_null(), "{}", r.json);
    assert_eq!(r.json["version"], 1);
    // La jornada es la del día local de Europe/Madrid (2027-01-15 09:00 local), sin configuración.
    let nueva = filas(&b, "jornadas", "fecha=eq.2027-01-15");
    assert_eq!(nueva.len(), 1);
    assert_eq!(nueva[0]["zona_horaria"], "Europe/Madrid");
    assert_eq!(nueva[0]["minutos_objetivo"], 0, "sin configuración semanal");
    assert_eq!(r.json["jornada_id"], nueva[0]["id"]);
    assert_eq!(fila(&b, 1), r.json);
    assert_eq!(n(&b, "jornadas"), 2);
}

#[test]
fn fichar_entrada_reintento_identico_devuelve_la_respuesta_guardada() {
    let b = base();
    let primera = entrada(&b, 1);
    assert_eq!(primera.estado, 200, "{}", primera.json);
    let segunda = entrada(&b, 1);
    assert_eq!(segunda.estado, 200, "{}", segunda.json);
    assert_eq!(segunda.json, primera.json);
    // Un reintento posterior devuelve lo guardado aunque el reloj haya avanzado.
    b.reloj.avanzar(HORA);
    let tercera = entrada(&b, 1);
    assert_eq!(tercera.json, primera.json);
    assert_eq!(n(&b, "fichajes"), 1);
    assert_eq!(n(&b, "jornadas"), 2);
}

#[test]
fn fichar_entrada_mismo_id_con_otros_datos_es_reutilizado() {
    let b = base();
    assert_eq!(
        operar(&b, "fichar_entrada", json!({"id": uuid(1)})).estado,
        200
    );
    let r = operar(
        &b,
        "fichar_entrada",
        json!({"id": uuid(1), "notas": "otra"}),
    );
    assert_excepcion(&r, "FICHAJE_ID_REUTILIZADO");
    assert_eq!(n(&b, "fichajes"), 1);
}

#[test]
fn fichar_entrada_con_id_de_fichaje_creado_por_otra_operacion() {
    let b = con_fichaje_editable();
    assert_excepcion(&entrada(&b, 1), "FICHAJE_ID_REUTILIZADO");
    assert_eq!(n(&b, "fichajes"), 1);
}

#[test]
fn segundo_fichaje_abierto_choca_con_la_exclusion() {
    // Discrepancia con la expectativa del encargo (23505 `un_fichaje_abierto_por_usuario`): en el
    // SQL el `EXCLUDE` de solapes se crea inline en `create table fichajes` y el índice único
    // parcial después (migración 20261002190139). Dos fichajes abiertos tienen rangos
    // `[inicio, infinito)` que siempre se solapan, así que Postgres comprueba antes el `EXCLUDE`
    // y responde 23P01. El binario hace lo mismo (`comprobar_indices` mira el solape primero), así
    // que se fija ese comportamiento. El índice único no es alcanzable por la RPC.
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    let r = entrada(&b, 2);
    assert_restriccion(&r, 400, "23P01", "fichajes_usuario_id_tstzrange_excl");
    assert_eq!(n(&b, "fichajes"), 1);
}

// ---------------------------------------------------------------------------------------------
// fichar_salida
// ---------------------------------------------------------------------------------------------

#[test]
fn fichar_salida_exige_version_de_al_menos_1() {
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    for datos in [
        json!({"id": uuid(1)}),
        json!({"id": uuid(1), "version": null}),
        json!({"id": uuid(1), "version": 0}),
        json!({"id": uuid(1), "version": -1}),
    ] {
        assert_excepcion(&operar(&b, "fichar_salida", datos), "CONFLICTO_VERSION");
    }
    assert!(fila(&b, 1)["fin_en"].is_null());
}

#[test]
fn fichar_salida_cierra_el_fichaje_con_el_reloj_avanzado() {
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    b.reloj.avanzar(HORA);
    let r = salida(&b, 1, 1);
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["fin_en"], UNA_HORA_DESPUES_ISO);
    assert_eq!(r.json["version"], 2);
    let f = fila(&b, 1);
    assert_eq!(f["inicio_en"], AHORA_ISO);
    assert_eq!(f["fin_en"], UNA_HORA_DESPUES_ISO);
    assert_eq!(f["version"], 2);
}

#[test]
fn fichar_salida_con_reloj_parado_es_intervalo_futuro() {
    // Rareza del SQL: con el reloj sin avanzar, `inicio_en == ahora`, así que
    // `greatest(ahora, inicio_en + 1 µs)` deja `fin_en = ahora + 1 µs`. Ese fin es posterior a
    // `clock_timestamp()` y `validar_fichaje` lo rechaza como futuro. Con un reloj real no pasa,
    // porque el tiempo avanza entre las dos llamadas.
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    assert_excepcion(&salida(&b, 1, 1), "INTERVALO_REAL_FUTURO");
    let f = fila(&b, 1);
    assert!(f["fin_en"].is_null());
    assert_eq!(f["version"], 1);
}

#[test]
fn fichar_salida_sobre_cerrado_devuelve_la_fila_sin_cambiarla() {
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    b.reloj.avanzar(HORA);
    assert_eq!(salida(&b, 1, 1).estado, 200);
    let antes = fila(&b, 1);
    let r = salida(&b, 1, 2);
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["version"], 2);
    assert_eq!(fila(&b, 1), antes, "no cambia ni la versión ni las marcas");
}

#[test]
fn fichar_salida_con_version_distinta_es_conflicto() {
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    b.reloj.avanzar(HORA);
    assert_excepcion(&salida(&b, 1, 2), "CONFLICTO_VERSION");
    assert!(fila(&b, 1)["fin_en"].is_null());
    assert_eq!(salida(&b, 1, 1).estado, 200);
    // Cerrado en versión 2: una versión que no coincide con ninguna operación previa conflicta.
    assert_excepcion(&salida(&b, 1, 3), "CONFLICTO_VERSION");
}

#[test]
fn fichar_salida_id_inexistente_no_disponible() {
    let b = base();
    assert_excepcion(&salida(&b, 99, 1), "FICHAJE_NO_DISPONIBLE");
}

#[test]
fn fichar_salida_sobre_eliminado_no_disponible() {
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    b.reloj.avanzar(HORA);
    assert_eq!(eliminar(&b, 1, 1).estado, 200);
    assert_excepcion(&salida(&b, 1, 2), "FICHAJE_NO_DISPONIBLE");
}

#[test]
fn fichar_salida_reintento_devuelve_lo_guardado_aunque_la_version_haya_cambiado() {
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    b.reloj.avanzar(HORA);
    let primera = salida(&b, 1, 1);
    assert_eq!(primera.estado, 200, "{}", primera.json);
    assert_eq!(eliminar(&b, 1, 2).estado, 200);
    assert_eq!(fila(&b, 1)["version"], 3);
    let reintento = salida(&b, 1, 1);
    assert_eq!(reintento.estado, 200, "{}", reintento.json);
    assert_eq!(reintento.json, primera.json);
}

// ---------------------------------------------------------------------------------------------
// crear_fichaje
// ---------------------------------------------------------------------------------------------

#[test]
fn crear_fichaje_acepta_instantes_con_zona() {
    // Todas las formas representan 2026-06-01 08:00Z; la jornada 20 (día local 1 de junio) se reutiliza.
    for inicio in [
        "2026-06-01T08:00:00Z",
        "2026-06-01T10:00:00+02:00",
        "2026-06-01T08:00Z",
        "2026-06-01T08:00:00.500Z",
    ] {
        let b = base();
        let r = crear(&b, 1, inicio, "2026-06-01T09:00:00Z");
        assert_eq!(r.estado, 200, "{inicio}: {}", r.json);
        assert_eq!(r.json["jornada_id"], uuid(20), "{inicio}");
        assert_eq!(n(&b, "jornadas"), 1, "{inicio}");
    }
}

#[test]
fn crear_fichaje_usa_el_dia_local_del_perfil() {
    let b = base();
    // 23:30Z del 1 de junio son las 01:30 del 2 en Madrid: la jornada es la del 2.
    let r = crear(&b, 1, "2026-06-01T23:30:00Z", "2026-06-01T23:45:00Z");
    assert_eq!(r.estado, 200, "{}", r.json);
    let nueva = filas(&b, "jornadas", "fecha=eq.2026-06-02");
    assert_eq!(nueva.len(), 1);
    assert_eq!(r.json["jornada_id"], nueva[0]["id"]);
    assert_eq!(n(&b, "jornadas"), 2);
}

#[test]
fn crear_fichaje_en_un_dia_con_jornada_reutiliza_la_jornada() {
    let b = base();
    assert_eq!(
        crear(&b, 1, "2026-06-01T08:00:00Z", "2026-06-01T09:00:00Z").estado,
        200
    );
    assert_eq!(
        crear(&b, 2, "2026-06-01T10:00:00Z", "2026-06-01T11:00:00Z").estado,
        200
    );
    assert_eq!(n(&b, "jornadas"), 1);
    assert_eq!(fila(&b, 2)["jornada_id"], uuid(20));
}

#[test]
fn crear_fichaje_reintento_identico_devuelve_lo_guardado() {
    let b = base();
    let primera = crear(&b, 1, "2026-06-01T08:00:00Z", "2026-06-01T09:00:00Z");
    assert_eq!(primera.estado, 200, "{}", primera.json);
    let segunda = crear(&b, 1, "2026-06-01T08:00:00Z", "2026-06-01T09:00:00Z");
    assert_eq!(segunda.estado, 200, "{}", segunda.json);
    assert_eq!(segunda.json, primera.json);
    assert_eq!(n(&b, "fichajes"), 1);
}

#[test]
fn crear_fichaje_con_id_de_fichaje_existente_es_reutilizado() {
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    let r = crear(&b, 1, "2026-06-01T08:00:00Z", "2026-06-01T09:00:00Z");
    assert_excepcion(&r, "FICHAJE_ID_REUTILIZADO");
}

#[test]
fn crear_fichaje_sin_inicio_es_entrada_requerida() {
    let b = base();
    let sin_clave = operar(
        &b,
        "crear_fichaje",
        json!({"id": uuid(1), "fin_en": "2026-06-01T09:00:00Z"}),
    );
    assert_excepcion(&sin_clave, "ENTRADA_REQUERIDA");
    let nulo = operar(
        &b,
        "crear_fichaje",
        json!({"id": uuid(1), "inicio_en": null, "fin_en": "2026-06-01T09:00:00Z"}),
    );
    assert_excepcion(&nulo, "ENTRADA_REQUERIDA");
    assert_eq!(n(&b, "fichajes"), 0);
}

#[test]
fn crear_fichaje_sin_zona_horaria_es_zona_requerida() {
    let b = base();
    for inicio in [
        "2026-06-01T08:00:00",
        "2026-06-01T08:00",
        "2026-06-01 08:00:00Z",
    ] {
        let r = operar(
            &b,
            "crear_fichaje",
            json!({"id": uuid(1), "inicio_en": inicio, "fin_en": "2026-06-01T09:00:00Z"}),
        );
        assert_excepcion(&r, "ZONA_HORARIA_REQUERIDA");
    }
    assert_eq!(n(&b, "fichajes"), 0);
}

#[test]
fn crear_fichaje_fin_con_formato_malo_y_sin_inicio_es_zona_requerida() {
    // `instante_fichaje(fin)` se evalúa antes que la comprobación de `ENTRADA_REQUERIDA`.
    let b = base();
    let r = operar(
        &b,
        "crear_fichaje",
        json!({"id": uuid(1), "fin_en": "2026-06-01T09:00:00"}),
    );
    assert_excepcion(&r, "ZONA_HORARIA_REQUERIDA");
}

#[test]
fn crear_fichaje_fin_no_posterior_viola_el_check() {
    let b = base();
    for (inicio, fin) in [
        ("2026-06-01T10:00:00Z", "2026-06-01T09:00:00Z"),
        ("2026-06-01T09:00:00Z", "2026-06-01T09:00:00Z"),
    ] {
        let r = crear(&b, 1, inicio, fin);
        assert_restriccion(&r, 400, "23514", "fichajes_intervalo_valido");
        assert!(
            r.json["details"]
                .as_str()
                .unwrap()
                .starts_with("Failing row contains ("),
            "{}",
            r.json
        );
    }
    assert_eq!(n(&b, "fichajes"), 0);
}

#[test]
fn crear_fichaje_con_instante_futuro_es_intervalo_real_futuro() {
    let b = base();
    // Inicio futuro, y también inicio pasado con fin futuro.
    assert_excepcion(
        &crear(&b, 1, "2027-01-15T09:00:00Z", "2027-01-15T10:00:00Z"),
        "INTERVALO_REAL_FUTURO",
    );
    assert_excepcion(
        &crear(&b, 1, "2027-01-15T07:00:00Z", "2027-01-15T09:00:00Z"),
        "INTERVALO_REAL_FUTURO",
    );
    assert_eq!(n(&b, "fichajes"), 0);
}

#[test]
fn crear_fichaje_solapado_viola_la_exclusion() {
    let b = sembrar(vec![fichaje(
        1,
        20,
        "2026-06-01T07:00:00Z",
        Some("2026-06-01T09:00:00Z"),
        json!({}),
    )]);
    let r = crear(&b, 2, "2026-06-01T08:00:00Z", "2026-06-01T10:00:00Z");
    assert_restriccion(&r, 400, "23P01", "fichajes_usuario_id_tstzrange_excl");
    assert!(
        r.json["message"]
            .as_str()
            .unwrap()
            .contains("conflicting key value violates exclusion constraint"),
        "{}",
        r.json
    );
    assert_eq!(n(&b, "fichajes"), 1);
}

#[test]
fn crear_fichaje_borrado_no_solapa() {
    let b = sembrar(vec![fichaje(
        1,
        20,
        "2026-06-01T08:00:00Z",
        Some("2026-06-01T09:00:00Z"),
        json!({"eliminado_en": SELLO}),
    )]);
    let r = crear(&b, 2, "2026-06-01T08:00:00Z", "2026-06-01T09:00:00Z");
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(n(&b, "fichajes"), 2);
}

#[test]
fn crear_fichaje_contiguo_no_solapa() {
    // Intervalos [a, b) + [b, c) no se solapan.
    let b = sembrar(vec![fichaje(
        1,
        20,
        "2026-06-01T08:00:00Z",
        Some("2026-06-01T09:00:00Z"),
        json!({}),
    )]);
    assert_eq!(
        crear(&b, 2, "2026-06-01T09:00:00Z", "2026-06-01T10:00:00Z").estado,
        200
    );
    assert_eq!(
        crear(&b, 3, "2026-06-01T07:00:00Z", "2026-06-01T08:00:00Z").estado,
        200
    );
    assert_eq!(n(&b, "fichajes"), 3);
}

#[test]
fn crear_fichaje_sin_id_es_id_requerido() {
    let b = base();
    let sin = operar(
        &b,
        "crear_fichaje",
        json!({"inicio_en": "2026-06-01T08:00:00Z", "fin_en": "2026-06-01T09:00:00Z"}),
    );
    assert_excepcion(&sin, "FICHAJE_ID_REQUERIDO");
    let nulo = operar(
        &b,
        "crear_fichaje",
        json!({"id": null, "inicio_en": "2026-06-01T08:00:00Z", "fin_en": "2026-06-01T09:00:00Z"}),
    );
    assert_excepcion(&nulo, "FICHAJE_ID_REQUERIDO");
}

#[test]
fn crear_fichaje_id_no_uuid_es_22p02() {
    let b = base();
    let r = operar(
        &b,
        "crear_fichaje",
        json!({"id": "no-es-un-uuid", "inicio_en": "2026-06-01T08:00:00Z", "fin_en": "2026-06-01T09:00:00Z"}),
    );
    assert_tipo(&r, "22P02");
}

#[test]
fn crear_fichaje_fecha_imposible_es_22008() {
    let b = base();
    let r = crear(&b, 1, "2026-02-30T08:00:00Z", "2026-02-30T09:00:00Z");
    assert_tipo(&r, "22008");
    assert_eq!(n(&b, "fichajes"), 0);
}

// ---------------------------------------------------------------------------------------------
// editar_fichaje
// ---------------------------------------------------------------------------------------------

#[test]
fn editar_conserva_los_campos_no_enviados() {
    let b = con_fichaje_editable();
    let r = editar(&b, 1, 1, json!({"fin_en": "2026-06-01T10:00:00Z"}));
    assert_eq!(r.estado, 200, "{}", r.json);
    let f = fila(&b, 1);
    assert_eq!(f["inicio_en"], "2026-06-01T08:00:00+00:00");
    assert_eq!(f["fin_en"], "2026-06-01T10:00:00+00:00");
    assert_eq!(f["version"], 2);
    // Ahora solo se envía el inicio: el fin se conserva.
    let r2 = editar(&b, 1, 2, json!({"inicio_en": "2026-06-01T07:30:00Z"}));
    assert_eq!(r2.estado, 200, "{}", r2.json);
    let f = fila(&b, 1);
    assert_eq!(f["inicio_en"], "2026-06-01T07:30:00+00:00");
    assert_eq!(f["fin_en"], "2026-06-01T10:00:00+00:00");
    assert_eq!(f["version"], 3);
}

#[test]
fn editar_con_fin_null_lo_borra() {
    // `p_datos ? 'fin_en'` es verdadero con null: el fichaje queda abierto.
    let b = con_fichaje_editable();
    let r = editar(&b, 1, 1, json!({"fin_en": null}));
    assert_eq!(r.estado, 200, "{}", r.json);
    let f = fila(&b, 1);
    assert!(f["fin_en"].is_null());
    assert_eq!(f["version"], 2);
}

#[test]
fn editar_con_inicio_null_es_entrada_requerida() {
    let b = con_fichaje_editable();
    assert_excepcion(
        &editar(&b, 1, 1, json!({"inicio_en": null})),
        "ENTRADA_REQUERIDA",
    );
    assert_eq!(fila(&b, 1)["version"], 1);
}

#[test]
fn editar_mover_a_otro_dia_crea_o_reutiliza_la_jornada() {
    let b = con_fichaje_editable();
    let r = editar(
        &b,
        1,
        1,
        json!({"inicio_en": "2026-06-03T08:00:00Z", "fin_en": "2026-06-03T09:00:00Z"}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    let nueva = filas(&b, "jornadas", "fecha=eq.2026-06-03");
    assert_eq!(nueva.len(), 1);
    assert_eq!(nueva[0]["zona_horaria"], "Europe/Madrid");
    assert_eq!(fila(&b, 1)["jornada_id"], nueva[0]["id"]);
    assert_eq!(n(&b, "jornadas"), 2);
    // Volver al 1 de junio reutiliza la jornada 20.
    let vuelta = editar(
        &b,
        1,
        2,
        json!({"inicio_en": "2026-06-01T08:00:00Z", "fin_en": "2026-06-01T09:00:00Z"}),
    );
    assert_eq!(vuelta.estado, 200, "{}", vuelta.json);
    assert_eq!(fila(&b, 1)["jornada_id"], uuid(20));
    assert_eq!(n(&b, "jornadas"), 2);
}

#[test]
fn editar_a_jornada_de_otra_zona_pide_confirmacion() {
    let mut j2 = jornada(21, "2026-06-02", 480);
    j2["zona_horaria"] = json!("America/New_York");
    let b = banco();
    con(
        &b,
        json!({
            "jornadas": [jornada(20, "2026-06-01", 480), j2],
            "fichajes": [fichaje(1, 20, "2026-06-01T08:00:00Z", Some("2026-06-01T09:00:00Z"), json!({}))],
        }),
    );
    let mover = json!({"inicio_en": "2026-06-02T08:00:00Z", "fin_en": "2026-06-02T09:00:00Z"});
    assert_excepcion(
        &editar(&b, 1, 1, mover.clone()),
        "CONFIRMAR_CAMBIO_ZONA:America/New_York",
    );
    // Confirmar con otra zona no basta.
    assert_excepcion(
        &editar(
            &b,
            1,
            1,
            json!({"inicio_en": "2026-06-02T08:00:00Z", "fin_en": "2026-06-02T09:00:00Z", "confirmar_zona": "Europe/Madrid"}),
        ),
        "CONFIRMAR_CAMBIO_ZONA:America/New_York",
    );
    assert_eq!(fila(&b, 1)["jornada_id"], uuid(20));
    let ok = editar(
        &b,
        1,
        1,
        json!({"inicio_en": "2026-06-02T08:00:00Z", "fin_en": "2026-06-02T09:00:00Z", "confirmar_zona": "America/New_York"}),
    );
    assert_eq!(ok.estado, 200, "{}", ok.json);
    assert_eq!(ok.json["jornada_id"], uuid(21));
}

#[test]
fn editar_con_version_incorrecta_es_conflicto() {
    let b = con_fichaje_editable();
    assert_excepcion(
        &editar(&b, 1, 2, json!({"fin_en": "2026-06-01T10:00:00Z"})),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &editar(&b, 1, 0, json!({"fin_en": "2026-06-01T10:00:00Z"})),
        "CONFLICTO_VERSION",
    );
    let sin = operar(
        &b,
        "editar_fichaje",
        json!({"id": uuid(1), "fin_en": "2026-06-01T10:00:00Z"}),
    );
    assert_excepcion(&sin, "CONFLICTO_VERSION");
    assert_eq!(fila(&b, 1)["version"], 1);
}

#[test]
fn editar_sobre_eliminado_no_disponible() {
    let b = con_fichaje_editable();
    assert_eq!(eliminar(&b, 1, 1).estado, 200);
    assert_excepcion(
        &editar(&b, 1, 2, json!({"fin_en": "2026-06-01T10:00:00Z"})),
        "FICHAJE_NO_DISPONIBLE",
    );
}

#[test]
fn editar_solapado_viola_la_exclusion() {
    let b = con_fichaje_editable();
    assert_eq!(
        crear(&b, 2, "2026-06-01T09:00:00Z", "2026-06-01T10:00:00Z").estado,
        200
    );
    let r = editar(&b, 1, 1, json!({"fin_en": "2026-06-01T10:30:00Z"}));
    assert_restriccion(&r, 400, "23P01", "fichajes_usuario_id_tstzrange_excl");
    assert_eq!(fila(&b, 1)["version"], 1);
}

#[test]
fn editar_al_futuro_es_intervalo_real_futuro() {
    let b = con_fichaje_editable();
    assert_excepcion(
        &editar(&b, 1, 1, json!({"fin_en": "2027-01-15T09:00:00Z"})),
        "INTERVALO_REAL_FUTURO",
    );
    assert_eq!(fila(&b, 1)["version"], 1);
}

#[test]
fn editar_reintento_identico_devuelve_la_misma_respuesta() {
    let b = con_fichaje_editable();
    let datos = json!({"fin_en": "2026-06-01T10:00:00Z"});
    let primera = editar(&b, 1, 1, datos.clone());
    assert_eq!(primera.estado, 200, "{}", primera.json);
    b.reloj.avanzar(HORA);
    let segunda = editar(&b, 1, 1, datos);
    assert_eq!(segunda.estado, 200, "{}", segunda.json);
    assert_eq!(segunda.json, primera.json);
    assert_eq!(fila(&b, 1)["version"], 2, "no se aplica dos veces");
}

#[test]
fn editar_misma_version_con_otros_datos_es_conflicto() {
    let b = con_fichaje_editable();
    assert_eq!(
        editar(&b, 1, 1, json!({"fin_en": "2026-06-01T10:00:00Z"})).estado,
        200
    );
    let otro = editar(&b, 1, 1, json!({"fin_en": "2026-06-01T11:00:00Z"}));
    assert_excepcion(&otro, "CONFLICTO_VERSION");
    assert_eq!(fila(&b, 1)["fin_en"], "2026-06-01T10:00:00+00:00");
}

// ---------------------------------------------------------------------------------------------
// eliminar_fichaje
// ---------------------------------------------------------------------------------------------

#[test]
fn eliminar_marca_el_borrado_y_sube_la_version() {
    let b = con_fichaje_editable();
    b.reloj.avanzar(HORA);
    let r = eliminar(&b, 1, 1);
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["eliminado_en"], UNA_HORA_DESPUES_ISO);
    assert_eq!(r.json["version"], 2);
    let f = fila(&b, 1);
    assert_eq!(f["eliminado_en"], UNA_HORA_DESPUES_ISO);
    assert_eq!(f["version"], 2);
    assert_eq!(filas(&b, "fichajes_detalle", "select=id").len(), 0);
}

#[test]
fn eliminar_sobre_borrado_devuelve_la_fila_sin_comprobar_version() {
    let b = con_fichaje_editable();
    let primera = eliminar(&b, 1, 1);
    assert_eq!(primera.estado, 200, "{}", primera.json);
    b.reloj.avanzar(HORA);
    // Versión que no coincide: no importa, la fila borrada se devuelve tal cual.
    let segunda = eliminar(&b, 1, 99);
    assert_eq!(segunda.estado, 200, "{}", segunda.json);
    assert_eq!(segunda.json, primera.json);
    let f = fila(&b, 1);
    assert_eq!(f["eliminado_en"], primera.json["eliminado_en"]);
    assert_eq!(f["version"], 2);
}

#[test]
fn eliminar_con_version_incorrecta_es_conflicto() {
    let b = con_fichaje_editable();
    assert_excepcion(&eliminar(&b, 1, 2), "CONFLICTO_VERSION");
    assert_excepcion(
        &operar(&b, "eliminar_fichaje", json!({"id": uuid(1)})),
        "CONFLICTO_VERSION",
    );
    assert!(fila(&b, 1)["eliminado_en"].is_null());
}

#[test]
fn eliminado_deja_de_contar_para_un_fichaje_abierto_nuevo() {
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    assert_eq!(eliminar(&b, 1, 1).estado, 200);
    let r = entrada(&b, 2);
    assert_eq!(r.estado, 200, "{}", r.json);
    assert!(fila(&b, 2)["fin_en"].is_null());
}

// ---------------------------------------------------------------------------------------------
// Comunes
// ---------------------------------------------------------------------------------------------

#[test]
fn datos_invalidos_si_p_datos_no_es_objeto() {
    let b = base();
    for accion in [
        "fichar_entrada",
        "fichar_salida",
        "crear_fichaje",
        "editar_fichaje",
        "eliminar_fichaje",
    ] {
        for datos in [json!(null), json!([]), json!("x"), json!(5), json!(true)] {
            assert_excepcion(&operar(&b, accion, datos), "DATOS_INVALIDOS");
        }
    }
    assert_eq!(n(&b, "fichajes"), 0);
}

#[test]
fn tablas_y_detalle_reflejan_el_ciclo_completo() {
    let b = base();
    assert_eq!(entrada(&b, 1).estado, 200);
    b.reloj.avanzar(HORA);
    assert_eq!(salida(&b, 1, 1).estado, 200);
    let f = filas(&b, "fichajes", "");
    assert_eq!(f.len(), 1);
    assert_eq!(f[0]["fin_en"], UNA_HORA_DESPUES_ISO);
    assert_eq!(f[0]["version"], 2);
    let d = filas(&b, "fichajes_detalle", "select=id,duracion_segundos");
    assert_eq!(d.len(), 1);
    assert_eq!(d[0]["duracion_segundos"].as_f64(), Some(3600.0));
    assert_eq!(eliminar(&b, 1, 2).estado, 200);
    assert_eq!(
        filas(&b, "fichajes", "").len(),
        1,
        "la tabla conserva el borrado"
    );
    assert_eq!(filas(&b, "fichajes_detalle", "select=id").len(), 0);
}

#[test]
fn error_no_deja_filas_ni_jornadas_nuevas() {
    let b = base();
    let jornadas = n(&b, "jornadas");
    // El día 5 no tiene jornada: se crearía antes de fallar el CHECK, y el error la deshace.
    let r = crear(&b, 1, "2026-06-05T08:00:00Z", "2026-06-05T07:00:00Z");
    assert_restriccion(&r, 400, "23514", "fichajes_intervalo_valido");
    assert_eq!(n(&b, "jornadas"), jornadas, "la jornada creada se deshace");
    assert_eq!(n(&b, "fichajes"), 0);
    // Un solape en un día sin jornada: la editación crea la jornada del 9 y el EXCLUDE la deshace.
    let b = sembrar(vec![
        fichaje(
            1,
            20,
            "2026-06-01T08:00:00Z",
            Some("2026-06-01T09:00:00Z"),
            json!({}),
        ),
        fichaje(
            2,
            20,
            "2026-06-09T10:00:00Z",
            Some("2026-06-09T11:00:00Z"),
            json!({}),
        ),
    ]);
    let jornadas = n(&b, "jornadas");
    let r = editar(
        &b,
        1,
        1,
        json!({"inicio_en": "2026-06-09T10:30:00Z", "fin_en": "2026-06-09T10:45:00Z"}),
    );
    assert_restriccion(&r, 400, "23P01", "fichajes_usuario_id_tstzrange_excl");
    assert_eq!(
        n(&b, "jornadas"),
        jornadas,
        "la jornada del 9 creada se deshace"
    );
    assert_eq!(fila(&b, 1)["jornada_id"], uuid(20));
    assert_eq!(fila(&b, 1)["version"], 1);
}
