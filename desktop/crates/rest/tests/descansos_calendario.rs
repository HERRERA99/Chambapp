//! `chambapp_descansos` (`guardar_descanso`, `eliminar_descanso`) y `chambapp_calendario`
//! (`guardar_ausencia`, `eliminar_ausencia`, `sincronizar_festivos`): errores, restricciones y casos
//! límite, con el SQL de referencia como verdad.
#![allow(
    missing_docs,
    clippy::many_single_char_names,
    clippy::unreadable_literal,
    clippy::needless_pass_by_value
)]

mod comun;

use comun::*;
use serde_json::{Value, json};

/// Segundo usuario (dueño de datos ajenos).
const OTRO: &str = "00000000-0000-4000-8000-000000000002";

/// `b.reloj` arranca en `AHORA_MICROS`; así se ve en las respuestas.
const AHORA_TS: &str = "2027-01-15T08:00:00+00:00";
const UN_MINUTO: i64 = 60_000_000;

const H12: &str = "2027-01-15T12:00:00Z";
const H13: &str = "2027-01-15T13:00:00Z";
const H14: &str = "2027-01-15T14:00:00Z";

/// Una hora en µs y las 12:00 y 13:00 del día de las pruebas (`AHORA_MICROS` son las 08:00).
const HORA: i64 = 3_600_000_000;
const HORA_12: i64 = AHORA_MICROS + 4 * HORA;
const HORA_13: i64 = AHORA_MICROS + 5 * HORA;

/// Fila `(inicio, fin, titulo, fuente, ambito, version)` de `ausencias` con `tipo = 'festivo'`.
type FilaFestivo = (String, String, String, String, String, i64);

// ---------------------------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------------------------

/// Descanso sembrado del usuario `U` (creado y actualizado en `SELLO`).
fn descanso(n: u64, inicio: &str, fin: &str, version: i64) -> Value {
    json!({"id": uuid(n), "usuario_id": U, "inicio_en": inicio, "fin_en": fin, "nota": null,
        "creado_en": SELLO, "actualizado_en": SELLO, "version": version})
}

/// Banco con el perfil por defecto y un descanso sembrado 12:00-13:00 (id 1, versión 1).
fn base() -> Banco {
    let b = banco();
    con(&b, json!({"descansos": [descanso(1, H12, H13, 1)]}));
    b
}

fn guardar(b: &Banco, datos: Value) -> Resp {
    descansos(b, "guardar_descanso", datos)
}

fn borrar(b: &Banco, datos: Value) -> Resp {
    descansos(b, "eliminar_descanso", datos)
}

/// Petición de creación de descanso con id.
fn nuevo(n: u64, inicio: &str, fin: &str) -> Value {
    json!({"id": uuid(n), "inicio_en": inicio, "fin_en": fin})
}

fn guardar_ausencia(b: &Banco, datos: Value) -> Resp {
    calendario(b, "guardar_ausencia", datos)
}

/// Petición de ausencia con id, título "Viaje" y fechas dadas.
fn ausencia_nueva(n: u64, tipo: &str, inicio: &str, fin: &str) -> Value {
    json!({"id": uuid(n), "tipo": tipo, "titulo": "Viaje", "inicio": inicio, "fin": fin})
}

fn festivo(fecha: &str, titulo: &str) -> Value {
    json!({"fecha": fecha, "titulo": titulo})
}

fn sincronizar(b: &Banco, ambito: &str, anio: Value, festivos: Value) -> Resp {
    calendario(
        b,
        "sincronizar_festivos",
        json!({"ambito": ambito, "anio": anio, "festivos": festivos}),
    )
}

/// Siembra un perfil y un descanso de otro usuario (`OTRO`) directamente en la base: el cargador
/// de copias solo admite datos del usuario `U`. Horas en µs desde `AHORA_MICROS`.
fn sembrar_ajeno(b: &Banco, n: u64, inicio: i64, fin: i64) {
    b.bd.escribir::<_, rusqlite::Error>(|tx| {
        tx.execute(
            "INSERT INTO perfiles (id, creado_en, actualizado_en) VALUES (?1, 0, 0)",
            [OTRO],
        )?;
        tx.execute(
            "INSERT INTO descansos (id, usuario_id, inicio_en, fin_en, nota, creado_en, actualizado_en, version)
             VALUES (?1, ?2, ?3, ?4, NULL, 0, 0, 1)",
            (uuid(n), OTRO, inicio, fin),
        )?;
        Ok(())
    })
    .unwrap();
}

/// Quita el perfil del usuario local: sin él, `chambapp_descansos` responde `PERFIL_NO_DISPONIBLE`.
fn sin_perfil(b: &Banco) {
    b.bd.escribir::<_, rusqlite::Error>(|tx| {
        tx.execute("DELETE FROM perfiles", [])?;
        Ok(())
    })
    .unwrap();
}

/// Número de filas de una tabla, leído directamente de la base (no se puede por REST).
fn contar(b: &Banco, tabla: &str) -> i64 {
    b.bd.leer::<_, rusqlite::Error>(|tx| {
        tx.query_row(&format!("SELECT count(*) FROM {tabla}"), [], |f| {
            f.get::<_, i64>(0)
        })
    })
    .unwrap()
}

/// Festivos (`tipo = 'festivo'`) de `ausencias`, leídos directamente de la base.
fn festivos(b: &Banco) -> Vec<FilaFestivo> {
    b.bd.leer::<_, rusqlite::Error>(|tx| {
        let mut st = tx.prepare(
            "SELECT inicio, fin, titulo, fuente, ambito, version FROM ausencias
                 WHERE tipo = 'festivo' ORDER BY inicio",
        )?;
        let filas = st
            .query_map([], |f| {
                Ok((
                    f.get(0)?,
                    f.get(1)?,
                    f.get(2)?,
                    f.get(3)?,
                    f.get(4)?,
                    f.get(5)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<FilaFestivo>>>()?;
        Ok(filas)
    })
    .unwrap()
}

/// Error de restricción de `ausencias`: sin `details` (la tabla tiene seguridad por filas).
fn assert_sin_detalle(r: &Resp) {
    assert!(r.json["details"].is_null(), "{}", r.json);
}

/// Error de tipo de Postgres (400) con su SQLSTATE en `code`.
fn assert_tipo_pg(r: &Resp, codigo: &str) {
    assert_eq!(r.estado, 400, "{codigo}: {}", r.json);
    assert_eq!(r.json["code"], codigo, "{}", r.json);
}

/// Respuesta de error de `descansos` / `calendario` cuando no hay perfil (42501, 401).
fn assert_perfil_no_disponible(r: &Resp) {
    assert_eq!(r.estado, 401, "{}", r.json);
    assert_eq!(r.json["code"], "42501", "{}", r.json);
    assert_eq!(r.json["message"], "PERFIL_NO_DISPONIBLE", "{}", r.json);
}

// ---------------------------------------------------------------------------------------------
// DESCANSOS: despacho y forma de la petición
// ---------------------------------------------------------------------------------------------

#[test]
fn datos_invalidos_si_p_datos_no_es_objeto() {
    let b = base();
    for datos in [json!(null), json!([]), json!("x"), json!(5), json!(true)] {
        assert_excepcion(
            &descansos(&b, "guardar_descanso", datos.clone()),
            "DATOS_INVALIDOS",
        );
        assert_excepcion(
            &descansos(&b, "eliminar_descanso", datos),
            "DATOS_INVALIDOS",
        );
    }
    assert_eq!(contar(&b, "descansos"), 1);
}

#[test]
fn perfil_se_comprueba_antes_que_los_datos() {
    // Sin perfil, incluso con `p_datos` nulo, el error es el del perfil (no `DATOS_INVALIDOS`).
    let b = banco();
    sin_perfil(&b);
    assert_perfil_no_disponible(&descansos(&b, "guardar_descanso", json!(null)));
    assert_perfil_no_disponible(&descansos(&b, "eliminar_descanso", json!({"id": uuid(1)})));
}

#[test]
fn accion_no_admitida() {
    let b = base();
    for a in ["inventada", "", "GUARDAR_DESCANSO"] {
        assert_excepcion(&descansos(&b, a, json!({})), "ACCION_NO_ADMITIDA");
    }
    assert_excepcion(
        &rpc(&b, "chambapp_descansos", json!(null), json!({})),
        "ACCION_NO_ADMITIDA",
    );
}

#[test]
fn generacion_incorrecta_da_pt409() {
    let b = base();
    let cuerpo = json!({"p_accion": "guardar_descanso", "p_datos": nuevo(5, H13, H14)}).to_string();
    for generacion in [None, Some("otra-generacion")] {
        let r = pedir_con_generacion(
            &b,
            "POST",
            "rpc/chambapp_descansos",
            "",
            None,
            generacion,
            &cuerpo,
        );
        assert_eq!(r.estado, 409, "{}", r.json);
        assert_eq!(r.json["code"], "PT409", "{}", r.json);
        assert_eq!(r.json["message"], "GENERACION_CAMBIADA", "{}", r.json);
    }
    assert_eq!(contar(&b, "descansos"), 1);
}

// ---------------------------------------------------------------------------------------------
// DESCANSOS: crear
// ---------------------------------------------------------------------------------------------

#[test]
fn crear_con_id_dado_devuelve_fila_version_1() {
    let b = base();
    let r = guardar(&b, nuevo(5, H13, H14));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(5));
    assert_eq!(r.json["usuario_id"], U);
    assert_eq!(r.json["inicio_en"], "2027-01-15T13:00:00+00:00");
    assert_eq!(r.json["fin_en"], "2027-01-15T14:00:00+00:00");
    assert_eq!(r.json["version"], 1);
    assert!(r.json["nota"].is_null(), "{}", r.json);
    assert_eq!(r.json["creado_en"], AHORA_TS);
    assert_eq!(r.json["creado_en"], r.json["actualizado_en"]);
    assert_eq!(contar(&b, "descansos"), 2);
}

#[test]
fn crear_sin_id_genera_id() {
    let b = base();
    let a = guardar(&b, json!({"inicio_en": H13, "fin_en": H14}));
    assert_eq!(a.estado, 200, "{}", a.json);
    let id = a.json["id"].as_str().unwrap().to_owned();
    assert_eq!(id.len(), 36, "{id}");
    assert_ne!(id, uuid(1));
    let otro = guardar(
        &b,
        json!({"inicio_en": "2027-01-15T15:00:00Z", "fin_en": "2027-01-15T16:00:00Z"}),
    );
    assert_eq!(otro.estado, 200, "{}", otro.json);
    assert_ne!(otro.json["id"], a.json["id"]);
    assert_eq!(a.json["version"], 1);
}

#[test]
fn nota_se_recorta_con_btrim() {
    let b = base();
    let r = guardar(
        &b,
        json!({"id": uuid(5), "inicio_en": H13, "fin_en": H14, "nota": "  comida  "}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["nota"], "comida");
}

#[test]
fn nota_vacia_o_solo_espacios_es_null() {
    let b = base();
    for (n, nota) in [(5, ""), (6, "   "), (7, " ")] {
        // Un intervalo distinto por iteración para no solaparse entre sí.
        let ini = format!("2027-01-15T{:02}:00:00Z", 14 + n);
        let fin = format!("2027-01-15T{:02}:00:00Z", 15 + n);
        let datos = json!({"id": uuid(n), "inicio_en": ini, "fin_en": fin, "nota": nota});
        let r = guardar(&b, datos);
        assert_eq!(r.estado, 200, "{nota:?}: {}", r.json);
        assert!(r.json["nota"].is_null(), "{nota:?}: {}", r.json);
    }
}

#[test]
fn nota_de_201_caracteres_es_restriccion() {
    let b = base();
    let nota = "x".repeat(201);
    let r = guardar(
        &b,
        json!({"id": uuid(5), "inicio_en": H13, "fin_en": H14, "nota": nota}),
    );
    assert_restriccion(&r, 400, "23514", "descansos_nota_check");
    assert_eq!(contar(&b, "descansos"), 1);
}

#[test]
fn nota_de_200_caracteres_pasa() {
    let b = base();
    let nota = "x".repeat(200);
    let r = guardar(
        &b,
        json!({"id": uuid(5), "inicio_en": H13, "fin_en": H14, "nota": nota}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["nota"].as_str().unwrap().chars().count(), 200);
}

#[test]
fn reintento_identico_devuelve_fila_existente_aunque_cambie_la_nota() {
    let b = base();
    let primera = guardar(
        &b,
        json!({"id": uuid(5), "inicio_en": H13, "fin_en": H14, "nota": "a"}),
    );
    assert_eq!(primera.estado, 200, "{}", primera.json);
    b.reloj.avanzar(UN_MINUTO);
    let repetida = guardar(
        &b,
        json!({"id": uuid(5), "inicio_en": H13, "fin_en": H14, "nota": "b"}),
    );
    assert_eq!(repetida.estado, 200, "{}", repetida.json);
    assert_eq!(repetida.json, primera.json);
    assert_eq!(repetida.json["nota"], "a");
    assert_eq!(contar(&b, "descansos"), 2);
}

#[test]
fn mismo_id_con_otro_intervalo_es_id_reutilizado() {
    let b = base();
    assert_eq!(guardar(&b, nuevo(5, H13, H14)).estado, 200);
    let r = guardar(&b, nuevo(5, "2027-01-15T15:00:00Z", "2027-01-15T16:00:00Z"));
    assert_excepcion(&r, "OPERACION_ID_REUTILIZADO");
    assert_eq!(contar(&b, "descansos"), 2);
}

#[test]
fn id_de_otro_usuario_o_inexistente_en_rama_update_no_disponible() {
    let b = base();
    sembrar_ajeno(&b, 9, HORA_12, HORA_13);
    let ajeno = json!({"id": uuid(9), "version": 1, "inicio_en": H13, "fin_en": H14});
    assert_excepcion(&guardar(&b, ajeno), "DESCANSO_NO_DISPONIBLE");
    let inexistente = json!({"id": uuid(10), "version": 1, "inicio_en": H13, "fin_en": H14});
    assert_excepcion(&guardar(&b, inexistente), "DESCANSO_NO_DISPONIBLE");
    // El descanso ajeno sigue intacto: 1 propio (seed) + 1 ajeno.
    assert_eq!(contar(&b, "descansos"), 2);
}

// ---------------------------------------------------------------------------------------------
// DESCANSOS: editar
// ---------------------------------------------------------------------------------------------

#[test]
fn editar_con_version_sube_version_y_actualizado_en_creado_en_intacto() {
    let b = base();
    b.reloj.avanzar(UN_MINUTO);
    let r = guardar(
        &b,
        json!({"id": uuid(1), "version": 1, "inicio_en": H12, "fin_en": "2027-01-15T13:30:00Z", "nota": " ajustado "}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(1));
    assert_eq!(r.json["version"], 2);
    assert_eq!(r.json["fin_en"], "2027-01-15T13:30:00+00:00");
    assert_eq!(r.json["nota"], "ajustado");
    assert_eq!(r.json["creado_en"], SELLO);
    assert_eq!(r.json["actualizado_en"], "2027-01-15T08:01:00+00:00");
}

#[test]
fn version_incorrecta_o_nula_es_conflicto() {
    let b = base();
    for version in [json!(2), json!(0), json!(null)] {
        let r = guardar(
            &b,
            json!({"id": uuid(1), "version": version, "inicio_en": H12, "fin_en": H13}),
        );
        assert_excepcion(&r, "CONFLICTO_VERSION");
    }
    let r = guardar(
        &b,
        json!({"id": uuid(1), "version": "abc", "inicio_en": H12, "fin_en": H13}),
    );
    assert_tipo_pg(&r, "22P02");
    assert_eq!(filas(&b, "descansos", "")[0]["version"], 1);
}

#[test]
fn id_inexistente_con_version_es_descanso_no_disponible() {
    let b = base();
    let r = guardar(
        &b,
        json!({"id": uuid(77), "version": 1, "inicio_en": H14, "fin_en": "2027-01-15T15:00:00Z"}),
    );
    assert_excepcion(&r, "DESCANSO_NO_DISPONIBLE");
    let sin_id = guardar(
        &b,
        json!({"version": 1, "inicio_en": H14, "fin_en": "2027-01-15T15:00:00Z"}),
    );
    assert_excepcion(&sin_id, "DESCANSO_NO_DISPONIBLE");
}

#[test]
fn editar_sobre_si_mismo_no_solapa() {
    let b = base();
    let r = guardar(
        &b,
        json!({"id": uuid(1), "version": 1, "inicio_en": H12, "fin_en": "2027-01-15T13:30:00Z"}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["version"], 2);
}

#[test]
fn editar_que_solapa_con_otro_descanso_es_solapado() {
    let b = banco();
    con(
        &b,
        json!({"descansos": [descanso(1, H12, H13, 1), descanso(2, "2027-01-15T15:00:00Z", "2027-01-15T16:00:00Z", 1)]}),
    );
    let r = guardar(
        &b,
        json!({"id": uuid(1), "version": 1, "inicio_en": H12, "fin_en": "2027-01-15T15:30:00Z"}),
    );
    assert_excepcion(&r, "DESCANSOS_SOLAPADOS");
    assert_eq!(filas(&b, "descansos", "order=id")[0]["version"], 1);
}

// ---------------------------------------------------------------------------------------------
// DESCANSOS: fechas, solapes y tipos
// ---------------------------------------------------------------------------------------------

#[test]
fn fecha_inicio_invalida_si_falta_o_fin_no_es_posterior() {
    let b = base();
    let casos = [
        json!({"id": uuid(5)}),
        json!({"id": uuid(5), "inicio_en": H13}),
        json!({"id": uuid(5), "fin_en": H13}),
        json!({"id": uuid(5), "inicio_en": H13, "fin_en": H13}),
        json!({"id": uuid(5), "inicio_en": H14, "fin_en": H13}),
    ];
    for datos in casos {
        assert_excepcion(&guardar(&b, datos.clone()), "FECHA_INICIO_INVALIDA");
    }
    assert_eq!(contar(&b, "descansos"), 1);
}

#[test]
fn inicio_o_fin_mal_formados_son_22007() {
    let b = base();
    let r = guardar(
        &b,
        json!({"id": uuid(5), "inicio_en": "ayer", "fin_en": H14}),
    );
    assert_tipo_pg(&r, "22007");
    let r = guardar(
        &b,
        json!({"id": uuid(5), "inicio_en": H13, "fin_en": "mañana"}),
    );
    assert_tipo_pg(&r, "22007");
}

#[test]
fn descanso_de_24_horas_pasa_y_mas_de_24_no() {
    let b = banco();
    con(&b, json!({}));
    let exacto = guardar(
        &b,
        json!({"id": uuid(5), "inicio_en": "2027-01-15T00:00:00Z", "fin_en": "2027-01-16T00:00:00Z"}),
    );
    assert_eq!(exacto.estado, 200, "{}", exacto.json);
    let largo = guardar(
        &b,
        json!({"id": uuid(6), "inicio_en": "2027-01-20T00:00:00Z", "fin_en": "2027-01-21T00:00:01Z"}),
    );
    assert_excepcion(&largo, "DESCANSO_DEMASIADO_LARGO");
    assert_eq!(contar(&b, "descansos"), 1);
}

#[test]
fn solape_con_otro_descanso_es_descansos_solapados() {
    let b = base();
    let r = guardar(&b, nuevo(5, "2027-01-15T12:30:00Z", "2027-01-15T13:30:00Z"));
    assert_excepcion(&r, "DESCANSOS_SOLAPADOS");
    let envuelve = guardar(&b, nuevo(6, "2027-01-15T11:00:00Z", "2027-01-15T14:00:00Z"));
    assert_excepcion(&envuelve, "DESCANSOS_SOLAPADOS");
    assert_eq!(contar(&b, "descansos"), 1);
}

#[test]
fn descansos_contiguos_no_solapan() {
    let b = base();
    let despues = guardar(&b, nuevo(5, H13, H14));
    assert_eq!(despues.estado, 200, "{}", despues.json);
    let antes = guardar(&b, nuevo(6, "2027-01-15T11:00:00Z", H12));
    assert_eq!(antes.estado, 200, "{}", antes.json);
    assert_eq!(contar(&b, "descansos"), 3);
}

#[test]
fn id_no_uuid_es_22p02() {
    let b = base();
    let r = guardar(
        &b,
        json!({"id": "no-es-un-uuid", "inicio_en": H13, "fin_en": H14}),
    );
    assert_tipo_pg(&r, "22P02");
    let r = borrar(&b, json!({"id": "no-es-un-uuid", "version": 1}));
    assert_tipo_pg(&r, "22P02");
}

#[test]
fn version_no_numerica_es_22p02() {
    let b = base();
    let r = guardar(
        &b,
        json!({"id": uuid(1), "version": "uno", "inicio_en": H12, "fin_en": H13}),
    );
    assert_tipo_pg(&r, "22P02");
    let r = borrar(&b, json!({"id": uuid(1), "version": "uno"}));
    assert_tipo_pg(&r, "22P02");
    assert_eq!(contar(&b, "descansos"), 1);
}

// ---------------------------------------------------------------------------------------------
// DESCANSOS: eliminar
// ---------------------------------------------------------------------------------------------

#[test]
fn eliminar_con_version_correcta_devuelve_la_fila_y_la_quita() {
    let b = base();
    let r = borrar(&b, json!({"id": uuid(1), "version": 1}));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(1));
    assert_eq!(r.json["version"], 1);
    assert_eq!(r.json["inicio_en"], "2027-01-15T12:00:00+00:00");
    assert_eq!(contar(&b, "descansos"), 0);
}

#[test]
fn eliminar_con_version_incorrecta_es_conflicto() {
    let b = base();
    assert_excepcion(
        &borrar(&b, json!({"id": uuid(1), "version": 2})),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(&borrar(&b, json!({"id": uuid(1)})), "CONFLICTO_VERSION");
    assert_eq!(contar(&b, "descansos"), 1);
}

#[test]
fn eliminar_inexistente_o_ajeno_es_conflicto() {
    let b = base();
    sembrar_ajeno(&b, 9, HORA_12, HORA_13);
    assert_excepcion(
        &borrar(&b, json!({"id": uuid(77), "version": 1})),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &borrar(&b, json!({"id": uuid(9), "version": 1})),
        "CONFLICTO_VERSION",
    );
    // Ni el propio ni el ajeno se han borrado.
    assert_eq!(contar(&b, "descansos"), 2);
}

// ---------------------------------------------------------------------------------------------
// CALENDARIO: despacho
// ---------------------------------------------------------------------------------------------

#[test]
fn calendario_datos_invalidos_si_p_datos_no_es_objeto() {
    let b = banco();
    for datos in [json!(null), json!([]), json!("x"), json!(5)] {
        for accion in [
            "guardar_ausencia",
            "eliminar_ausencia",
            "sincronizar_festivos",
        ] {
            assert_excepcion(&calendario(&b, accion, datos.clone()), "DATOS_INVALIDOS");
        }
    }
}

#[test]
fn calendario_no_comprueba_el_perfil() {
    // Sin perfil, `calendario` sigue validando datos: la comprobación del perfil no existe aquí.
    let b = banco();
    sin_perfil(&b);
    assert_excepcion(
        &calendario(&b, "guardar_ausencia", json!(null)),
        "DATOS_INVALIDOS",
    );
    assert_eq!(contar(&b, "ausencias"), 0);
}

#[test]
fn calendario_accion_no_admitida() {
    let b = banco();
    con(&b, json!({}));
    for a in ["inventada", "", "GUARDAR_AUSENCIA"] {
        assert_excepcion(&calendario(&b, a, json!({})), "ACCION_NO_ADMITIDA");
    }
    assert_excepcion(
        &rpc(&b, "chambapp_calendario", json!(null), json!({})),
        "ACCION_NO_ADMITIDA",
    );
}

#[test]
fn calendario_generacion_incorrecta_da_pt409() {
    let b = banco();
    con(&b, json!({}));
    let cuerpo = json!({"p_accion": "guardar_ausencia", "p_datos": ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02")}).to_string();
    let r = pedir_con_generacion(
        &b,
        "POST",
        "rpc/chambapp_calendario",
        "",
        None,
        Some("otra"),
        &cuerpo,
    );
    assert_eq!(r.estado, 409, "{}", r.json);
    assert_eq!(r.json["code"], "PT409", "{}", r.json);
    assert_eq!(r.json["message"], "GENERACION_CAMBIADA", "{}", r.json);
}

// ---------------------------------------------------------------------------------------------
// CALENDARIO: crear ausencias
// ---------------------------------------------------------------------------------------------

#[test]
fn crear_vacaciones_recorta_titulo_y_minutos_son_null() {
    let b = banco();
    con(&b, json!({}));
    let r = guardar_ausencia(
        &b,
        json!({"id": uuid(7), "tipo": "vacaciones", "titulo": "  Verano  ", "inicio": "2027-07-01", "fin": "2027-07-10"}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(7));
    assert_eq!(r.json["usuario_id"], U);
    assert_eq!(r.json["titulo"], "Verano");
    assert_eq!(r.json["tipo"], "vacaciones");
    assert_eq!(r.json["inicio"], "2027-07-01");
    assert_eq!(r.json["fin"], "2027-07-10");
    assert!(r.json["minutos"].is_null(), "{}", r.json);
    assert_eq!(r.json["fuente"], "manual");
    assert!(r.json["ambito"].is_null(), "{}", r.json);
    assert_eq!(r.json["version"], 1);
    assert_eq!(r.json["creado_en"], AHORA_TS);
    assert_eq!(r.json["creado_en"], r.json["actualizado_en"]);
    assert_eq!(contar(&b, "ausencias"), 1);
}

#[test]
fn crear_asuntos_propios_con_minutos_en_los_limites() {
    let b = banco();
    con(&b, json!({}));
    for (n, minutos) in [(5, 1), (6, 1440), (7, 120)] {
        let mut datos = ausencia_nueva(n, "asuntos_propios", "2027-02-10", "2027-02-10");
        datos["minutos"] = json!(minutos);
        let r = guardar_ausencia(&b, datos);
        assert_eq!(r.estado, 200, "{minutos}: {}", r.json);
        assert_eq!(r.json["minutos"], minutos);
        assert_eq!(r.json["tipo"], "asuntos_propios");
    }
    assert_eq!(contar(&b, "ausencias"), 3);
}

#[test]
fn asuntos_propios_sin_minutos_es_minutos_requeridos() {
    let b = banco();
    con(&b, json!({}));
    let sin_clave = ausencia_nueva(5, "asuntos_propios", "2027-02-10", "2027-02-10");
    assert_excepcion(&guardar_ausencia(&b, sin_clave), "MINUTOS_REQUERIDOS");
    let con_null = {
        let mut d = ausencia_nueva(6, "asuntos_propios", "2027-02-10", "2027-02-10");
        d["minutos"] = json!(null);
        d
    };
    assert_excepcion(&guardar_ausencia(&b, con_null), "MINUTOS_REQUERIDOS");
    assert_eq!(contar(&b, "ausencias"), 0);
}

#[test]
fn minutos_con_vacaciones_se_ignoran() {
    let b = banco();
    con(&b, json!({}));
    let mut datos = ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02");
    datos["minutos"] = json!(300);
    let r = guardar_ausencia(&b, datos);
    assert_eq!(r.estado, 200, "{}", r.json);
    assert!(r.json["minutos"].is_null(), "{}", r.json);
}

#[test]
fn minutos_no_entero_es_22p02() {
    let b = banco();
    con(&b, json!({}));
    let mut datos = ausencia_nueva(5, "asuntos_propios", "2027-02-10", "2027-02-10");
    datos["minutos"] = json!("1.5");
    assert_tipo_pg(&guardar_ausencia(&b, datos), "22P02");
    assert_eq!(contar(&b, "ausencias"), 0);
}

#[test]
fn minutos_fuera_de_rango_es_coherencia() {
    let b = banco();
    con(&b, json!({}));
    for minutos in [0, 1441] {
        let mut datos = ausencia_nueva(5, "asuntos_propios", "2027-02-10", "2027-02-10");
        datos["minutos"] = json!(minutos);
        let r = guardar_ausencia(&b, datos);
        assert_restriccion(&r, 400, "23514", "ausencias_minutos_coherentes");
        assert_sin_detalle(&r);
    }
    assert_eq!(contar(&b, "ausencias"), 0);
}

#[test]
fn asuntos_propios_varios_dias_es_coherencia() {
    let b = banco();
    con(&b, json!({}));
    let mut datos = ausencia_nueva(5, "asuntos_propios", "2027-02-10", "2027-02-11");
    datos["minutos"] = json!(60);
    let r = guardar_ausencia(&b, datos);
    assert_restriccion(&r, 400, "23514", "ausencias_minutos_coherentes");
    assert_sin_detalle(&r);
}

#[test]
fn tipo_invalido_es_ausencias_tipo_check() {
    let b = banco();
    con(&b, json!({}));
    let r = guardar_ausencia(&b, ausencia_nueva(5, "otro", "2027-07-01", "2027-07-02"));
    assert_restriccion(&r, 400, "23514", "ausencias_tipo_check");
    assert_sin_detalle(&r);
}

#[test]
fn titulo_vacio_o_de_201_caracteres_es_titulo_check() {
    let b = banco();
    con(&b, json!({}));
    for titulo in [String::new(), "   ".to_owned(), "x".repeat(201)] {
        let mut datos = ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02");
        datos["titulo"] = json!(titulo);
        let r = guardar_ausencia(&b, datos);
        assert_restriccion(&r, 400, "23514", "ausencias_titulo_check");
        assert_sin_detalle(&r);
    }
    let mut datos = ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02");
    datos["titulo"] = json!("x".repeat(200));
    assert_eq!(guardar_ausencia(&b, datos).estado, 200);
}

#[test]
fn titulo_ausente_es_not_null() {
    let b = banco();
    con(&b, json!({}));
    let mut datos = ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02");
    datos.as_object_mut().unwrap().remove("titulo");
    let r = guardar_ausencia(&b, datos);
    assert_restriccion(&r, 400, "23502", "titulo");
    assert_sin_detalle(&r);
}

#[test]
fn id_ausente_es_not_null_en_id() {
    let b = banco();
    con(&b, json!({}));
    let mut datos = ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02");
    datos.as_object_mut().unwrap().remove("id");
    let r = guardar_ausencia(&b, datos);
    assert_restriccion(&r, 400, "23502", "id");
    assert_sin_detalle(&r);
}

#[test]
fn fin_anterior_a_inicio_es_ausencias_check() {
    let b = banco();
    con(&b, json!({}));
    let r = guardar_ausencia(
        &b,
        ausencia_nueva(5, "vacaciones", "2027-07-05", "2027-07-01"),
    );
    assert_restriccion(&r, 400, "23514", "ausencias_check");
    assert_sin_detalle(&r);
}

#[test]
fn fecha_imposible_es_22008_sin_hint() {
    let b = banco();
    con(&b, json!({}));
    let r = guardar_ausencia(
        &b,
        ausencia_nueva(5, "vacaciones", "2026-02-30", "2026-03-01"),
    );
    assert_tipo_pg(&r, "22008");
    assert!(r.json["hint"].is_null(), "{}", r.json);
}

#[test]
fn mes_fuera_de_rango_es_22008_con_hint() {
    let b = banco();
    con(&b, json!({}));
    let r = guardar_ausencia(
        &b,
        ausencia_nueva(5, "vacaciones", "2026-13-45", "2026-13-46"),
    );
    assert_tipo_pg(&r, "22008");
    assert_eq!(
        r.json["hint"], "Perhaps you need a different \"datestyle\" setting.",
        "{}",
        r.json
    );
}

#[test]
fn fecha_no_valida_es_22007() {
    let b = banco();
    con(&b, json!({}));
    let r = guardar_ausencia(&b, ausencia_nueva(5, "vacaciones", "no", "2027-07-02"));
    assert_tipo_pg(&r, "22007");
}

#[test]
fn restricciones_de_ausencias_nunca_llevan_details() {
    let b = banco();
    con(&b, json!({}));
    let mut titulo_nulo = ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02");
    titulo_nulo.as_object_mut().unwrap().remove("titulo");
    let mut tipo_malo = ausencia_nueva(6, "otro", "2027-07-01", "2027-07-02");
    tipo_malo["minutos"] = json!(null);
    let mut minutos_cero = ausencia_nueva(7, "asuntos_propios", "2027-07-01", "2027-07-01");
    minutos_cero["minutos"] = json!(0);
    let casos = [
        titulo_nulo,
        tipo_malo,
        minutos_cero,
        ausencia_nueva(8, "vacaciones", "2027-07-05", "2027-07-01"),
    ];
    for datos in casos {
        let r = guardar_ausencia(&b, datos);
        assert!(
            r.estado == 400 && r.json["code"].as_str().unwrap().starts_with("23"),
            "{}",
            r.json
        );
        assert_sin_detalle(&r);
    }
    assert_eq!(contar(&b, "ausencias"), 0);
}

// ---------------------------------------------------------------------------------------------
// CALENDARIO: reintentos, edición y borrado
// ---------------------------------------------------------------------------------------------

#[test]
fn reintento_identico_devuelve_la_misma_fila() {
    let b = banco();
    con(&b, json!({}));
    let datos = ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02");
    let primera = guardar_ausencia(&b, datos.clone());
    assert_eq!(primera.estado, 200, "{}", primera.json);
    b.reloj.avanzar(UN_MINUTO);
    let repetida = guardar_ausencia(&b, datos);
    assert_eq!(repetida.estado, 200, "{}", repetida.json);
    assert_eq!(repetida.json, primera.json);
    assert_eq!(contar(&b, "ausencias"), 1);
}

#[test]
fn mismo_id_con_otros_datos_es_id_reutilizado() {
    let b = banco();
    con(&b, json!({}));
    assert_eq!(
        guardar_ausencia(
            &b,
            ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02")
        )
        .estado,
        200
    );
    let mut otro = ausencia_nueva(5, "vacaciones", "2027-07-01", "2027-07-02");
    otro["titulo"] = json!("Otro título");
    assert_excepcion(&guardar_ausencia(&b, otro), "OPERACION_ID_REUTILIZADO");
    let mut minutos = ausencia_nueva(5, "asuntos_propios", "2027-07-01", "2027-07-01");
    minutos["minutos"] = json!(30);
    assert_excepcion(&guardar_ausencia(&b, minutos), "OPERACION_ID_REUTILIZADO");
    assert_eq!(contar(&b, "ausencias"), 1);
}

#[test]
fn editar_ausencia_sube_version_y_fuerza_fuente_manual() {
    let b = banco();
    con(
        &b,
        json!({"ausencias": [ausencia(7, "vacaciones", "2027-07-01", "2027-07-10", None)]}),
    );
    b.reloj.avanzar(UN_MINUTO);
    let r = guardar_ausencia(
        &b,
        json!({"id": uuid(7), "version": 1, "titulo": " Trámite ", "tipo": "asuntos_propios",
            "inicio": "2027-07-02", "fin": "2027-07-02", "minutos": 90}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(7));
    assert_eq!(r.json["usuario_id"], U);
    assert_eq!(r.json["titulo"], "Trámite");
    assert_eq!(r.json["tipo"], "asuntos_propios");
    assert_eq!(r.json["inicio"], "2027-07-02");
    assert_eq!(r.json["fin"], "2027-07-02");
    assert_eq!(r.json["minutos"], 90);
    assert_eq!(r.json["fuente"], "manual");
    assert!(r.json["ambito"].is_null(), "{}", r.json);
    assert_eq!(r.json["version"], 2);
    assert_eq!(r.json["creado_en"], SELLO);
    assert_eq!(r.json["actualizado_en"], "2027-01-15T08:01:00+00:00");
    assert_eq!(contar(&b, "ausencias"), 1);
}

#[test]
fn editar_ausencia_con_version_incorrecta_es_conflicto() {
    let b = banco();
    con(
        &b,
        json!({"ausencias": [ausencia(7, "vacaciones", "2027-07-01", "2027-07-10", None)]}),
    );
    let r = guardar_ausencia(
        &b,
        json!({"id": uuid(7), "version": 3, "titulo": "X", "tipo": "vacaciones", "inicio": "2027-07-01", "fin": "2027-07-10"}),
    );
    assert_excepcion(&r, "CONFLICTO_VERSION");
}

#[test]
fn editar_ausencia_inexistente_es_ausencia_no_disponible() {
    let b = banco();
    con(&b, json!({}));
    let r = guardar_ausencia(
        &b,
        json!({"id": uuid(77), "version": 1, "titulo": "X", "tipo": "vacaciones", "inicio": "2027-07-01", "fin": "2027-07-10"}),
    );
    assert_excepcion(&r, "Ausencia no disponible");
}

#[test]
fn eliminar_ausencia_con_version_correcta_devuelve_la_fila() {
    let b = banco();
    con(
        &b,
        json!({"ausencias": [ausencia(7, "vacaciones", "2027-07-01", "2027-07-10", None)]}),
    );
    let r = calendario(
        &b,
        "eliminar_ausencia",
        json!({"id": uuid(7), "version": 1}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(7));
    assert_eq!(r.json["titulo"], "Ausencia");
    assert_eq!(r.json["version"], 1);
    assert_eq!(contar(&b, "ausencias"), 0);
}

#[test]
fn eliminar_ausencia_con_version_incorrecta_es_conflicto() {
    let b = banco();
    con(
        &b,
        json!({"ausencias": [ausencia(7, "vacaciones", "2027-07-01", "2027-07-10", None)]}),
    );
    assert_excepcion(
        &calendario(
            &b,
            "eliminar_ausencia",
            json!({"id": uuid(7), "version": 2}),
        ),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &calendario(
            &b,
            "eliminar_ausencia",
            json!({"id": uuid(77), "version": 1}),
        ),
        "CONFLICTO_VERSION",
    );
    assert_eq!(contar(&b, "ausencias"), 1);
}

// ---------------------------------------------------------------------------------------------
// CALENDARIO: sincronizar_festivos
// ---------------------------------------------------------------------------------------------

#[test]
fn sincronizar_crea_festivos_nager_con_ambito_y_titulo_recortado() {
    let b = banco();
    con(&b, json!({}));
    let r = sincronizar(
        &b,
        "ES",
        json!(2027),
        json!([
            festivo("2027-01-01", " Año Nuevo "),
            festivo("2027-12-25", "Navidad")
        ]),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json, json!({"sincronizados": 2}));
    let fs = festivos(&b);
    assert_eq!(fs.len(), 2, "{fs:?}");
    assert_eq!(
        fs[0],
        (
            "2027-01-01".into(),
            "2027-01-01".into(),
            "Año Nuevo".into(),
            "nager".into(),
            "ES".into(),
            1
        )
    );
    assert_eq!(fs[1].2, "Navidad");
    assert_eq!(fs[1].3, "nager");
}

#[test]
fn sincronizar_repetida_actualiza_titulo_sin_duplicar() {
    let b = banco();
    con(&b, json!({}));
    sincronizar(
        &b,
        "ES",
        json!(2027),
        json!([
            festivo("2027-01-01", "Año Nuevo"),
            festivo("2027-12-25", "Navidad")
        ]),
    );
    b.reloj.avanzar(UN_MINUTO);
    let r = sincronizar(
        &b,
        "ES",
        json!(2027),
        json!([festivo("2027-01-01", "Año nuevo (BOE)")]),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["sincronizados"], 1);
    let fs = festivos(&b);
    assert_eq!(fs.len(), 2, "no debe duplicar: {fs:?}");
    assert_eq!(fs[0].2, "Año nuevo (BOE)");
    assert_eq!(fs[0].5, 2, "la fila actualizada sube a versión 2");
    assert_eq!(fs[1].2, "Navidad");
    assert_eq!(fs[1].5, 1, "la fila no tocada conserva su versión");
}

#[test]
fn sincronizar_acepta_ambitos_validos() {
    let b = banco();
    con(&b, json!({}));
    for ambito in ["ES", "ES:CT-1", "ES:ABCDEFGHIJKL"] {
        let r = sincronizar(&b, ambito, json!(2027), json!([]));
        assert_eq!(r.estado, 200, "{ambito}: {}", r.json);
        assert_eq!(r.json, json!({"sincronizados": 0}));
    }
}

#[test]
fn sincronizar_ambito_invalido_son_datos_invalidos() {
    let b = banco();
    con(&b, json!({}));
    for ambito in ["es", "ES:", "ES:ABCDEFGHIJKLM", "", "E"] {
        assert_excepcion(
            &sincronizar(&b, ambito, json!(2027), json!([])),
            "DATOS_INVALIDOS",
        );
    }
}

#[test]
fn sincronizar_anio_fuera_de_rango_son_datos_invalidos() {
    let b = banco();
    con(&b, json!({}));
    for anio in [1899, 2101] {
        assert_excepcion(
            &sincronizar(&b, "ES", json!(anio), json!([])),
            "DATOS_INVALIDOS",
        );
    }
    for anio in [1900, 2100] {
        assert_eq!(sincronizar(&b, "ES", json!(anio), json!([])).estado, 200);
    }
}

#[test]
fn sincronizar_anio_no_numerico_es_22p02() {
    let b = banco();
    con(&b, json!({}));
    assert_tipo_pg(&sincronizar(&b, "ES", json!("dos mil"), json!([])), "22P02");
}

#[test]
fn sincronizar_festivos_no_array_son_datos_invalidos() {
    let b = banco();
    con(&b, json!({}));
    for festivos_json in [json!({}), json!("x"), json!(null)] {
        assert_excepcion(
            &sincronizar(&b, "ES", json!(2027), festivos_json),
            "DATOS_INVALIDOS",
        );
    }
    let sin_clave = calendario(
        &b,
        "sincronizar_festivos",
        json!({"ambito": "ES", "anio": 2027}),
    );
    assert_excepcion(&sin_clave, "DATOS_INVALIDOS");
}

#[test]
fn sincronizar_mas_de_100_festivos_son_datos_invalidos_y_100_pasan() {
    let b = banco();
    con(&b, json!({}));
    // 100 fechas distintas de 2027: meses 1..4, días 1..28.
    let lista = |n: usize| -> Value {
        Value::Array(
            (0..n)
                .map(|i| festivo(&format!("2027-{:02}-{:02}", i / 28 + 1, i % 28 + 1), "Día"))
                .collect(),
        )
    };
    assert_excepcion(
        &sincronizar(&b, "ES", json!(2027), lista(101)),
        "DATOS_INVALIDOS",
    );
    assert_eq!(contar(&b, "ausencias"), 0);
    let r = sincronizar(&b, "ES", json!(2027), lista(100));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["sincronizados"], 100);
    assert_eq!(festivos(&b).len(), 100);
}

#[test]
fn sincronizar_fecha_de_otro_anio_deshace_todo() {
    let b = banco();
    con(&b, json!({}));
    let r = sincronizar(
        &b,
        "ES",
        json!(2027),
        json!([
            festivo("2027-01-01", "Año Nuevo"),
            festivo("2028-01-01", "Otro")
        ]),
    );
    assert_excepcion(&r, "DATOS_INVALIDOS");
    assert_eq!(contar(&b, "ausencias"), 0);
}

#[test]
fn sincronizar_festivo_sin_fecha_son_datos_invalidos() {
    let b = banco();
    con(&b, json!({}));
    let r = sincronizar(
        &b,
        "ES",
        json!(2027),
        json!([festivo("2027-01-01", "Año Nuevo"), {"titulo": "Sin fecha"}]),
    );
    assert_excepcion(&r, "DATOS_INVALIDOS");
    assert_eq!(contar(&b, "ausencias"), 0);
}

#[test]
fn sincronizar_titulo_vacio_en_festivo_es_titulo_check_y_deshace_todo() {
    let b = banco();
    con(&b, json!({}));
    let r = sincronizar(
        &b,
        "ES",
        json!(2027),
        json!([
            festivo("2027-01-01", "Año Nuevo"),
            festivo("2027-12-25", "   ")
        ]),
    );
    assert_restriccion(&r, 400, "23514", "ausencias_titulo_check");
    assert_sin_detalle(&r);
    assert_eq!(contar(&b, "ausencias"), 0);
}
