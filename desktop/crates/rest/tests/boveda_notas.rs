//! `chambapp_boveda`, `chambapp_notas`, `chambapp_notas_tarea` y `chambapp_credenciales`
//! (hito 5): cada acción y cada código de error de cada función, con el SQL de referencia
//! (`chambapp_private.boveda/notas/notas_tarea/credenciales`) como verdad. El servidor nunca
//! descifra: los sobres de las pruebas son texto con el formato `v1.<iv>.<datos>`.
#![allow(
    missing_docs,
    clippy::many_single_char_names,
    clippy::unreadable_literal,
    clippy::needless_pass_by_value,
    clippy::too_many_lines
)]

mod comun;

use chambapp_core::repo::{Fila, Valor, notas as repo_notas};
use comun::*;
use serde_json::{Value, json};

/// Segundo usuario (dueño de datos ajenos).
const OTRO: &str = "00000000-0000-4000-8000-000000000002";
const AHORA_TS: &str = "2027-01-15T08:00:00+00:00";
const GEN: &str = "0b000000-0000-4000-8000-000000000001";
const OTRA_GEN: &str = "0b000000-0000-4000-8000-000000000002";
const SAL: &str = "AAAAAAAAAAAAAAAAAAAAAA";

// Proyectos y tareas sembrados.
const P_VIVO: u64 = 1;
const P_BORRADO: u64 = 2;
const T_VIVA: u64 = 11;
const T_BORRADA: u64 = 12;
const T_BAJO_BORRADO: u64 = 13;
const DESCONOCIDO: u64 = 99;

fn sobre_de(c: char, n: usize) -> String {
    format!("v1.{}.{}", "i".repeat(16), c.to_string().repeat(n))
}

fn sobre(c: char) -> String {
    sobre_de(c, 24)
}

/// Sobre de exactamente `total` caracteres.
fn sobre_largo(total: usize) -> String {
    sobre_de('A', total - 20)
}

fn base() -> Banco {
    let b = banco();
    con(
        &b,
        json!({
            "proyectos": [
                proyecto(P_VIVO, "Vivo", json!({})),
                proyecto(P_BORRADO, "Borrado", json!({"eliminado_en": SELLO})),
            ],
            "tareas": [
                tarea(T_VIVA, P_VIVO, "Viva", json!({})),
                tarea(T_BORRADA, P_VIVO, "Borrada", json!({"eliminado_en": SELLO})),
                tarea(T_BAJO_BORRADO, P_BORRADO, "Bajo borrado", json!({"eliminado_en": SELLO})),
            ],
        }),
    );
    b
}

fn boveda(b: &Banco, accion: Value, datos: Value) -> Resp {
    rpc(b, "chambapp_boveda", accion, datos)
}
fn notas(b: &Banco, accion: &str, datos: Value) -> Resp {
    rpc(b, "chambapp_notas", json!(accion), datos)
}
fn notas_tarea(b: &Banco, accion: &str, datos: Value) -> Resp {
    rpc(b, "chambapp_notas_tarea", json!(accion), datos)
}
fn credenciales(b: &Banco, accion: &str, datos: Value) -> Resp {
    rpc(b, "chambapp_credenciales", json!(accion), datos)
}

fn datos_boveda() -> Value {
    json!({"generacion": GEN, "sal": SAL, "iteraciones": 600000, "clave_envuelta": sobre('B')})
}

fn crear_boveda(b: &Banco) -> Resp {
    boveda(b, json!("crear_boveda"), datos_boveda())
}

fn con_boveda() -> Banco {
    let b = base();
    assert_eq!(crear_boveda(&b).estado, 200);
    b
}

fn datos_nota(n: u64) -> Value {
    json!({"id": uuid(n), "titulo": "Nota", "contenido_md": "Texto",
        "proyecto_ids": [], "tarea_ids": []})
}

fn datos_nota_cifrada(n: u64, c: char) -> Value {
    json!({"id": uuid(n), "cifrado": sobre(c), "boveda_generacion": GEN,
        "proyecto_ids": [], "tarea_ids": []})
}

fn datos_cred(n: u64) -> Value {
    json!({"id": uuid(n), "proyecto_id": uuid(P_VIVO), "boveda_generacion": GEN,
        "cifrado": sobre('C')})
}

fn con_campos(mut base: Value, extra: Value) -> Value {
    for (k, v) in extra.as_object().unwrap() {
        base[k] = v.clone();
    }
    base
}

fn sin_campo(mut base: Value, campo: &str) -> Value {
    base.as_object_mut().unwrap().remove(campo);
    base
}

fn contar(b: &Banco, tabla: &str) -> i64 {
    b.bd.leer::<_, rusqlite::Error>(|tx| {
        tx.query_row(&format!("SELECT count(*) FROM {tabla}"), [], |f| {
            f.get::<_, i64>(0)
        })
    })
    .unwrap()
}

/// Siembra un perfil y, si se pide, un proyecto y una tarea de otro usuario.
fn sembrar_ajeno(b: &Banco, proyecto: u64, tarea: u64) {
    b.bd.escribir::<_, rusqlite::Error>(|tx| {
        tx.execute(
            "INSERT INTO perfiles (id, creado_en, actualizado_en) VALUES (?1, 0, 0)",
            [OTRO],
        )?;
        tx.execute(
            "INSERT INTO proyectos (id, usuario_id, nombre, creado_en, actualizado_en)
             VALUES (?1, ?2, 'Ajeno', 0, 0)",
            (uuid(proyecto), OTRO),
        )?;
        tx.execute(
            "INSERT INTO tareas (id, usuario_id, proyecto_id, titulo, creado_en, actualizado_en)
             VALUES (?1, ?2, ?3, 'Ajena', 0, 0)",
            (uuid(tarea), OTRO, uuid(proyecto)),
        )?;
        Ok(())
    })
    .unwrap();
}

fn sin_perfil(b: &Banco) {
    b.bd.escribir::<_, rusqlite::Error>(|tx| {
        tx.execute("DELETE FROM perfiles", [])?;
        Ok(())
    })
    .unwrap();
}

fn assert_perfil_no_disponible(r: &Resp) {
    assert_eq!(r.estado, 401, "{}", r.json);
    assert_eq!(r.json["code"], "42501", "{}", r.json);
    assert_eq!(r.json["message"], "PERFIL_NO_DISPONIBLE", "{}", r.json);
}

fn assert_tipo_pg(r: &Resp, codigo: &str) {
    assert_eq!(r.estado, 400, "{codigo}: {}", r.json);
    assert_eq!(r.json["code"], codigo, "{}", r.json);
}

// =============================================================================================
// COMUNES: perfil, generación
// =============================================================================================

#[test]
fn sin_perfil_las_cuatro_rpc_responden_perfil_no_disponible_antes_que_los_datos() {
    let b = banco();
    sin_perfil(&b);
    for (f, a) in [
        ("chambapp_boveda", "crear_boveda"),
        ("chambapp_notas", "guardar_nota"),
        ("chambapp_notas_tarea", "guardar_notas_tarea"),
        ("chambapp_credenciales", "guardar_credencial"),
    ] {
        assert_perfil_no_disponible(&rpc(&b, f, json!(a), json!(null)));
    }
}

#[test]
fn generacion_incorrecta_da_pt409_en_las_cuatro_rpc() {
    let b = base();
    for (f, a, d) in [
        ("chambapp_boveda", "crear_boveda", datos_boveda()),
        ("chambapp_notas", "guardar_nota", datos_nota(1)),
        (
            "chambapp_notas_tarea",
            "guardar_notas_tarea",
            json!({"id": uuid(T_VIVA), "version": 1, "notas": []}),
        ),
        ("chambapp_credenciales", "guardar_credencial", datos_cred(1)),
    ] {
        let cuerpo = json!({"p_accion": a, "p_datos": d}).to_string();
        for generacion in [None, Some("otra")] {
            let r = pedir_con_generacion(
                &b,
                "POST",
                &format!("rpc/{f}"),
                "",
                None,
                generacion,
                &cuerpo,
            );
            assert_eq!(r.estado, 409, "{f}: {}", r.json);
            assert_eq!(r.json["code"], "PT409");
            assert_eq!(r.json["message"], "GENERACION_CAMBIADA");
        }
    }
    assert_eq!(
        contar(&b, "bovedas") + contar(&b, "notas") + contar(&b, "credenciales"),
        0
    );
}

// =============================================================================================
// BÓVEDA
// =============================================================================================

#[test]
fn crear_boveda_guarda_y_devuelve_la_fila() {
    let b = base();
    let r = crear_boveda(&b);
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(
        r.json,
        json!({"usuario_id": U, "generacion": GEN, "sal": SAL, "iteraciones": 600000,
            "clave_envuelta": sobre('B'), "creado_en": AHORA_TS, "actualizado_en": AHORA_TS,
            "version": 1})
    );
    assert_eq!(r.rango.as_deref(), Some("0-0/*"));
    let leida = filas(&b, "bovedas", "select=*");
    assert_eq!(leida, vec![r.json]);
}

#[test]
fn crear_boveda_acepta_los_limites_de_iteraciones() {
    for n in [100_000u64, 10_000_000] {
        let b = base();
        let r = boveda(
            &b,
            json!("crear_boveda"),
            con_campos(datos_boveda(), json!({"iteraciones": n})),
        );
        assert_eq!(r.estado, 200, "{n}: {}", r.json);
        assert_eq!(r.json["iteraciones"], n);
    }
}

#[test]
fn crear_boveda_reintento_identico_devuelve_la_guardada_y_distinto_es_existente() {
    let b = base();
    let primera = crear_boveda(&b);
    b.reloj.avanzar(1_000_000);
    let otra = crear_boveda(&b);
    assert_eq!(otra.estado, 200, "{}", otra.json);
    assert_eq!(otra.json, primera.json);
    for cambio in [
        json!({"generacion": OTRA_GEN}),
        json!({"sal": "BBBBBBBBBBBBBBBBBBBBBB"}),
        json!({"iteraciones": 600001}),
        json!({"clave_envuelta": sobre('Z')}),
    ] {
        assert_excepcion(
            &boveda(
                &b,
                json!("crear_boveda"),
                con_campos(datos_boveda(), cambio),
            ),
            "BOVEDA_EXISTENTE",
        );
    }
    assert_eq!(contar(&b, "bovedas"), 1);
}

#[test]
fn generacion_se_valida_antes_que_la_accion() {
    let b = base();
    for datos in [
        json!(null),
        json!([]),
        json!("x"),
        json!(5),
        json!({}),
        json!({"generacion": null}),
        json!({"generacion": 5}),
        json!({"generacion": "x"}),
        json!({"generacion": "{0b000000-0000-4000-8000-000000000001}"}),
        json!({"generacion": ["0b000000-0000-4000-8000-000000000001"]}),
    ] {
        for accion in [
            json!("crear_boveda"),
            json!("restablecer_boveda"),
            json!("otra"),
            json!(null),
        ] {
            assert_excepcion(&boveda(&b, accion, datos.clone()), "BOVEDA_DATOS_INVALIDOS");
        }
    }
    assert_eq!(contar(&b, "bovedas"), 0);
}

#[test]
fn generacion_en_mayusculas_se_normaliza() {
    let b = base();
    let r = boveda(
        &b,
        json!("crear_boveda"),
        con_campos(datos_boveda(), json!({"generacion": GEN.to_uppercase()})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["generacion"], GEN);
}

#[test]
fn boveda_accion_no_admitida() {
    let b = base();
    for a in ["otra", "", "CREAR_BOVEDA", "guardar_nota"] {
        assert_excepcion(&boveda(&b, json!(a), datos_boveda()), "ACCION_NO_ADMITIDA");
    }
    // La acción se comprueba antes que sal, iteraciones y clave.
    assert_excepcion(
        &boveda(&b, json!("otra"), json!({"generacion": GEN})),
        "ACCION_NO_ADMITIDA",
    );
}

#[test]
fn accion_nula_sigue_por_cambiar_clave() {
    // `null not in (...)` es `NULL`: no rechaza la acción y la rama final es `cambiar_clave`.
    let b = base();
    assert_excepcion(
        &boveda(&b, json!(null), json!({"generacion": GEN})),
        "BOVEDA_DATOS_INVALIDOS",
    );
    assert_excepcion(&boveda(&b, json!(null), datos_boveda()), "BOVEDA_CAMBIADA");
    assert_eq!(crear_boveda(&b).estado, 200);
    let r = boveda(
        &b,
        json!(null),
        con_campos(datos_boveda(), json!({"version": 1, "iteraciones": 700000})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["version"], 2);
    assert_eq!(r.json["iteraciones"], 700000);
}

#[test]
fn datos_de_clave_invalidos() {
    let b = base();
    let largo = format!("v1.{}.{}", "i".repeat(16), "B".repeat(181));
    assert_eq!(largo.len(), 201);
    let casos = [
        json!({"sal": "corta"}),
        json!({"sal": "AAAAAAAAAAAAAAAAAAAAAAA"}),
        json!({"sal": "AAAAAAAAAAAAAAAAAAAAA="}),
        json!({"sal": 5}),
        json!({"sal": null}),
        json!({"iteraciones": 99999}),
        json!({"iteraciones": 10000001}),
        json!({"iteraciones": 1000}),
        json!({"iteraciones": 100000000}),
        json!({"iteraciones": "600000"}),
        json!({"iteraciones": null}),
        json!({"iteraciones": -600000}),
        json!({"iteraciones": 600000.5}),
        json!({"iteraciones": true}),
        json!({"clave_envuelta": "x"}),
        json!({"clave_envuelta": 5}),
        json!({"clave_envuelta": null}),
        json!({"clave_envuelta": largo}),
        json!({"clave_envuelta": "v2.iviviviviviviviv.BBBBBBBBBBBBBBBBBBBBBBBB"}),
    ];
    for c in casos {
        for accion in ["crear_boveda", "cambiar_clave"] {
            let datos = con_campos(datos_boveda(), c.clone());
            assert_excepcion(&boveda(&b, json!(accion), datos), "BOVEDA_DATOS_INVALIDOS");
        }
    }
    for campo in ["sal", "iteraciones", "clave_envuelta"] {
        assert_excepcion(
            &boveda(&b, json!("crear_boveda"), sin_campo(datos_boveda(), campo)),
            "BOVEDA_DATOS_INVALIDOS",
        );
    }
    // 200 caracteres exactos sí.
    let limite = format!("v1.{}.{}", "i".repeat(16), "B".repeat(180));
    assert_eq!(limite.len(), 200);
    let r = boveda(
        &b,
        json!("crear_boveda"),
        con_campos(datos_boveda(), json!({"clave_envuelta": limite})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
}

#[test]
fn cambiar_clave_errores_y_exito() {
    let b = base();
    let cambio = |extra: Value| {
        con_campos(
            datos_boveda(),
            con_campos(
                json!({"version": 1, "sal": "CCCCCCCCCCCCCCCCCCCCCC"}),
                extra,
            ),
        )
    };
    // Sin bóveda.
    assert_excepcion(
        &boveda(&b, json!("cambiar_clave"), cambio(json!({}))),
        "BOVEDA_CAMBIADA",
    );
    let creada = crear_boveda(&b);
    b.reloj.avanzar(5_000_000);
    // Otra generación.
    assert_excepcion(
        &boveda(
            &b,
            json!("cambiar_clave"),
            cambio(json!({"generacion": OTRA_GEN})),
        ),
        "BOVEDA_CAMBIADA",
    );
    // Versión: errónea, ausente o nula.
    assert_excepcion(
        &boveda(&b, json!("cambiar_clave"), cambio(json!({"version": 9}))),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &boveda(
            &b,
            json!("cambiar_clave"),
            sin_campo(cambio(json!({})), "version"),
        ),
        "CONFLICTO_VERSION",
    );
    assert_excepcion(
        &boveda(&b, json!("cambiar_clave"), cambio(json!({"version": null}))),
        "CONFLICTO_VERSION",
    );
    // La versión no numérica es un error de tipo de Postgres.
    assert_tipo_pg(
        &boveda(&b, json!("cambiar_clave"), cambio(json!({"version": "x"}))),
        "22P02",
    );
    assert_eq!(filas(&b, "bovedas", "select=*"), vec![creada.json.clone()]);
    // Éxito.
    let r = boveda(
        &b,
        json!("cambiar_clave"),
        cambio(json!({"iteraciones": 700000})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["generacion"], GEN);
    assert_eq!(r.json["version"], 2);
    assert_eq!(r.json["sal"], "CCCCCCCCCCCCCCCCCCCCCC");
    assert_eq!(r.json["iteraciones"], 700000);
    assert_eq!(r.json["creado_en"], creada.json["creado_en"]);
    assert_ne!(r.json["actualizado_en"], creada.json["actualizado_en"]);
    assert_eq!(r.json["actualizado_en"], "2027-01-15T08:00:05+00:00");
    // La versión vieja ya no vale.
    assert_excepcion(
        &boveda(&b, json!("cambiar_clave"), cambio(json!({}))),
        "CONFLICTO_VERSION",
    );
    // La versión como texto numérico vale (`->>` y `::bigint`).
    let r = boveda(&b, json!("cambiar_clave"), cambio(json!({"version": "2"})));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["version"], 3);
}

#[test]
fn restablecer_boveda_errores_y_borrado() {
    let b = base();
    let datos =
        |extra: Value| con_campos(json!({"generacion": GEN, "confirmacion": "BORRAR"}), extra);
    // La confirmación se comprueba antes que la generación.
    for confirmacion in [
        json!("borrar"),
        json!(""),
        json!(null),
        json!(5),
        json!(true),
    ] {
        assert_excepcion(
            &boveda(
                &b,
                json!("restablecer_boveda"),
                datos(json!({"confirmacion": confirmacion})),
            ),
            "CONFIRMACION_REQUERIDA",
        );
    }
    assert_excepcion(
        &boveda(
            &b,
            json!("restablecer_boveda"),
            sin_campo(datos(json!({})), "confirmacion"),
        ),
        "CONFIRMACION_REQUERIDA",
    );
    // Sin bóveda.
    assert_excepcion(
        &boveda(&b, json!("restablecer_boveda"), datos(json!({}))),
        "BOVEDA_CAMBIADA",
    );
    assert_eq!(crear_boveda(&b).estado, 200);
    assert_excepcion(
        &boveda(
            &b,
            json!("restablecer_boveda"),
            datos(json!({"generacion": OTRA_GEN})),
        ),
        "BOVEDA_CAMBIADA",
    );
    // Datos que no se tocan: nota en claro sembrada, y con la bóveda: cifrada y credencial.
    con_nota_en_claro_y_bovedas(&b);
    assert_eq!(
        notas(&b, "guardar_nota", datos_nota_cifrada(2, 'C')).estado,
        200
    );
    assert_eq!(
        credenciales(&b, "guardar_credencial", datos_cred(3)).estado,
        200
    );
    assert_eq!(contar(&b, "notas"), 2);
    assert_eq!(contar(&b, "credenciales"), 1);
    let r = boveda(&b, json!("restablecer_boveda"), datos(json!({})));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json, json!({"restablecida": true, "generacion": GEN}));
    assert_eq!(contar(&b, "bovedas"), 0);
    assert_eq!(contar(&b, "credenciales"), 0);
    // Solo las cifradas se borran; la de texto en claro sembrada se conserva.
    let restantes = filas(&b, "notas", "select=id,cifrado");
    assert_eq!(restantes, vec![json!({"id": uuid(1), "cifrado": null})]);
    // Tras restablecer, ya no hay bóveda y las notas en claro vuelven a aceptarse.
    assert_eq!(notas(&b, "guardar_nota", datos_nota(4)).estado, 200);
    assert_excepcion(
        &boveda(&b, json!("restablecer_boveda"), datos(json!({}))),
        "BOVEDA_CAMBIADA",
    );
}

/// Nota en claro (id 1) sembrada directamente: con bóveda ya creada, la API no la dejaría crear.
fn con_nota_en_claro_y_bovedas(b: &Banco) {
    b.bd.escribir::<_, rusqlite::Error>(|tx| {
        tx.execute(
            "INSERT INTO notas (id, usuario_id, titulo, contenido_md, creado_en, actualizado_en)
             VALUES (?1, ?2, 'Antigua', 'texto', 0, 0)",
            (uuid(1), U),
        )?;
        Ok(())
    })
    .unwrap();
}

// =============================================================================================
// NOTAS en claro
// =============================================================================================

#[test]
fn guardar_nota_en_claro_normaliza_titulo_y_vinculos() {
    let b = base();
    let r = notas(
        &b,
        "guardar_nota",
        json!({"id": uuid(1).to_uppercase(), "titulo": "  Nueva  ", "contenido_md": "\u{FEFF}# Hola\r\n",
            "proyecto_ids": [uuid(P_VIVO), uuid(DESCONOCIDO), uuid(P_VIVO).to_uppercase()],
            "tarea_ids": [uuid(T_VIVA)]}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(1));
    assert_eq!(r.json["usuario_id"], U);
    assert_eq!(r.json["titulo"], "Nueva");
    assert_eq!(r.json["contenido_md"], "\u{FEFF}# Hola\r\n");
    assert!(r.json["cifrado"].is_null() && r.json["boveda_generacion"].is_null());
    assert_eq!(r.json["version"], 1);
    assert_eq!(r.json["creado_en"], AHORA_TS);
    assert_eq!(r.json["creado_en"], r.json["actualizado_en"]);
    // Ordenados por uuid y sin repetidos.
    assert_eq!(
        r.json["proyecto_ids"],
        json!([uuid(P_VIVO), uuid(DESCONOCIDO)])
    );
    assert_eq!(r.json["tarea_ids"], json!([uuid(T_VIVA)]));
    assert_eq!(contar(&b, "nota_proyectos"), 2);
    assert_eq!(contar(&b, "nota_tareas"), 1);
    // Lectura por REST.
    let d = filas(&b, "notas_detalle", "select=*");
    assert_eq!(d, vec![r.json]);
}

#[test]
fn guardar_nota_sin_id_en_la_base_pero_con_id_en_datos_siempre() {
    // El `id` es obligatorio (a diferencia de los descansos): sin él, datos inválidos.
    let b = base();
    assert_excepcion(
        &notas(&b, "guardar_nota", sin_campo(datos_nota(1), "id")),
        "NOTA_DATOS_INVALIDOS",
    );
}

#[test]
fn reintento_identico_devuelve_la_nota_y_cualquier_cambio_es_id_reutilizado() {
    let b = base();
    let datos = con_campos(
        datos_nota(1),
        json!({"titulo": " Nota ", "proyecto_ids": [uuid(P_VIVO)], "tarea_ids": [uuid(T_VIVA)]}),
    );
    let primera = notas(&b, "guardar_nota", datos.clone());
    b.reloj.avanzar(1_000_000);
    let segunda = notas(&b, "guardar_nota", datos.clone());
    assert_eq!(segunda.estado, 200, "{}", segunda.json);
    assert_eq!(segunda.json, primera.json);
    // El orden y los repetidos de los vínculos no cuentan.
    let reordenado = con_campos(
        datos.clone(),
        json!({"proyecto_ids": [uuid(P_VIVO), uuid(P_VIVO)]}),
    );
    assert_eq!(notas(&b, "guardar_nota", reordenado).json, primera.json);
    for cambio in [
        json!({"titulo": "Otra"}),
        json!({"contenido_md": "otro"}),
        json!({"proyecto_ids": []}),
        json!({"proyecto_ids": [uuid(P_VIVO), uuid(DESCONOCIDO)]}),
        json!({"tarea_ids": []}),
        json!({"cifrado": sobre('Z'), "boveda_generacion": GEN}),
    ] {
        let mut d = con_campos(datos.clone(), cambio.clone());
        if cambio.get("cifrado").is_some() {
            d = sin_campo(sin_campo(d, "titulo"), "contenido_md");
        }
        let r = notas(&b, "guardar_nota", d);
        // Con `cifrado` y sin bóveda el error es otro (la generación no vale), no el reintento.
        let esperado = if cambio.get("cifrado").is_some() {
            "BOVEDA_CAMBIADA"
        } else {
            "NOTA_ID_REUTILIZADO"
        };
        assert_excepcion(&r, esperado);
    }
    assert_eq!(filas(&b, "notas", "select=version")[0]["version"], 1);
}

#[test]
fn editar_nota_cambia_contenido_vinculos_y_version() {
    let b = base();
    let primera = notas(
        &b,
        "guardar_nota",
        con_campos(datos_nota(1), json!({"proyecto_ids": [uuid(P_VIVO)]})),
    );
    b.reloj.avanzar(2_000_000);
    let r = notas(
        &b,
        "guardar_nota",
        con_campos(
            datos_nota(1),
            json!({"version": 1, "titulo": "  Dos ", "contenido_md": "", "tarea_ids": [uuid(T_VIVA)]}),
        ),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["version"], 2);
    assert_eq!(r.json["titulo"], "Dos");
    assert_eq!(r.json["contenido_md"], "");
    assert_eq!(r.json["proyecto_ids"], json!([]));
    assert_eq!(r.json["tarea_ids"], json!([uuid(T_VIVA)]));
    assert_eq!(r.json["creado_en"], primera.json["creado_en"]);
    assert_eq!(r.json["actualizado_en"], "2027-01-15T08:00:02+00:00");
    assert_eq!(contar(&b, "nota_proyectos"), 0);
    assert_eq!(contar(&b, "nota_tareas"), 1);
}

#[test]
fn editar_nota_errores_de_version() {
    let b = base();
    // Con `version` y sin fila.
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota(1), json!({"version": 1})),
        ),
        "NOTA_NO_DISPONIBLE",
    );
    assert_eq!(notas(&b, "guardar_nota", datos_nota(1)).estado, 200);
    for v in [json!(9), json!(0), json!(null), json!("9")] {
        assert_excepcion(
            &notas(
                &b,
                "guardar_nota",
                con_campos(datos_nota(1), json!({"version": v})),
            ),
            "CONFLICTO_VERSION",
        );
    }
    assert_tipo_pg(
        &notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota(1), json!({"version": "x"})),
        ),
        "22P02",
    );
    assert_tipo_pg(
        &notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota(1), json!({"version": 1.5})),
        ),
        "22P02",
    );
    assert_eq!(filas(&b, "notas", "select=version")[0]["version"], 1);
}

#[test]
fn eliminar_nota_devuelve_el_detalle_y_borra_los_vinculos() {
    let b = base();
    let creada = notas(
        &b,
        "guardar_nota",
        con_campos(
            datos_nota(1),
            json!({"proyecto_ids": [uuid(P_VIVO)], "tarea_ids": [uuid(T_VIVA)]}),
        ),
    );
    assert_excepcion(
        &notas(&b, "eliminar_nota", json!({"id": uuid(2), "version": 1})),
        "NOTA_NO_DISPONIBLE",
    );
    for v in [json!(2), json!(null)] {
        assert_excepcion(
            &notas(&b, "eliminar_nota", json!({"id": uuid(1), "version": v})),
            "CONFLICTO_VERSION",
        );
    }
    assert_excepcion(
        &notas(&b, "eliminar_nota", json!({"id": uuid(1)})),
        "CONFLICTO_VERSION",
    );
    assert_tipo_pg(
        &notas(&b, "eliminar_nota", json!({"id": uuid(1), "version": "x"})),
        "22P02",
    );
    let r = notas(&b, "eliminar_nota", json!({"id": uuid(1), "version": 1}));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json, creada.json);
    assert_eq!(contar(&b, "notas"), 0);
    assert_eq!(contar(&b, "nota_proyectos"), 0);
    assert_eq!(contar(&b, "nota_tareas"), 0);
}

#[test]
fn nota_datos_invalidos() {
    let b = base();
    let mut casos: Vec<(&str, Value)> = vec![
        ("datos nulos", json!(null)),
        ("datos array", json!([])),
        ("datos texto", json!("x")),
        ("sin id", sin_campo(datos_nota(1), "id")),
        ("id no uuid", con_campos(datos_nota(1), json!({"id": "x"}))),
        ("id numérico", con_campos(datos_nota(1), json!({"id": 5}))),
        ("id nulo", con_campos(datos_nota(1), json!({"id": null}))),
        ("sin proyecto_ids", sin_campo(datos_nota(1), "proyecto_ids")),
        ("sin tarea_ids", sin_campo(datos_nota(1), "tarea_ids")),
        (
            "proyecto_ids nulo",
            con_campos(datos_nota(1), json!({"proyecto_ids": null})),
        ),
        (
            "tarea_ids objeto",
            con_campos(datos_nota(1), json!({"tarea_ids": {}})),
        ),
        (
            "titulo vacío",
            con_campos(datos_nota(1), json!({"titulo": ""})),
        ),
        (
            "titulo solo espacios",
            con_campos(datos_nota(1), json!({"titulo": "   "})),
        ),
        (
            "titulo largo",
            con_campos(datos_nota(1), json!({"titulo": "x".repeat(201)})),
        ),
        (
            "titulo numérico",
            con_campos(datos_nota(1), json!({"titulo": 5})),
        ),
        (
            "titulo nulo",
            con_campos(datos_nota(1), json!({"titulo": null})),
        ),
        ("sin titulo", sin_campo(datos_nota(1), "titulo")),
        (
            "contenido nulo",
            con_campos(datos_nota(1), json!({"contenido_md": null})),
        ),
        (
            "contenido numérico",
            con_campos(datos_nota(1), json!({"contenido_md": 5})),
        ),
        ("sin contenido", sin_campo(datos_nota(1), "contenido_md")),
        (
            "vínculo no uuid",
            con_campos(datos_nota(1), json!({"tarea_ids": ["no-uuid"]})),
        ),
        (
            "vínculo nulo",
            con_campos(datos_nota(1), json!({"tarea_ids": [null]})),
        ),
        (
            "vínculo numérico",
            con_campos(datos_nota(1), json!({"proyecto_ids": [5]})),
        ),
        (
            "vínculo anidado",
            con_campos(datos_nota(1), json!({"proyecto_ids": [[uuid(1)]]})),
        ),
    ];
    casos.push((
        "acción desconocida con id inválido",
        con_campos(datos_nota(1), json!({"id": "x"})),
    ));
    for (nombre, datos) in &casos {
        let r = notas(&b, "guardar_nota", datos.clone());
        assert_eq!(
            r.json["message"], "NOTA_DATOS_INVALIDOS",
            "{nombre}: {}",
            r.json
        );
        assert_eq!(r.estado, 400, "{nombre}");
    }
    // `eliminar_nota` solo exige un objeto con `id` uuid.
    for datos in [
        json!(null),
        json!([]),
        json!("x"),
        sin_campo(datos_nota(1), "id"),
        con_campos(datos_nota(1), json!({"id": "x"})),
        con_campos(datos_nota(1), json!({"id": 5})),
    ] {
        assert_excepcion(&notas(&b, "eliminar_nota", datos), "NOTA_DATOS_INVALIDOS");
    }
    // La acción se comprueba después del id.
    assert_excepcion(
        &notas(
            &b,
            "inventada",
            con_campos(datos_nota(1), json!({"id": "x"})),
        ),
        "NOTA_DATOS_INVALIDOS",
    );
    assert_excepcion(
        &rpc(&b, "chambapp_notas", json!(null), json!({"id": "x"})),
        "NOTA_DATOS_INVALIDOS",
    );
    assert_eq!(contar(&b, "notas"), 0);
}

#[test]
fn nota_accion_no_admitida() {
    let b = base();
    for a in ["inventada", "", "GUARDAR_NOTA", "guardar_notas_tarea"] {
        assert_excepcion(&notas(&b, a, datos_nota(1)), "ACCION_NO_ADMITIDA");
    }
    assert_excepcion(
        &rpc(&b, "chambapp_notas", json!(null), datos_nota(1)),
        "ACCION_NO_ADMITIDA",
    );
    assert_eq!(contar(&b, "notas"), 0);
}

#[test]
fn nota_limites_de_tamano_y_de_titulo() {
    let b = base();
    // Título: 200 caracteres (no bytes) bien; los espacios de los extremos no cuentan.
    let titulo = "📝".repeat(200);
    let r = notas(
        &b,
        "guardar_nota",
        con_campos(datos_nota(1), json!({"titulo": titulo})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    let r = notas(
        &b,
        "guardar_nota",
        con_campos(
            datos_nota(2),
            json!({"titulo": format!("  {}  ", "x".repeat(200))}),
        ),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["titulo"].as_str().unwrap().len(), 200);
    // Contenido: 1_000_000 octetos bien, 1_000_001 no; se cuentan bytes UTF-8.
    let exacto = "é".repeat(500_000);
    let r = notas(
        &b,
        "guardar_nota",
        con_campos(datos_nota(3), json!({"contenido_md": exacto})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    for grande in ["é".repeat(500_001), "a".repeat(1_000_001)] {
        assert_excepcion(
            &notas(
                &b,
                "guardar_nota",
                con_campos(datos_nota(4), json!({"contenido_md": grande})),
            ),
            "NOTA_DEMASIADO_GRANDE",
        );
    }
    assert_eq!(contar(&b, "notas"), 3);
}

#[test]
fn nota_vinculos_maximo_100() {
    let b = base();
    let cien: Vec<String> = (0..100).map(|_| uuid(P_VIVO)).collect();
    let r = notas(
        &b,
        "guardar_nota",
        con_campos(datos_nota(1), json!({"proyecto_ids": cien})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["proyecto_ids"], json!([uuid(P_VIVO)]));
    let ciento_uno: Vec<String> = (0..101).map(|_| uuid(P_VIVO)).collect();
    for campo in ["proyecto_ids", "tarea_ids"] {
        assert_excepcion(
            &notas(
                &b,
                "guardar_nota",
                con_campos(datos_nota(2), json!({ campo: ciento_uno.clone() })),
            ),
            "NOTA_DEMASIADOS_VINCULOS",
        );
    }
    // Los vínculos de más pesan antes que los uuid inválidos.
    let mezcla: Vec<Value> = std::iter::repeat_n(json!("x"), 101).collect();
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota(2), json!({"tarea_ids": mezcla})),
        ),
        "NOTA_DEMASIADOS_VINCULOS",
    );
}

#[test]
fn nota_vinculos_a_registros_no_disponibles() {
    let b = base();
    sembrar_ajeno(&b, 50, 51);
    let existente = notas(&b, "guardar_nota", datos_nota(1));
    for (campo, id, codigo) in [
        ("proyecto_ids", P_BORRADO, "PROYECTO_NO_DISPONIBLE"),
        ("proyecto_ids", 50, "PROYECTO_NO_DISPONIBLE"),
        ("tarea_ids", T_BORRADA, "TAREA_NO_DISPONIBLE"),
        ("tarea_ids", T_BAJO_BORRADO, "TAREA_NO_DISPONIBLE"),
        ("tarea_ids", 51, "TAREA_NO_DISPONIBLE"),
    ] {
        // Creación y edición se rechazan y no dejan nada a medias.
        assert_excepcion(
            &notas(
                &b,
                "guardar_nota",
                con_campos(datos_nota(2), json!({ campo: [uuid(id)] })),
            ),
            codigo,
        );
        assert_excepcion(
            &notas(
                &b,
                "guardar_nota",
                con_campos(
                    datos_nota(1),
                    json!({"version": 1, "titulo": "Cambio", campo: [uuid(id)]}),
                ),
            ),
            codigo,
        );
    }
    assert_eq!(contar(&b, "notas"), 1);
    assert_eq!(contar(&b, "nota_proyectos"), 0);
    assert_eq!(filas(&b, "notas_detalle", "select=*"), vec![existente.json]);
    // El proyecto se comprueba antes que la tarea.
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(
                datos_nota(2),
                json!({"proyecto_ids": [uuid(P_BORRADO)], "tarea_ids": [uuid(T_BORRADA)]}),
            ),
        ),
        "PROYECTO_NO_DISPONIBLE",
    );
    // Un id que la nube no conoce se admite (vive en el navegador).
    let r = notas(
        &b,
        "guardar_nota",
        con_campos(
            datos_nota(3),
            json!({"proyecto_ids": [uuid(DESCONOCIDO)], "tarea_ids": [uuid(DESCONOCIDO + 1)]}),
        ),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["proyecto_ids"], json!([uuid(DESCONOCIDO)]));
    assert_eq!(r.json["tarea_ids"], json!([uuid(DESCONOCIDO + 1)]));
}

#[test]
fn nota_enlaces_ocultos_al_borrar_el_proyecto_y_se_conserva_el_texto() {
    let b = base();
    let n = notas(
        &b,
        "guardar_nota",
        con_campos(
            datos_nota(1),
            json!({"proyecto_ids": [uuid(P_VIVO)], "tarea_ids": [uuid(T_VIVA)]}),
        ),
    );
    assert_eq!(n.json["proyecto_ids"], json!([uuid(P_VIVO)]));
    let p = filas(
        &b,
        "proyectos",
        &format!("select=version&id=eq.{}", uuid(P_VIVO)),
    );
    let r = operar(
        &b,
        "eliminar_proyecto",
        json!({"id": uuid(P_VIVO), "version": p[0]["version"], "confirmar_cascada": true}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    let d = filas(&b, "notas_detalle", "select=*");
    assert_eq!(d[0]["contenido_md"], "Texto");
    assert_eq!(d[0]["proyecto_ids"], json!([]));
    assert_eq!(d[0]["tarea_ids"], json!([]));
    // Reintentar la misma petición ya ve los vínculos ocultos: no es idéntica.
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(
                datos_nota(1),
                json!({"proyecto_ids": [uuid(P_VIVO)], "tarea_ids": [uuid(T_VIVA)]}),
            ),
        ),
        "NOTA_ID_REUTILIZADO",
    );
    // La edición con vínculos al proyecto borrado se rechaza.
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(
                datos_nota(1),
                json!({"version": 1, "proyecto_ids": [uuid(P_VIVO)]}),
            ),
        ),
        "PROYECTO_NO_DISPONIBLE",
    );
}

#[test]
fn notas_de_otra_cuenta_no_se_tocan() {
    let b = base();
    sembrar_ajeno(&b, 50, 51);
    b.bd.escribir::<_, rusqlite::Error>(|tx| {
        tx.execute(
            "INSERT INTO notas (id, usuario_id, titulo, contenido_md, creado_en, actualizado_en)
             VALUES (?1, ?2, 'Ajena', '', 0, 0)",
            (uuid(70), OTRO),
        )?;
        Ok(())
    })
    .unwrap();
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota(70), json!({"version": 1})),
        ),
        "NOTA_NO_DISPONIBLE",
    );
    assert_excepcion(
        &notas(&b, "eliminar_nota", json!({"id": uuid(70), "version": 1})),
        "NOTA_NO_DISPONIBLE",
    );
    // Crear con el id de una nota ajena choca con la clave primaria (23505), como Postgres.
    let r = notas(&b, "guardar_nota", datos_nota(70));
    assert_restriccion(&r, 409, "23505", "notas_pkey");
    assert_eq!(contar(&b, "notas"), 1);
}

// =============================================================================================
// NOTAS cifradas y bóveda
// =============================================================================================

#[test]
fn con_boveda_las_notas_en_claro_se_rechazan() {
    let b = con_boveda();
    assert_excepcion(
        &notas(&b, "guardar_nota", datos_nota(1)),
        "NOTA_DEBE_CIFRARSE",
    );
    // Los datos inválidos pesan antes que la regla de la bóveda.
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota(1), json!({"titulo": ""})),
        ),
        "NOTA_DATOS_INVALIDOS",
    );
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(
                datos_nota(1),
                json!({"contenido_md": "a".repeat(1_000_001)}),
            ),
        ),
        "NOTA_DEMASIADO_GRANDE",
    );
    assert_eq!(contar(&b, "notas"), 0);
}

#[test]
fn nota_cifrada_se_guarda_con_titulo_y_contenido_vacios() {
    let b = con_boveda();
    let r = notas(&b, "guardar_nota", datos_nota_cifrada(1, 'C'));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["titulo"], "");
    assert_eq!(r.json["contenido_md"], "");
    assert_eq!(r.json["cifrado"], sobre('C'));
    assert_eq!(r.json["boveda_generacion"], GEN);
    assert_eq!(r.json["version"], 1);
    // Reintento idéntico; distinto cifrado, id reutilizado.
    assert_eq!(
        notas(&b, "guardar_nota", datos_nota_cifrada(1, 'C')).json,
        r.json
    );
    assert_excepcion(
        &notas(&b, "guardar_nota", datos_nota_cifrada(1, 'D')),
        "NOTA_ID_REUTILIZADO",
    );
    // Una petición en claro con el mismo id tampoco es un reintento.
    assert_excepcion(
        &notas(&b, "guardar_nota", datos_nota(1)),
        "NOTA_DEBE_CIFRARSE",
    );
    // Editar la cifrada.
    let e = notas(
        &b,
        "guardar_nota",
        con_campos(
            datos_nota_cifrada(1, 'E'),
            json!({"version": 1, "proyecto_ids": [uuid(P_VIVO)]}),
        ),
    );
    assert_eq!(e.estado, 200, "{}", e.json);
    assert_eq!(e.json["version"], 2);
    assert_eq!(e.json["cifrado"], sobre('E'));
    assert_eq!(e.json["proyecto_ids"], json!([uuid(P_VIVO)]));
}

#[test]
fn nota_cifrada_validaciones() {
    let b = con_boveda();
    for (nombre, extra, codigo) in [
        ("con titulo", json!({"titulo": "x"}), "NOTA_DATOS_INVALIDOS"),
        (
            "con titulo nulo",
            json!({"titulo": null}),
            "NOTA_DATOS_INVALIDOS",
        ),
        (
            "con contenido",
            json!({"contenido_md": ""}),
            "NOTA_DATOS_INVALIDOS",
        ),
        (
            "generación no uuid",
            json!({"boveda_generacion": "x"}),
            "NOTA_DATOS_INVALIDOS",
        ),
        (
            "generación nula",
            json!({"boveda_generacion": null}),
            "NOTA_DATOS_INVALIDOS",
        ),
        (
            "cifrado nulo",
            json!({"cifrado": null}),
            "NOTA_DATOS_INVALIDOS",
        ),
        (
            "cifrado numérico",
            json!({"cifrado": 5}),
            "NOTA_DATOS_INVALIDOS",
        ),
        (
            "cifrado malformado",
            json!({"cifrado": "x"}),
            "NOTA_DATOS_INVALIDOS",
        ),
        (
            "cifrado sin base64url",
            json!({"cifrado": "v1.iviviviviviviviv.AAAAAAAAAAAAAAAAAAAAA+"}),
            "NOTA_DATOS_INVALIDOS",
        ),
        (
            "cifrado corto",
            json!({"cifrado": "v1.iviviviviviviviv.AAAAAAAAAAAAAAAAAAAAA"}),
            "NOTA_DATOS_INVALIDOS",
        ),
        (
            "generación distinta",
            json!({"boveda_generacion": OTRA_GEN}),
            "BOVEDA_CAMBIADA",
        ),
        (
            "demasiado grande",
            json!({"cifrado": sobre_largo(1_400_001)}),
            "NOTA_DEMASIADO_GRANDE",
        ),
    ] {
        let r = notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota_cifrada(1, 'C'), extra),
        );
        assert_eq!(r.json["message"], codigo, "{nombre}: {}", r.json);
        assert_eq!(r.estado, 400, "{nombre}");
    }
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            sin_campo(datos_nota_cifrada(1, 'C'), "boveda_generacion"),
        ),
        "NOTA_DATOS_INVALIDOS",
    );
    // Los vínculos mal formados se comprueban igual en la rama cifrada.
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota_cifrada(1, 'C'), json!({"tarea_ids": ["x"]})),
        ),
        "NOTA_DATOS_INVALIDOS",
    );
    // Exactamente 1_400_000 octetos entra.
    let r = notas(
        &b,
        "guardar_nota",
        con_campos(
            datos_nota_cifrada(2, 'C'),
            json!({"cifrado": sobre_largo(1_400_000)}),
        ),
    );
    assert_eq!(r.estado, 200);
    assert_eq!(contar(&b, "notas"), 1);
}

#[test]
fn nota_cifrada_sin_boveda_es_boveda_cambiada() {
    let b = base();
    assert_excepcion(
        &notas(&b, "guardar_nota", datos_nota_cifrada(1, 'C')),
        "BOVEDA_CAMBIADA",
    );
}

#[test]
fn migrar_nota_en_claro_a_cifrada_conserva_vinculos_y_sube_version() {
    let b = base();
    let claro = notas(
        &b,
        "guardar_nota",
        con_campos(datos_nota(1), json!({"proyecto_ids": [uuid(P_VIVO)]})),
    );
    assert_eq!(crear_boveda(&b).estado, 200);
    // Con bóveda, una edición en claro ya no se acepta.
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota(1), json!({"version": 1})),
        ),
        "NOTA_DEBE_CIFRARSE",
    );
    let r = notas(
        &b,
        "guardar_nota",
        con_campos(
            datos_nota_cifrada(1, 'M'),
            json!({"version": 1, "proyecto_ids": [uuid(P_VIVO)]}),
        ),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["titulo"], "");
    assert_eq!(r.json["version"], 2);
    assert_eq!(r.json["creado_en"], claro.json["creado_en"]);
    assert_eq!(r.json["proyecto_ids"], json!([uuid(P_VIVO)]));
}

#[test]
fn notas_en_claro_preexistentes_conviven_con_la_boveda_hasta_editarlas() {
    // `notas_cifrado_obligatorio` es de solo escritura: una nota en claro con bóveda se lee y
    // se conserva (así quedan tras importar una copia); solo escribirla de nuevo se rechaza.
    let b = con_boveda();
    con_nota_en_claro_y_bovedas(&b);
    let d = filas(&b, "notas_detalle", "select=id,titulo,cifrado");
    assert_eq!(
        d,
        vec![json!({"id": uuid(1), "titulo": "Antigua", "cifrado": null})]
    );
    assert_excepcion(
        &notas(
            &b,
            "guardar_nota",
            con_campos(datos_nota(1), json!({"version": 1})),
        ),
        "NOTA_DEBE_CIFRARSE",
    );
    // Eliminar sí se puede.
    let r = notas(&b, "eliminar_nota", json!({"id": uuid(1), "version": 1}));
    assert_eq!(r.estado, 200, "{}", r.json);
}

type CtxRepo<'a> = chambapp_core::marco::Ctx<'a>;

fn insertar_nota(
    b: &Banco,
    titulo: &str,
    cifrado: Option<&str>,
    boveda: Option<&str>,
) -> Result<Value, chambapp_core::rpc::ErrorRpc> {
    let generacion = b.bd.copia_estado().unwrap().generacion;
    b.bd.escribir_rpc(Some(&generacion), |ctx: &CtxRepo<'_>| {
        let mut f: Fila = repo_notas::nueva(ctx);
        f.set("id", Valor::texto(&uuid(80)));
        f.set("titulo", Valor::texto(titulo));
        f.set("cifrado", Valor::texto_opt(cifrado.map(str::to_owned)));
        f.set(
            "boveda_generacion",
            Valor::texto_opt(boveda.map(str::to_owned)),
        );
        repo_notas::insertar(ctx, f).map(|f| f.a_json())
    })
}

#[test]
fn trigger_notas_cifrado_obligatorio_en_el_repositorio() {
    // El trigger de Docker se ejecuta en cualquier INSERT/UPDATE de `notas`; en Rust, en
    // `repo::notas::insertar/actualizar`.
    let b = con_boveda();
    let e = insertar_nota(&b, "Directa", None, None).unwrap_err();
    assert!(e.es_excepcion("NOTA_DEBE_CIFRARSE"), "{e}");
    let e = insertar_nota(&b, "", Some(&sobre('Q')), Some(OTRA_GEN)).unwrap_err();
    assert!(e.es_excepcion("BOVEDA_CAMBIADA"), "{e}");
    let e = insertar_nota(&b, "", Some(&sobre('Q')), None).unwrap_err();
    assert!(e.es_excepcion("BOVEDA_CAMBIADA"), "{e}");
    let ok = insertar_nota(&b, "", Some(&sobre('Q')), Some(GEN)).unwrap();
    assert_eq!(ok["version"], 1);
    // Sin bóveda, la en claro pasa y una cifrada con generación cualquiera falla.
    let b2 = base();
    let ok = insertar_nota(&b2, "Directa", None, None).unwrap();
    assert_eq!(ok["titulo"], "Directa");
    let e = insertar_nota(&b2, "", Some(&sobre('Q')), Some(GEN)).unwrap_err();
    assert!(e.es_excepcion("BOVEDA_CAMBIADA"), "{e}");
}

#[test]
fn checks_de_notas_con_nombre_de_postgres() {
    let b = base();
    let intentar = |f: fn(&mut Fila)| {
        let g = b.bd.copia_estado().unwrap().generacion;
        b.bd.escribir_rpc(Some(&g), |ctx| {
            let mut fila = repo_notas::nueva(ctx);
            fila.set("id", Valor::texto(&uuid(81)));
            fila.set("titulo", Valor::texto("T"));
            f(&mut fila);
            repo_notas::insertar(ctx, fila).map(|f| f.a_json())
        })
        .unwrap_err()
    };
    let e = intentar(|f| f.set("titulo", Valor::texto("   ")));
    assert_eq!(e.code(), "23514");
    assert!(e.mensaje().contains("\"notas_contenido_o_cifrado\""), "{e}");
    let e = intentar(|f| f.set("contenido_md", Valor::Texto("a".repeat(1_000_001))));
    assert!(e.mensaje().contains("\"notas_contenido_md_check\""), "{e}");
    let e = intentar(|f| f.set("cifrado", Valor::texto("x")));
    assert!(e.mensaje().contains("\"notas_contenido_o_cifrado\""), "{e}");
    let e = intentar(|f| f.set("titulo", Valor::Nulo));
    assert_eq!(e.code(), "23502");
}

#[test]
fn enlace_propio_en_el_repositorio() {
    let b = base();
    sembrar_ajeno(&b, 50, 51);
    let g = b.bd.copia_estado().unwrap().generacion;
    let r = b.bd.escribir_rpc(Some(&g), |ctx| {
        repo_notas::reemplazar_enlaces(ctx, &uuid(1), U, &[uuid(50)], &[])
    });
    assert!(r.unwrap_err().es_excepcion("ENLACE_AJENO"));
    let r = b.bd.escribir_rpc(Some(&g), |ctx| {
        repo_notas::reemplazar_enlaces(ctx, &uuid(1), U, &[], &[uuid(51)])
    });
    assert!(r.unwrap_err().es_excepcion("ENLACE_AJENO"));
}

// =============================================================================================
// NOTAS DE TAREA
// =============================================================================================

fn nota_t(id: &str, texto: &str) -> Value {
    json!({"id": id, "texto": texto, "creado_en": "2026-06-03T08:00:00.000Z"})
}

fn datos_nt(notas: Value) -> Value {
    json!({"id": uuid(T_VIVA), "version": 1, "notas": notas})
}

#[test]
fn guardar_notas_tarea_reemplaza_la_lista_y_sube_la_version() {
    let b = base();
    b.reloj.avanzar(3_000_000);
    let lista = json!([
        {"id": "a", "texto": "Hacer", "creado_en": "2026-06-03T08:00:00.000Z", "hecha": true},
        {"id": "b", "texto": "é".repeat(4000), "creado_en": "x", "otro": [1, 2]},
        nota_t("c", "Tercera"),
    ]);
    let r = notas_tarea(&b, "guardar_notas_tarea", datos_nt(lista.clone()));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(T_VIVA));
    assert_eq!(r.json["version"], 2);
    assert_eq!(r.json["notas_temporales"], lista);
    assert_eq!(r.json["actualizado_en"], "2027-01-15T08:00:03+00:00");
    assert_eq!(r.json["titulo"], "Viva");
    let leida = filas(
        &b,
        "tareas",
        &format!("select=notas_temporales,version&id=eq.{}", uuid(T_VIVA)),
    );
    assert_eq!(leida[0]["notas_temporales"], lista);
    // Vaciar la lista.
    let r = notas_tarea(
        &b,
        "guardar_notas_tarea",
        con_campos(datos_nt(json!([])), json!({"version": 2})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["notas_temporales"], json!([]));
    assert_eq!(r.json["version"], 3);
}

#[test]
fn notas_tarea_limite_200() {
    let b = base();
    let doscientas: Vec<Value> = (0..200).map(|i| nota_t(&i.to_string(), "x")).collect();
    let r = notas_tarea(&b, "guardar_notas_tarea", datos_nt(json!(doscientas)));
    assert_eq!(r.estado, 200, "{}", r.json);
    let doscientas_una: Vec<Value> = (0..201).map(|i| nota_t(&i.to_string(), "x")).collect();
    assert_excepcion(
        &notas_tarea(
            &b,
            "guardar_notas_tarea",
            con_campos(datos_nt(json!(doscientas_una)), json!({"version": 2})),
        ),
        "DATOS_INVALIDOS",
    );
}

#[test]
fn notas_tarea_datos_invalidos() {
    let b = base();
    let sin_notas = sin_campo(datos_nt(json!([])), "notas");
    let con_hecha =
        |h: Value| datos_nt(json!([{"id": "a", "texto": "x", "creado_en": "t", "hecha": h}]));
    let casos: Vec<(&str, Value)> = vec![
        ("datos nulos", json!(null)),
        ("datos array", json!([])),
        ("datos texto", json!("x")),
        ("sin notas", sin_notas),
        ("notas nulo", datos_nt(json!(null))),
        ("notas objeto", datos_nt(json!({}))),
        ("notas texto", datos_nt(json!("x"))),
        ("elemento no objeto", datos_nt(json!(["x"]))),
        ("elemento nulo", datos_nt(json!([null]))),
        ("elemento array", datos_nt(json!([[]]))),
        (
            "sin id",
            datos_nt(json!([{"texto": "x", "creado_en": "t"}])),
        ),
        (
            "id numérico",
            datos_nt(json!([{"id": 1, "texto": "x", "creado_en": "t"}])),
        ),
        (
            "sin texto",
            datos_nt(json!([{"id": "a", "creado_en": "t"}])),
        ),
        ("texto vacío", datos_nt(json!([nota_t("a", "")]))),
        (
            "texto largo",
            datos_nt(json!([nota_t("a", &"x".repeat(4001))])),
        ),
        (
            "texto numérico",
            datos_nt(json!([{"id": "a", "texto": 5, "creado_en": "t"}])),
        ),
        (
            "sin creado_en",
            datos_nt(json!([{"id": "a", "texto": "x"}])),
        ),
        (
            "creado_en numérico",
            datos_nt(json!([{"id": "a", "texto": "x", "creado_en": 5}])),
        ),
        ("hecha nulo", con_hecha(json!(null))),
        ("hecha texto", con_hecha(json!("si"))),
        ("hecha numérico", con_hecha(json!(1))),
    ];
    for (nombre, datos) in casos {
        let r = notas_tarea(&b, "guardar_notas_tarea", datos);
        assert_eq!(r.json["message"], "DATOS_INVALIDOS", "{nombre}: {}", r.json);
        assert_eq!(r.estado, 400, "{nombre}");
    }
    // `hecha: false` sí.
    let ok = notas_tarea(&b, "guardar_notas_tarea", con_hecha(json!(false)));
    assert_eq!(ok.estado, 200, "{}", ok.json);
    assert_eq!(
        filas(
            &b,
            "tareas",
            &format!("select=version&id=eq.{}", uuid(T_VIVA))
        )[0]["version"],
        2
    );
}

#[test]
fn notas_tarea_accion_se_comprueba_antes_que_los_datos() {
    let b = base();
    for a in ["inventada", "", "guardar_nota"] {
        assert_excepcion(&notas_tarea(&b, a, json!(null)), "ACCION_NO_ADMITIDA");
        assert_excepcion(
            &notas_tarea(&b, a, datos_nt(json!([]))),
            "ACCION_NO_ADMITIDA",
        );
    }
    assert_excepcion(
        &rpc(&b, "chambapp_notas_tarea", json!(null), datos_nt(json!([]))),
        "ACCION_NO_ADMITIDA",
    );
}

#[test]
fn notas_tarea_tarea_version_y_tipos() {
    let b = base();
    sembrar_ajeno(&b, 50, 51);
    let con = |extra: Value| con_campos(datos_nt(json!([])), extra);
    // Tarea no disponible: desconocida, eliminada, de un proyecto borrado, de otra cuenta.
    for id in [
        json!(null),
        json!(uuid(DESCONOCIDO)),
        json!(uuid(T_BORRADA)),
        json!(uuid(T_BAJO_BORRADO)),
        json!(uuid(51)),
    ] {
        assert_excepcion(
            &notas_tarea(&b, "guardar_notas_tarea", con(json!({"id": id}))),
            "TAREA_NO_DISPONIBLE",
        );
    }
    assert_excepcion(
        &notas_tarea(
            &b,
            "guardar_notas_tarea",
            sin_campo(datos_nt(json!([])), "id"),
        ),
        "TAREA_NO_DISPONIBLE",
    );
    // `id` y `version` se convierten con `::uuid` y `::bigint`.
    for extra in [
        json!({"id": "x"}),
        json!({"id": 5}),
        json!({"version": "x"}),
    ] {
        assert_tipo_pg(&notas_tarea(&b, "guardar_notas_tarea", con(extra)), "22P02");
    }
    for v in [json!(9), json!(null)] {
        assert_excepcion(
            &notas_tarea(&b, "guardar_notas_tarea", con(json!({"version": v}))),
            "CONFLICTO_VERSION",
        );
    }
    assert_excepcion(
        &notas_tarea(
            &b,
            "guardar_notas_tarea",
            sin_campo(datos_nt(json!([])), "version"),
        ),
        "CONFLICTO_VERSION",
    );
    // Los datos inválidos pesan antes que la tarea.
    assert_excepcion(
        &notas_tarea(
            &b,
            "guardar_notas_tarea",
            json!({"id": uuid(DESCONOCIDO), "notas": "x"}),
        ),
        "DATOS_INVALIDOS",
    );
    assert_eq!(
        filas(
            &b,
            "tareas",
            &format!("select=version&id=eq.{}", uuid(T_VIVA))
        )[0]["version"],
        1
    );
}

// =============================================================================================
// CREDENCIALES
// =============================================================================================

#[test]
fn guardar_credencial_crea_edita_y_reintenta() {
    let b = con_boveda();
    let r = credenciales(&b, "guardar_credencial", datos_cred(1));
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(
        r.json,
        json!({"id": uuid(1), "usuario_id": U, "proyecto_id": uuid(P_VIVO), "boveda_generacion": GEN,
            "cifrado": sobre('C'), "creado_en": AHORA_TS, "actualizado_en": AHORA_TS, "version": 1})
    );
    // Reintento sin `version`: idéntico devuelve la fila; otro cifrado o proyecto, ID_REUTILIZADO.
    b.reloj.avanzar(1_000_000);
    assert_eq!(
        credenciales(&b, "guardar_credencial", datos_cred(1)).json,
        r.json
    );
    assert_excepcion(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(datos_cred(1), json!({"cifrado": sobre('D')})),
        ),
        "CREDENCIAL_ID_REUTILIZADO",
    );
    assert_excepcion(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(datos_cred(1), json!({"proyecto_id": uuid(DESCONOCIDO)})),
        ),
        "CREDENCIAL_ID_REUTILIZADO",
    );
    // Editar.
    let e = credenciales(
        &b,
        "guardar_credencial",
        con_campos(datos_cred(1), json!({"version": 1, "cifrado": sobre('E')})),
    );
    assert_eq!(e.estado, 200, "{}", e.json);
    assert_eq!(e.json["version"], 2);
    assert_eq!(e.json["cifrado"], sobre('E'));
    assert_eq!(e.json["creado_en"], AHORA_TS);
    assert_eq!(e.json["actualizado_en"], "2027-01-15T08:00:01+00:00");
    // Mover a otro proyecto desconocido, con la versión como texto.
    let e = credenciales(
        &b,
        "guardar_credencial",
        con_campos(
            datos_cred(1),
            json!({"version": "2", "proyecto_id": uuid(DESCONOCIDO)}),
        ),
    );
    assert_eq!(e.json["proyecto_id"], uuid(DESCONOCIDO), "{}", e.json);
    assert_eq!(e.json["version"], 3);
    assert_eq!(filas(&b, "credenciales", "select=*"), vec![e.json]);
}

#[test]
fn credencial_errores_de_version_y_existencia() {
    let b = con_boveda();
    assert_excepcion(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(datos_cred(5), json!({"version": 1})),
        ),
        "CREDENCIAL_NO_DISPONIBLE",
    );
    assert_eq!(
        credenciales(&b, "guardar_credencial", datos_cred(1)).estado,
        200
    );
    for v in [json!(9), json!(null)] {
        assert_excepcion(
            &credenciales(
                &b,
                "guardar_credencial",
                con_campos(datos_cred(1), json!({"version": v})),
            ),
            "CONFLICTO_VERSION",
        );
    }
    assert_tipo_pg(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(datos_cred(1), json!({"version": "x"})),
        ),
        "22P02",
    );
    // Eliminar.
    assert_excepcion(
        &credenciales(
            &b,
            "eliminar_credencial",
            json!({"id": uuid(6), "version": 1}),
        ),
        "CREDENCIAL_NO_DISPONIBLE",
    );
    for datos in [
        json!({"id": uuid(1), "version": 9}),
        json!({"id": uuid(1)}),
        json!({"id": uuid(1), "version": null}),
    ] {
        assert_excepcion(
            &credenciales(&b, "eliminar_credencial", datos),
            "CONFLICTO_VERSION",
        );
    }
    assert_tipo_pg(
        &credenciales(
            &b,
            "eliminar_credencial",
            json!({"id": uuid(1), "version": "x"}),
        ),
        "22P02",
    );
    let r = credenciales(
        &b,
        "eliminar_credencial",
        json!({"id": uuid(1), "version": 1}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_eq!(r.json["id"], uuid(1));
    assert_eq!(r.json["version"], 1);
    assert_eq!(contar(&b, "credenciales"), 0);
}

#[test]
fn credencial_datos_invalidos_y_accion() {
    let b = con_boveda();
    for (nombre, datos) in [
        ("nulos", json!(null)),
        ("array", json!([])),
        ("texto", json!("x")),
        ("sin id", sin_campo(datos_cred(1), "id")),
        ("id no uuid", con_campos(datos_cred(1), json!({"id": "x"}))),
        ("id numérico", con_campos(datos_cred(1), json!({"id": 5}))),
        (
            "proyecto no uuid",
            con_campos(datos_cred(1), json!({"proyecto_id": "x"})),
        ),
        ("sin proyecto", sin_campo(datos_cred(1), "proyecto_id")),
        (
            "proyecto nulo",
            con_campos(datos_cred(1), json!({"proyecto_id": null})),
        ),
        (
            "generación no uuid",
            con_campos(datos_cred(1), json!({"boveda_generacion": "x"})),
        ),
        (
            "sin generación",
            sin_campo(datos_cred(1), "boveda_generacion"),
        ),
        ("sin cifrado", sin_campo(datos_cred(1), "cifrado")),
        (
            "cifrado nulo",
            con_campos(datos_cred(1), json!({"cifrado": null})),
        ),
        (
            "cifrado numérico",
            con_campos(datos_cred(1), json!({"cifrado": 5})),
        ),
        (
            "cifrado malformado",
            con_campos(datos_cred(1), json!({"cifrado": "x"})),
        ),
        (
            "cifrado con relleno",
            con_campos(
                datos_cred(1),
                json!({"cifrado": "v1.iviviviviviviviv.AAAAAAAAAAAAAAAAAAAAAA=="}),
            ),
        ),
    ] {
        let r = credenciales(&b, "guardar_credencial", datos);
        assert_eq!(
            r.json["message"], "CREDENCIAL_DATOS_INVALIDOS",
            "{nombre}: {}",
            r.json
        );
        assert_eq!(r.estado, 400, "{nombre}");
    }
    for datos in [json!(null), json!([]), sin_campo(datos_cred(1), "id")] {
        assert_excepcion(
            &credenciales(&b, "eliminar_credencial", datos),
            "CREDENCIAL_DATOS_INVALIDOS",
        );
    }
    // La acción se comprueba después del id.
    assert_excepcion(
        &credenciales(&b, "otra", json!({"id": "x"})),
        "CREDENCIAL_DATOS_INVALIDOS",
    );
    for a in ["otra", "", "GUARDAR_CREDENCIAL"] {
        assert_excepcion(&credenciales(&b, a, datos_cred(1)), "ACCION_NO_ADMITIDA");
    }
    assert_excepcion(
        &rpc(&b, "chambapp_credenciales", json!(null), datos_cred(1)),
        "ACCION_NO_ADMITIDA",
    );
    assert_eq!(contar(&b, "credenciales"), 0);
}

#[test]
fn credencial_limite_de_tamano() {
    let b = con_boveda();
    let r = credenciales(
        &b,
        "guardar_credencial",
        con_campos(datos_cred(1), json!({"cifrado": sobre_largo(262_144)})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    assert_excepcion(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(datos_cred(2), json!({"cifrado": sobre_largo(262_145)})),
        ),
        "CREDENCIAL_DEMASIADO_GRANDE",
    );
    assert_eq!(contar(&b, "credenciales"), 1);
}

#[test]
fn credencial_generacion_de_la_boveda() {
    // Sin bóveda y con otra generación: BOVEDA_CAMBIADA, antes que versión o existencia.
    let sin = base();
    assert_excepcion(
        &credenciales(&sin, "guardar_credencial", datos_cred(1)),
        "BOVEDA_CAMBIADA",
    );
    let b = con_boveda();
    assert_excepcion(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(datos_cred(1), json!({"boveda_generacion": OTRA_GEN})),
        ),
        "BOVEDA_CAMBIADA",
    );
    assert_excepcion(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(
                datos_cred(1),
                json!({"boveda_generacion": OTRA_GEN, "version": 7}),
            ),
        ),
        "BOVEDA_CAMBIADA",
    );
    // El tamaño se comprueba antes que la generación.
    assert_excepcion(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(
                datos_cred(1),
                json!({"boveda_generacion": OTRA_GEN, "cifrado": sobre_largo(262_145)}),
            ),
        ),
        "CREDENCIAL_DEMASIADO_GRANDE",
    );
    assert_eq!(contar(&b, "credenciales"), 0);
}

#[test]
fn credencial_proyecto_no_disponible() {
    let b = con_boveda();
    sembrar_ajeno(&b, 50, 51);
    for p in [P_BORRADO, 50] {
        assert_excepcion(
            &credenciales(
                &b,
                "guardar_credencial",
                con_campos(datos_cred(1), json!({"proyecto_id": uuid(p)})),
            ),
            "PROYECTO_NO_DISPONIBLE",
        );
    }
    // Un proyecto que la nube no conoce se admite.
    let r = credenciales(
        &b,
        "guardar_credencial",
        con_campos(datos_cred(2), json!({"proyecto_id": uuid(DESCONOCIDO)})),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    // Mover una existente a un proyecto borrado, también se rechaza.
    assert_excepcion(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(
                datos_cred(2),
                json!({"version": 1, "proyecto_id": uuid(P_BORRADO)}),
            ),
        ),
        "PROYECTO_NO_DISPONIBLE",
    );
    assert_eq!(contar(&b, "credenciales"), 1);
}

#[test]
fn credenciales_de_otra_cuenta_no_se_ven() {
    let b = con_boveda();
    b.bd.escribir::<_, rusqlite::Error>(|tx| {
        tx.execute(
            "INSERT INTO perfiles (id, creado_en, actualizado_en) VALUES (?1, 0, 0)",
            [OTRO],
        )?;
        tx.execute(
            "INSERT INTO credenciales (id, usuario_id, proyecto_id, boveda_generacion, cifrado, creado_en, actualizado_en)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, 0)",
            (uuid(70), OTRO, uuid(P_VIVO), GEN, sobre('C')),
        )?;
        Ok(())
    })
    .unwrap();
    assert_excepcion(
        &credenciales(
            &b,
            "eliminar_credencial",
            json!({"id": uuid(70), "version": 1}),
        ),
        "CREDENCIAL_NO_DISPONIBLE",
    );
    assert_excepcion(
        &credenciales(
            &b,
            "guardar_credencial",
            con_campos(datos_cred(70), json!({"version": 1})),
        ),
        "CREDENCIAL_NO_DISPONIBLE",
    );
    // Crear con el id ajeno choca con la clave primaria.
    assert_restriccion(
        &credenciales(&b, "guardar_credencial", datos_cred(70)),
        409,
        "23505",
        "credenciales_pkey",
    );
}

#[test]
fn eliminar_proyecto_borra_sus_credenciales() {
    let b = con_boveda();
    assert_eq!(
        credenciales(&b, "guardar_credencial", datos_cred(1)).estado,
        200
    );
    assert_eq!(
        credenciales(
            &b,
            "guardar_credencial",
            con_campos(datos_cred(2), json!({"proyecto_id": uuid(DESCONOCIDO)}))
        )
        .estado,
        200
    );
    let p = filas(
        &b,
        "proyectos",
        &format!("select=version&id=eq.{}", uuid(P_VIVO)),
    );
    let r = operar(
        &b,
        "eliminar_proyecto",
        json!({"id": uuid(P_VIVO), "version": p[0]["version"], "confirmar_cascada": true}),
    );
    assert_eq!(r.estado, 200, "{}", r.json);
    let restantes = filas(&b, "credenciales", "select=id");
    assert_eq!(restantes, vec![json!({"id": uuid(2)})]);
}

#[test]
fn credenciales_detalle_oculta_las_de_proyectos_borrados() {
    let b = con_boveda();
    assert_eq!(
        credenciales(&b, "guardar_credencial", datos_cred(1)).estado,
        200
    );
    assert_eq!(filas(&b, "credenciales_detalle", "select=id").len(), 1);
}

#[test]
fn enlace_propio_y_check_de_credenciales_en_el_repositorio() {
    let b = con_boveda();
    sembrar_ajeno(&b, 50, 51);
    let g = b.bd.copia_estado().unwrap().generacion;
    let insertar = |proyecto: u64, cifrado: String| {
        b.bd.escribir_rpc(Some(&g), |ctx| {
            let mut f = chambapp_core::repo::credenciales::nueva(ctx);
            f.set("id", Valor::texto(&uuid(90)));
            f.set("proyecto_id", Valor::texto(&uuid(proyecto)));
            f.set("boveda_generacion", Valor::texto(GEN));
            f.set("cifrado", Valor::Texto(cifrado));
            chambapp_core::repo::credenciales::insertar(ctx, f).map(|f| f.a_json())
        })
        .unwrap_err()
    };
    let e = insertar(50, sobre('C'));
    assert!(e.es_excepcion("ENLACE_AJENO"), "{e}");
    let e = insertar(P_VIVO, "x".to_owned());
    assert_eq!(e.code(), "23514");
    assert!(
        e.mensaje().contains("\"credenciales_cifrado_check\""),
        "{e}"
    );
}

#[test]
fn checks_de_bovedas_con_nombre_de_postgres() {
    let b = base();
    let g = b.bd.copia_estado().unwrap().generacion;
    let intentar = |campo: &'static str, v: Valor| {
        b.bd.escribir_rpc(Some(&g), |ctx| {
            let mut f = chambapp_core::repo::bovedas::nueva(ctx);
            f.set("generacion", Valor::texto(GEN));
            f.set("sal", Valor::texto(SAL));
            f.set("iteraciones", Valor::Entero(600_000));
            f.set("clave_envuelta", Valor::Texto(sobre('B')));
            f.set(campo, v);
            chambapp_core::repo::bovedas::insertar(ctx, f).map(|f| f.a_json())
        })
        .unwrap_err()
    };
    for (campo, valor, nombre) in [
        ("sal", Valor::texto("corta"), "bovedas_sal_check"),
        (
            "iteraciones",
            Valor::Entero(99_999),
            "bovedas_iteraciones_check",
        ),
        (
            "clave_envuelta",
            Valor::texto("x"),
            "bovedas_clave_envuelta_check",
        ),
        ("version", Valor::Entero(0), "bovedas_version_check"),
    ] {
        let e = intentar(campo, valor);
        assert_eq!(e.code(), "23514", "{campo}");
        assert!(e.mensaje().contains(&format!("\"{nombre}\"")), "{e}");
    }
}
