//! Errores de `chambapp_operar`: una prueba por código de error alcanzable por la RPC.
#![allow(
    missing_docs,
    clippy::many_single_char_names,
    clippy::unreadable_literal,
    clippy::needless_pass_by_value
)]

mod comun;

use comun::*;
use serde_json::{Value, json};

/// Proyecto 1, tarea 10, jornada 20 (2026-06-01) y un parte cerrado 30 (08:00-09:00Z).
fn base() -> Banco {
    let b = banco();
    con(
        &b,
        json!({
            "proyectos": [proyecto(1, "Alfa", json!({}))],
            "tareas": [tarea(10, 1, "Diseñar", json!({}))],
            "jornadas": [jornada(20, "2026-06-01", 480)],
            "partes_horas": [parte(30, 20, 10, "2026-06-01T08:00:00Z", Some("2026-06-01T09:00:00Z"), 15, json!({}))],
        }),
    );
    b
}

/// Petición con `p_accion` y `p_datos` tal cual, sin pasar por `operar` (que siempre envía objeto).
fn crudo(b: &Banco, accion: Value, datos: Value) -> Resp {
    let generacion = b.bd.copia_estado().unwrap().generacion;
    let cuerpo = json!({"p_accion": accion, "p_datos": datos}).to_string();
    pedir_con_generacion(
        b,
        "POST",
        "rpc/chambapp_operar",
        "",
        None,
        Some(&generacion),
        &cuerpo,
    )
}

/// Error de tipo de Postgres (400) con su SQLSTATE en `code`.
fn assert_tipo(r: &Resp, codigo: &str) {
    assert_eq!(r.estado, 400, "{codigo}: {}", r.json);
    assert_eq!(r.json["code"], codigo, "{}", r.json);
}

const INICIO_12: &str = "2026-06-01T12:00:00Z";
const FIN_13: &str = "2026-06-01T13:00:00Z";
const FUTURO_INICIO: &str = "2027-01-15T09:00:00Z";
const FUTURO_FIN: &str = "2027-01-15T10:00:00Z";

// ---------------------------------------------------------------------------------------------
// Despacho y forma de la petición
// ---------------------------------------------------------------------------------------------

#[test]
fn datos_invalidos_si_p_datos_no_es_objeto() {
    let b = base();
    for datos in [json!(null), json!([]), json!("x"), json!(5), json!(true)] {
        let r = crudo(&b, json!("crear_proyecto"), datos.clone());
        assert_excepcion(&r, "DATOS_INVALIDOS");
    }
    assert_eq!(filas(&b, "proyectos", "").len(), 1);
}

#[test]
fn accion_no_admitida() {
    let b = base();
    for a in ["inventada", "", "CREAR_PROYECTO"] {
        assert_excepcion(&operar(&b, a, json!({})), "ACCION_NO_ADMITIDA");
    }
    assert_excepcion(&crudo(&b, json!(null), json!({})), "ACCION_NO_ADMITIDA");
}

#[test]
fn operacion_id_requerido_en_iniciar_y_detener() {
    let b = base();
    assert_excepcion(
        &operar(&b, "iniciar", json!({"tarea_id": uuid(10)})),
        "OPERACION_ID_REQUERIDO",
    );
    assert_excepcion(
        &operar(&b, "detener", json!({"operacion_id": null})),
        "OPERACION_ID_REQUERIDO",
    );
}

#[test]
fn consultar_operacion_sin_id_no_emite_operacion_id_requerido() {
    // Igual que el SQL de referencia: solo `iniciar`/`detener` exigen `operacion_id`; sin él
    // `consultar_operacion` responde `encontrada: false`.
    let b = base();
    let r = operar(&b, "consultar_operacion", json!({}));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["encontrada"], false);
}

#[test]
fn operacion_id_reutilizado() {
    let b = base();
    let op = "0c000000-0000-4000-8000-0000000000a1";
    let datos = json!({"operacion_id": op, "tarea_id": uuid(10), "inicio_en": INICIO_12});
    assert_eq!(operar(&b, "iniciar", datos.clone()).estado, 200);
    let mut otros = datos.clone();
    otros["descripcion"] = json!("otra");
    assert_excepcion(&operar(&b, "iniciar", otros), "OPERACION_ID_REUTILIZADO");
    // Mismos parámetros, distinta acción: también es reutilización.
    assert_excepcion(&operar(&b, "detener", datos), "OPERACION_ID_REUTILIZADO");
}

#[test]
fn imputacion_odoo_invalida_en_crear_y_editar_parte() {
    let b = base();
    for valor in [json!(null), json!("true"), json!(1), json!([]), json!({})] {
        let c = operar(
            &b,
            "crear_parte",
            json!({"tarea_id": uuid(10), "inicio_en": INICIO_12, "fin_en": FIN_13, "imputado_en_odoo": valor.clone()}),
        );
        assert_excepcion(&c, "IMPUTACION_ODOO_INVALIDA");
        let e = operar(
            &b,
            "editar_parte",
            json!({"id": uuid(30), "version": 1, "imputado_en_odoo": valor}),
        );
        assert_excepcion(&e, "IMPUTACION_ODOO_INVALIDA");
    }
    assert_eq!(filas(&b, "partes_horas", "").len(), 1);
}

// ---------------------------------------------------------------------------------------------
// Versión optimista y existencia
// ---------------------------------------------------------------------------------------------

#[test]
fn conflicto_version_en_editar_y_eliminar() {
    let b = base();
    assert_excepcion(
        &operar(&b, "editar_perfil", json!({"nombre": "X"})),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &operar(&b, "editar_perfil", json!({"version": 2, "nombre": "X"})),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &operar(
            &b,
            "editar_proyecto",
            json!({"id": uuid(1), "version": 2, "nombre": "X"}),
        ),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &operar(
            &b,
            "editar_tarea",
            json!({"id": uuid(10), "version": 2, "titulo": "X"}),
        ),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &operar(
            &b,
            "editar_jornada",
            json!({"id": uuid(20), "version": 2, "notas": "x"}),
        ),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &operar(
            &b,
            "editar_parte",
            json!({"id": uuid(30), "version": 2, "descripcion": "x"}),
        ),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &operar(
            &b,
            "eliminar_proyecto",
            json!({"id": uuid(1), "version": 2, "confirmar_cascada": true}),
        ),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &operar(
            &b,
            "eliminar_tarea",
            json!({"id": uuid(10), "version": 2, "confirmar_cascada": true}),
        ),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &operar(&b, "eliminar_parte", json!({"id": uuid(30), "version": 2})),
        "CONFLICTO_VERSION",
    );
    // Nada cambió: la versión sigue en 1.
    assert_eq!(filas(&b, "proyectos", "")[0]["version"], 1);
}

#[test]
fn proyecto_no_disponible() {
    let b = base();
    assert_excepcion(
        &operar(
            &b,
            "editar_proyecto",
            json!({"id": uuid(999), "version": 1}),
        ),
        "PROYECTO_NO_DISPONIBLE",
    );
    assert_excepcion(
        &operar(
            &b,
            "eliminar_proyecto",
            json!({"id": uuid(999), "version": 1, "confirmar_cascada": true}),
        ),
        "PROYECTO_NO_DISPONIBLE",
    );
    assert_excepcion(
        &operar(
            &b,
            "crear_tarea",
            json!({"proyecto_id": uuid(999), "titulo": "T"}),
        ),
        "PROYECTO_NO_DISPONIBLE",
    );
    assert_excepcion(
        &operar(&b, "crear_tarea", json!({"titulo": "T"})),
        "PROYECTO_NO_DISPONIBLE",
    );
    // Tras eliminarlo, el proyecto ya no está disponible para editar ni para colgar tareas.
    let del = operar(
        &b,
        "eliminar_proyecto",
        json!({"id": uuid(1), "version": 1, "confirmar_cascada": true}),
    );
    assert_eq!(del.estado, 200, "{}", del.json);
    assert_excepcion(
        &operar(
            &b,
            "editar_proyecto",
            json!({"id": uuid(1), "version": 2, "nombre": "X"}),
        ),
        "PROYECTO_NO_DISPONIBLE",
    );
    assert_excepcion(
        &operar(
            &b,
            "crear_tarea",
            json!({"proyecto_id": uuid(1), "titulo": "T"}),
        ),
        "PROYECTO_NO_DISPONIBLE",
    );
}

#[test]
fn tarea_no_disponible() {
    let b = base();
    assert_excepcion(
        &operar(&b, "editar_tarea", json!({"id": uuid(999), "version": 1})),
        "TAREA_NO_DISPONIBLE",
    );
    assert_excepcion(
        &operar(
            &b,
            "eliminar_tarea",
            json!({"id": uuid(999), "version": 1, "confirmar_cascada": true}),
        ),
        "TAREA_NO_DISPONIBLE",
    );
    assert_excepcion(
        &operar(
            &b,
            "crear_parte",
            json!({"tarea_id": uuid(999), "inicio_en": INICIO_12, "fin_en": FIN_13}),
        ),
        "TAREA_NO_DISPONIBLE",
    );
    let del = operar(
        &b,
        "eliminar_tarea",
        json!({"id": uuid(10), "version": 1, "confirmar_cascada": true}),
    );
    assert_eq!(del.estado, 200, "{}", del.json);
    assert_excepcion(
        &operar(
            &b,
            "editar_tarea",
            json!({"id": uuid(10), "version": 2, "titulo": "X"}),
        ),
        "TAREA_NO_DISPONIBLE",
    );
}

#[test]
fn parte_no_disponible() {
    let b = base();
    assert_excepcion(
        &operar(&b, "editar_parte", json!({"id": uuid(999), "version": 1})),
        "PARTE_NO_DISPONIBLE",
    );
    assert_excepcion(
        &operar(&b, "eliminar_parte", json!({"id": uuid(999), "version": 1})),
        "PARTE_NO_DISPONIBLE",
    );
    let det =
        json!({"operacion_id": "0c000000-0000-4000-8000-0000000000b1", "parte_id": uuid(999)});
    assert_excepcion(&operar(&b, "detener", det), "PARTE_NO_DISPONIBLE");
}

#[test]
fn jornada_no_disponible() {
    let b = base();
    assert_excepcion(
        &operar(&b, "editar_jornada", json!({"id": uuid(999), "version": 1})),
        "JORNADA_NO_DISPONIBLE",
    );
}

// ---------------------------------------------------------------------------------------------
// Configuración semanal
// ---------------------------------------------------------------------------------------------

#[test]
fn dias_invalidos() {
    let b = banco();
    let casos = [
        json!({"minutos_semanales": 1000}),
        json!({"minutos_semanales": 1000, "dias": []}),
        json!({"minutos_semanales": 1000, "dias": [1, 2, 3, 4, 5, 6, 7, 8]}),
        json!({"minutos_semanales": 1000, "dias": [1, 1]}),
        json!({"minutos_semanales": 1000, "dias": [0]}),
        json!({"minutos_semanales": 1000, "dias": [8]}),
        json!({"minutos_semanales": 1000, "dias": [1, null]}),
        json!({"minutos_semanales": 1000, "dias": [null]}),
    ];
    for datos in casos {
        assert_excepcion(
            &operar(&b, "crear_configuracion_semanal", datos.clone()),
            "DIAS_INVALIDOS",
        );
    }
}

#[test]
fn total_semanal_invalido() {
    let b = banco();
    for datos in [
        json!({"dias": [1, 2, 3], "minutos_semanales": 2}),
        json!({"dias": [1], "minutos_semanales": null}),
        json!({"dias": [1], "minutos_semanales": 0}),
    ] {
        assert_excepcion(
            &operar(&b, "crear_configuracion_semanal", datos),
            "TOTAL_SEMANAL_INVALIDO",
        );
    }
}

#[test]
fn reparto_semanal_invalido_si_no_suma_el_total() {
    let b = banco();
    let datos = json!({"minutos_semanales": 1000, "dias": [1, 3], "reparto": {"1": 100, "3": 100}, "vigente_desde": "2026-07-06"});
    assert_excepcion(
        &operar(&b, "crear_configuracion_semanal", datos),
        "REPARTO_SEMANAL_INVALIDO",
    );
}

#[test]
fn lunes_requerido() {
    let b = base();
    assert_excepcion(
        &operar(&b, "generar_semana", json!({"lunes": "2026-07-07"})),
        "LUNES_REQUERIDO",
    );
    assert_excepcion(&operar(&b, "generar_semana", json!({})), "LUNES_REQUERIDO");
}

#[test]
fn configuracion_semanal_requerida() {
    let b = base();
    assert_excepcion(
        &operar(&b, "generar_semana", json!({"lunes": "2026-07-06"})),
        "CONFIGURACION_SEMANAL_REQUERIDA",
    );
}

// ---------------------------------------------------------------------------------------------
// Cronómetro
// ---------------------------------------------------------------------------------------------

#[test]
fn entrada_requerida_con_inicio_null() {
    let b = base();
    let datos = json!({"operacion_id": "0c000000-0000-4000-8000-0000000000c1", "tarea_id": uuid(10), "inicio_en": null});
    assert_excepcion(&operar(&b, "iniciar", datos), "ENTRADA_REQUERIDA");
}

#[test]
fn zona_horaria_requerida_al_iniciar() {
    let b = base();
    for (n, inicio) in [(1, "2026-06-01T12:00:00"), (2, "2026-06-01 12:00:00Z")] {
        let datos =
            json!({"operacion_id": uuid(900 + n), "tarea_id": uuid(10), "inicio_en": inicio});
        assert_excepcion(&operar(&b, "iniciar", datos), "ZONA_HORARIA_REQUERIDA");
    }
}

#[test]
fn intervalo_real_futuro_al_iniciar_y_al_crear_parte() {
    let b = base();
    let datos = json!({"operacion_id": "0c000000-0000-4000-8000-0000000000d1", "tarea_id": uuid(10), "inicio_en": "2027-01-15T08:00:01Z"});
    assert_excepcion(&operar(&b, "iniciar", datos), "INTERVALO_REAL_FUTURO");
    let c = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(10), "inicio_en": FUTURO_INICIO, "fin_en": FUTURO_FIN}),
    );
    assert_excepcion(&c, "INTERVALO_REAL_FUTURO");
}

#[test]
fn intervalo_completo_requerido_al_crear_parte() {
    let b = base();
    assert_excepcion(
        &operar(
            &b,
            "crear_parte",
            json!({"tarea_id": uuid(10), "inicio_en": INICIO_12}),
        ),
        "INTERVALO_COMPLETO_REQUERIDO",
    );
    assert_excepcion(
        &operar(
            &b,
            "crear_parte",
            json!({"tarea_id": uuid(10), "fin_en": FIN_13}),
        ),
        "INTERVALO_COMPLETO_REQUERIDO",
    );
}

#[test]
fn no_reabrir_parte_cerrado() {
    let b = base();
    let r = operar(
        &b,
        "editar_parte",
        json!({"id": uuid(30), "version": 1, "fin_en": null}),
    );
    assert_excepcion(&r, "NO_REABRIR_PARTE");
}

#[test]
fn detener_o_descartar_activo() {
    let b = base();
    let op = json!({"operacion_id": "0c000000-0000-4000-8000-0000000000e1", "tarea_id": uuid(10), "inicio_en": INICIO_12});
    assert_eq!(operar(&b, "iniciar", op).estado, 200);
    assert_excepcion(
        &operar(
            &b,
            "eliminar_tarea",
            json!({"id": uuid(10), "version": 1, "confirmar_cascada": true}),
        ),
        "DETENER_O_DESCARTAR_ACTIVO",
    );
    assert_excepcion(
        &operar(
            &b,
            "eliminar_proyecto",
            json!({"id": uuid(1), "version": 1, "confirmar_cascada": true}),
        ),
        "DETENER_O_DESCARTAR_ACTIVO",
    );
    let r = operar(
        &b,
        "eliminar_proyecto",
        json!({"id": uuid(1), "version": 1, "confirmar_cascada": true, "descartar_activo": true}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    let partes = filas(&b, "partes_horas", "");
    assert!(
        partes.iter().all(|p| p["eliminado_en"].is_string()),
        "{partes:?}"
    );
}

// ---------------------------------------------------------------------------------------------
// Cascadas, zonas y jerarquía
// ---------------------------------------------------------------------------------------------

#[test]
fn confirmacion_cascada_requerida() {
    let b = base();
    assert_excepcion(
        &operar(
            &b,
            "eliminar_proyecto",
            json!({"id": uuid(1), "version": 1}),
        ),
        "CONFIRMACION_CASCADA_REQUERIDA",
    );
    assert_excepcion(
        &operar(&b, "eliminar_tarea", json!({"id": uuid(10), "version": 1})),
        "CONFIRMACION_CASCADA_REQUERIDA",
    );
}

#[test]
fn zona_horaria_invalida_en_editar_perfil() {
    let b = base();
    for zona in [json!("Marte/Olimpo"), json!("europe/madrid"), json!(null)] {
        assert_excepcion(
            &operar(
                &b,
                "editar_perfil",
                json!({"version": 1, "zona_horaria": zona}),
            ),
            "ZONA_HORARIA_INVALIDA",
        );
    }
}

#[test]
fn confirmar_cambio_de_zona_al_mover_parte_a_jornada_de_otra_zona() {
    let b = banco();
    let mut j2 = jornada(21, "2026-06-02", 480);
    j2["zona_horaria"] = json!("America/New_York");
    con(
        &b,
        json!({
            "proyectos": [proyecto(1, "Alfa", json!({}))],
            "tareas": [tarea(10, 1, "Diseñar", json!({}))],
            "jornadas": [jornada(20, "2026-06-01", 480), j2],
            "partes_horas": [parte(30, 20, 10, "2026-06-01T08:00:00Z", Some("2026-06-01T09:00:00Z"), 15, json!({}))],
        }),
    );
    let mover = json!({"id": uuid(30), "version": 1, "inicio_en": "2026-06-02T08:00:00Z", "fin_en": "2026-06-02T09:00:00Z"});
    assert_excepcion(
        &operar(&b, "editar_parte", mover.clone()),
        "CONFIRMAR_CAMBIO_ZONA:America/New_York",
    );
    let mut confirmado = mover;
    confirmado["confirmar_zona"] = json!("America/New_York");
    let ok = operar(&b, "editar_parte", confirmado);
    assert_eq!(ok.estado, 200, "{}", ok.json);
    assert_eq!(ok.json["jornada_id"], uuid(21));
}

#[test]
fn hijos_activos_en_padre_archivado() {
    let b = banco();
    con(
        &b,
        json!({
            "proyectos": [proyecto(1, "Alfa", json!({}))],
            "tareas": [tarea(10, 1, "Diseñar", json!({}))],
            "jornadas": [jornada(20, "2026-06-01", 480)],
            "partes_horas": [parte(31, 20, 10, "2026-06-01T10:00:00Z", None, 15, json!({}))],
        }),
    );
    let r = operar(
        &b,
        "editar_proyecto",
        json!({"id": uuid(1), "version": 1, "archivado": true}),
    );
    assert_excepcion(&r, "HIJOS_ACTIVOS_EN_PADRE_ELIMINADO_O_ARCHIVADO");
}

#[test]
fn registro_eliminado_al_escribir_una_fila_borrada() {
    // Sin ruta RPC: la baja lógica ya la impide, así que se escribe el repositorio directamente.
    let b = base();
    assert_eq!(
        operar(
            &b,
            "eliminar_proyecto",
            json!({"id": uuid(1), "version": 1, "confirmar_cascada": true})
        )
        .estado,
        200
    );
    let generacion = b.bd.copia_estado().unwrap().generacion;
    let r = b.bd.escribir_rpc::<()>(Some(&generacion), |ctx| {
        let vieja = chambapp_core::repo::proyectos::obtener(ctx, Some(&uuid(1)), U)?.unwrap();
        let mut nueva = vieja.clone();
        nueva.set("nombre", chambapp_core::repo::Valor::texto("Otro"));
        chambapp_core::repo::proyectos::actualizar(ctx, &vieja, nueva).map(|_| ())
    });
    assert!(r.unwrap_err().es_excepcion("REGISTRO_ELIMINADO"));
}

// ---------------------------------------------------------------------------------------------
// Restricciones de tabla (CHECK, UNIQUE, EXCLUDE, NOT NULL)
// ---------------------------------------------------------------------------------------------

#[test]
fn restricciones_de_perfil() {
    let b = base();
    let r = operar(&b, "editar_perfil", json!({"version": 1, "nombre": ""}));
    assert_restriccion(&r, 400, "23514", "perfiles_nombre_check");
    let r = operar(
        &b,
        "editar_perfil",
        json!({"version": 1, "intervalo_redondeo_minutos": 7}),
    );
    assert_restriccion(
        &r,
        400,
        "23514",
        "perfiles_intervalo_redondeo_minutos_check",
    );
    let r = operar(
        &b,
        "editar_perfil",
        json!({"version": 1, "preferencias": []}),
    );
    assert_restriccion(&r, 400, "23514", "perfiles_preferencias_objeto");
}

#[test]
fn restricciones_de_proyecto() {
    let b = base();
    let r = operar(&b, "crear_proyecto", json!({"nombre": ""}));
    assert_restriccion(&r, 400, "23514", "proyectos_nombre_check");
    let r = operar(&b, "crear_proyecto", json!({"nombre": "P", "cliente": ""}));
    assert_restriccion(&r, 400, "23514", "proyectos_cliente_longitud");
    let r = operar(
        &b,
        "crear_proyecto",
        json!({"nombre": "P", "presupuesto_minutos": -1}),
    );
    assert_restriccion(&r, 400, "23514", "proyectos_presupuesto_no_negativo");
    let r = operar(&b, "crear_proyecto", json!({"descripcion": "sin nombre"}));
    assert_restriccion(&r, 400, "23502", "nombre");
}

#[test]
fn restricciones_de_tarea() {
    let b = base();
    let t = |extra: Value| {
        operar(&b, "crear_tarea", {
            let mut d = json!({"proyecto_id": uuid(1), "titulo": "T"});
            for (k, v) in extra.as_object().unwrap() {
                d[k] = v.clone();
            }
            d
        })
    };
    assert_restriccion(
        &t(json!({"estado": "x"})),
        400,
        "23514",
        "tareas_estado_check",
    );
    assert_restriccion(
        &t(json!({"titulo": ""})),
        400,
        "23514",
        "tareas_titulo_check",
    );
    assert_restriccion(
        &t(json!({"estimacion_minutos": -1})),
        400,
        "23514",
        "tareas_estimacion_minutos_check",
    );
    assert_restriccion(
        &t(json!({"odoo_id": "X7"})),
        400,
        "23514",
        "tareas_odoo_id_formato",
    );
    assert_restriccion(
        &t(json!({"odoo_url": "ftp://odoo.example.com/x"})),
        400,
        "23514",
        "tareas_odoo_url_formato",
    );
    let sin_titulo = operar(&b, "crear_tarea", json!({"proyecto_id": uuid(1)}));
    assert_restriccion(&sin_titulo, 400, "23502", "titulo");
}

#[test]
fn restricciones_de_configuracion_semanal() {
    let b = banco();
    let r = operar(
        &b,
        "crear_configuracion_semanal",
        json!({"minutos_semanales": 1000, "dias": [1, 3], "vigente_desde": "2026-07-07"}),
    );
    assert_restriccion(
        &r,
        400,
        "23514",
        "configuraciones_semanales_vigente_desde_check",
    );

    let primera = json!({"minutos_semanales": 1000, "dias": [1, 3], "vigente_desde": "2026-07-06"});
    assert_eq!(
        operar(&b, "crear_configuracion_semanal", primera.clone()).estado,
        200
    );
    let r = operar(&b, "crear_configuracion_semanal", primera);
    assert_restriccion(
        &r,
        409,
        "23505",
        "configuraciones_semanales_usuario_id_vigente_desde_key",
    );

    let r = operar(
        &b,
        "crear_configuracion_semanal",
        json!({"minutos_semanales": 1000, "dias": [1, 3], "reparto": {"1": 0, "3": 1000}, "vigente_desde": "2026-07-13"}),
    );
    assert_restriccion(
        &r,
        400,
        "23514",
        "dias_configuracion_semanal_minutos_objetivo_check",
    );
}

#[test]
fn restriccion_de_minutos_de_jornada() {
    let b = base();
    let r = operar(
        &b,
        "editar_jornada",
        json!({"id": uuid(20), "version": 1, "minutos_objetivo": -1}),
    );
    assert_restriccion(&r, 400, "23514", "jornadas_minutos_objetivo_check");
}

#[test]
fn restricciones_de_parte() {
    let b = base();
    let r = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(10), "inicio_en": FIN_13, "fin_en": INICIO_12}),
    );
    assert_restriccion(&r, 400, "23514", "partes_horas_check");

    assert_eq!(
        operar(
            &b,
            "crear_parte",
            json!({"tarea_id": uuid(10), "inicio_en": INICIO_12, "fin_en": FIN_13})
        )
        .estado,
        200
    );
    let solape = operar(
        &b,
        "crear_parte",
        json!({"tarea_id": uuid(10), "inicio_en": "2026-06-01T12:30:00Z", "fin_en": "2026-06-01T13:30:00Z"}),
    );
    assert_restriccion(
        &solape,
        400,
        "23P01",
        "partes_horas_usuario_id_tstzrange_excl",
    );
}

// ---------------------------------------------------------------------------------------------
// Conversiones de tipo (SQLSTATE de Postgres)
// ---------------------------------------------------------------------------------------------

#[test]
fn error_de_uuid_mal_formado() {
    let b = base();
    assert_tipo(
        &operar(
            &b,
            "crear_tarea",
            json!({"proyecto_id": "no-es-uuid", "titulo": "T"}),
        ),
        "22P02",
    );
    assert_tipo(
        &operar(
            &b,
            "consultar_operacion",
            json!({"operacion_id": "no-es-uuid"}),
        ),
        "22P02",
    );
}

#[test]
fn error_de_entero_mal_formado() {
    let b = banco();
    assert_tipo(
        &operar(
            &b,
            "crear_configuracion_semanal",
            json!({"minutos_semanales": "5.5", "dias": [1]}),
        ),
        "22P02",
    );
}

#[test]
fn error_de_fecha_mal_formada() {
    let b = base();
    assert_tipo(
        &operar(&b, "generar_semana", json!({"lunes": "ayer"})),
        "22007",
    );
}

#[test]
fn error_de_entero_fuera_de_rango() {
    let b = base();
    assert_tipo(
        &operar(
            &b,
            "crear_proyecto",
            json!({"nombre": "P", "presupuesto_minutos": 99999999999i64}),
        ),
        "22003",
    );
}
