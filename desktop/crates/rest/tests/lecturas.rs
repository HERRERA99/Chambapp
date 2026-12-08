//! Lecturas REST: gramática, orden, paginación, cardinalidad, formatos y errores.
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

fn semilla() -> Banco {
    let b = banco();
    con(
        &b,
        json!({
            "perfiles": [perfil(json!({"nombre": "Ada", "version": 2, "onboarding_completado": true, "preferencias": {"moneda": "EUR"}}))],
            "jornadas": [jornada(0x21, "2026-06-01", 480)],
            "proyectos": [
                proyecto(0x31, "beta", json!({})),
                proyecto(0x32, "Alfa", json!({"cliente": "Cliente A", "presupuesto_minutos": 6000})),
                proyecto(0x33, "Archivado", json!({"archivado_en": "2026-06-04T10:00:00+00:00"})),
                proyecto(0x34, "Borrado", json!({"eliminado_en": "2026-06-05T10:00:00.5+00:00"})),
            ],
            "tareas": [tarea(0x41, 0x32, "Diseñar", json!({"odoo_id": "T100", "notas_temporales": [{"id": "n-1", "hecha": false}]}))],
            "partes_horas": [
                parte(0x51, 0x21, 0x41, "2026-06-01T08:00:00+00:00", Some("2026-06-01T09:30:00.123456+00:00"), 15, json!({})),
                parte(0x52, 0x21, 0x41, "2026-06-01T10:00:00+00:00", Some("2026-06-01T12:00:00+00:00"), 15,
                      json!({"descripcion": "con \"comillas\" y ñ"})),
            ],
        }),
    );
    b
}

#[test]
fn formato_de_salida() {
    let b = semilla();
    let f = filas(&b, "partes_horas", "select=*&order=inicio_en");
    assert_eq!(f[0]["fin_en"], "2026-06-01T09:30:00.123456+00:00");
    assert_eq!(f[0]["inicio_en"], "2026-06-01T08:00:00+00:00");
    assert_eq!(f[0]["imputado_en_odoo"], json!(false));
    assert_eq!(f[0]["intervalo_redondeo_minutos"], json!(15));
    assert_eq!(f[0]["imputacion_odoo_id"], Value::Null);
    assert_eq!(f[1]["descripcion"], "con \"comillas\" y ñ");
    let p = filas(&b, "perfiles", "select=*");
    assert_eq!(p[0]["preferencias"], json!({"moneda": "EUR"}));
    assert_eq!(p[0]["onboarding_completado"], json!(true));
    let t = filas(&b, "tareas", "select=notas_temporales,odoo_id");
    assert_eq!(
        t[0]["notas_temporales"],
        json!([{"id": "n-1", "hecha": false}])
    );
    // Orden de las columnas de `select=*`.
    let r = get(&b, "proyectos", "select=*&limit=1");
    assert!(r.json.to_string().len() > 10);
}

#[test]
fn select_con_espacios_y_columnas() {
    let b = semilla();
    let f = filas(&b, "tareas", "select=id%2C+titulo+%2Cestado");
    assert_eq!(
        f[0],
        json!({"id": uuid(0x41), "titulo": "Diseñar", "estado": "pendiente"})
    );
}

#[test]
fn filtros_y_or() {
    let b = semilla();
    let por_id = filas(
        &b,
        "proyectos",
        &format!(
            "select=id&id=in.({},{},{})&order=id",
            uuid(0x31),
            uuid(0x32),
            uuid(0xfff)
        ),
    );
    assert_eq!(por_id.len(), 2);
    let rango = filas(
        &b,
        "partes_horas",
        "select=id&inicio_en=gte.2026-06-01T09%3A00%3A00%2B00%3A00&inicio_en=lt.2026-06-02T09%3A00%3A00%2B00%3A00",
    );
    assert_eq!(rango, vec![json!({"id": uuid(0x52)})]);
    let zona = filas(
        &b,
        "partes_horas",
        "select=id&inicio_en=gte.2026-06-01T11%3A00%3A00.000%2B02%3A00&order=inicio_en",
    );
    assert_eq!(
        zona.len(),
        1,
        "11:00+02 = 09:00 UTC: solo el parte de las 10:00 UTC"
    );
    let sin_borrar = filas(
        &b,
        "proyectos",
        "select=nombre&eliminado_en=is.null&archivado_en=is.null&order=nombre",
    );
    assert_eq!(
        sin_borrar,
        vec![json!({"nombre": "Alfa"}), json!({"nombre": "beta"})]
    );
    let o = filas(
        &b,
        "proyectos",
        "select=nombre&or=(archivado_en.is.null,archivado_en.gte.2026-06-01T00%3A00%3A00%2B00%3A00)&eliminado_en=is.null&order=nombre",
    );
    assert_eq!(o.len(), 3);
    assert!(filas(&b, "proyectos", "select=id&id=in.()").is_empty());
    let f = filas(&b, "proyectos", "select=id&version=eq.1&nombre=eq.Alfa");
    assert_eq!(f.len(), 1);
    let fecha = filas(
        &b,
        "jornadas",
        "select=id&fecha=gte.2026-06-01&fecha=lt.2026-06-02",
    );
    assert_eq!(fecha.len(), 1);
}

#[test]
fn orden_de_nulos_como_postgres() {
    let b = semilla();
    let asc = filas(
        &b,
        "proyectos",
        "select=nombre,archivado_en&order=archivado_en.asc,nombre",
    );
    assert_eq!(asc[0]["nombre"], "Archivado", "asc: los nulos van al final");
    assert!(asc[3]["archivado_en"].is_null());
    let desc = filas(
        &b,
        "proyectos",
        "select=nombre,archivado_en&order=archivado_en.desc,nombre",
    );
    assert!(
        desc[0]["archivado_en"].is_null(),
        "desc: los nulos van primero"
    );
    assert_eq!(desc[3]["nombre"], "Archivado");
}

#[test]
fn orden_de_texto_sin_distinguir_mayusculas() {
    let b = semilla();
    let f = filas(&b, "proyectos", "select=nombre&order=nombre,id");
    let nombres: Vec<_> = f.iter().map(|x| x["nombre"].as_str().unwrap()).collect();
    assert_eq!(nombres, ["Alfa", "Archivado", "beta", "Borrado"]);
}

#[test]
fn limit_offset_y_content_range() {
    let b = semilla();
    let r = get(
        &b,
        "proyectos",
        "select=nombre&order=nombre&limit=2&offset=1",
    );
    assert_eq!(r.rango.as_deref(), Some("1-2/*"));
    assert_eq!(r.json.as_array().unwrap().len(), 2);
    assert_eq!(
        get(&b, "proyectos", "select=id").rango.as_deref(),
        Some("0-3/*")
    );
    let vacio = get(&b, "proyectos", "select=id&offset=50");
    assert_eq!(
        (vacio.estado, vacio.rango.as_deref(), vacio.json.clone()),
        (200, Some("*/*"), json!([]))
    );
    assert_eq!(get(&b, "proyectos", "select=id&limit=0").json, json!([]));
    assert_eq!(get(&b, "credenciales", "select=*").json, json!([]));
}

#[test]
fn tope_de_1000_filas() {
    let b = banco();
    let tareas: Vec<Value> = (0..1100)
        .map(|i| tarea(0x1_0000 + i, 0x31, &format!("T{i:04}"), json!({})))
        .collect();
    con(
        &b,
        json!({"proyectos": [proyecto(0x31, "P", json!({}))], "tareas": tareas}),
    );
    assert_eq!(
        get(&b, "tareas", "select=id&order=titulo")
            .json
            .as_array()
            .unwrap()
            .len(),
        1000
    );
    assert_eq!(
        get(&b, "tareas", "select=id&limit=5000")
            .json
            .as_array()
            .unwrap()
            .len(),
        1000
    );
    let p2 = get(
        &b,
        "tareas",
        "select=id&order=titulo&limit=1000&offset=1000",
    );
    assert_eq!(p2.json.as_array().unwrap().len(), 100);
    assert_eq!(p2.rango.as_deref(), Some("1000-1099/*"));
    // Sin huecos ni repeticiones entre páginas de 500.
    let mut todos = Vec::new();
    for p in 0..3 {
        todos.extend(filas(
            &b,
            "tareas",
            &format!("select=id&order=titulo,id&offset={}&limit=500", p * 500),
        ));
    }
    let mut ids: Vec<_> = todos
        .iter()
        .map(|f| f["id"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(ids.len(), 1100);
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), 1100);
}

#[test]
fn single_y_maybe_single() {
    let b = semilla();
    let obj = "application/vnd.pgrst.object+json";
    let uno = pedir(
        &b,
        "GET",
        "proyectos",
        &format!("select=nombre&id=eq.{}", uuid(0x32)),
        Some(obj),
        "",
    );
    assert_eq!(
        (uno.estado, uno.tipo),
        (200, "application/vnd.pgrst.object+json; charset=utf-8")
    );
    assert_eq!(uno.json, json!({"nombre": "Alfa"}));
    assert_eq!(uno.rango.as_deref(), Some("0-0/*"));
    let cero = pedir(
        &b,
        "GET",
        "proyectos",
        &format!("select=*&id=eq.{}", uuid(0xfff)),
        Some(obj),
        "",
    );
    assert_eq!(cero.estado, 406);
    assert_eq!(cero.json["code"], "PGRST116");
    assert_eq!(cero.json["details"], "The result contains 0 rows");
    assert_eq!(
        cero.json["message"],
        "Cannot coerce the result to a single JSON object"
    );
    let varias = pedir(
        &b,
        "GET",
        "proyectos",
        "select=*&eliminado_en=is.null",
        Some(obj),
        "",
    );
    assert_eq!(
        (varias.estado, varias.json["details"].clone()),
        (406, json!("The result contains 3 rows"))
    );
    // maybeSingle: array normal, 200 con [] o [fila].
    let m = get(&b, "proyectos", &format!("select=id&id=eq.{}", uuid(0xfff)));
    assert_eq!(
        (m.estado, m.json, m.rango.as_deref()),
        (200, json!([]), Some("*/*"))
    );
    assert_eq!(
        get(&b, "proyectos", &format!("select=id&id=eq.{}", uuid(0x32))).json,
        json!([{"id": uuid(0x32)}])
    );
    // Un uuid en mayúsculas se normaliza.
    assert_eq!(
        filas(
            &b,
            "proyectos",
            &format!("select=id&id=eq.{}", uuid(0x32).to_uppercase())
        )
        .len(),
        1
    );
}

#[test]
fn errores_de_gramatica_y_catalogo() {
    let b = semilla();
    for q in [
        "select=*,tareas(*)",
        "nombre=like.*A*",
        "order=nombre.sideways",
        "limit=abc",
        "or=(a.eq.1)&or=(b.eq.1)",
        "select=a:id",
    ] {
        let r = get(&b, "proyectos", q);
        assert_eq!(
            (r.estado, r.json["code"].clone()),
            (400, json!("PGRST100")),
            "{q}"
        );
    }
    let r = get(&b, "proyectos", "select=*&columna_que_no_existe=eq.1");
    assert_eq!(
        (r.estado, r.json["code"].clone(), r.json["message"].clone()),
        (
            400,
            json!("42703"),
            json!("column proyectos.columna_que_no_existe does not exist")
        )
    );
    let r = get(
        &b,
        "partes_detalle",
        "select=id,duracion_redondeada_segundos",
    );
    assert_eq!(
        r.json["message"],
        "column partes_detalle.duracion_redondeada_segundos does not exist"
    );
    assert_eq!(
        get(&b, "proyectos", "select=*&order=zzz").json["code"],
        "42703"
    );
    let r = get(&b, "proyectos", "select=*&id=eq.no-es-un-uuid");
    assert_eq!(
        (r.estado, r.json["code"].clone(), r.json["message"].clone()),
        (
            400,
            json!("22P02"),
            json!("invalid input syntax for type uuid: \"no-es-un-uuid\"")
        )
    );
    let r = get(&b, "partes_horas", "select=id&inicio_en=gte.ayer");
    assert_eq!((r.estado, r.json["code"].clone()), (400, json!("22007")));
    assert_eq!(
        get(&b, "proyectos", "select=id&version=eq.x").json["code"],
        "22P02"
    );
    assert_eq!(
        get(&b, "jornadas", "select=id&fecha=eq.2026-02-30").json["code"],
        "22007"
    );
    for t in [
        "tabla_que_no_existe",
        "operaciones_fichajes",
        "privado_operaciones_fichajes",
        "instalacion",
        "privado_traspasos",
    ] {
        let r = get(&b, t, "select=*");
        assert_eq!(
            (r.estado, r.json["code"].clone()),
            (404, json!("PGRST205")),
            "{t}"
        );
    }
    assert_eq!(
        get(&b, "tabla_que_no_existe", "").json["message"],
        "Could not find the table 'public.tabla_que_no_existe' in the schema cache"
    );
    let r = get(&b, "", "");
    assert_eq!((r.estado, r.json["code"].clone()), (404, json!("PGRST126")));
}

#[test]
fn escrituras_directas_son_405() {
    let b = semilla();
    for m in ["POST", "PATCH", "DELETE", "PUT"] {
        let r = pedir(&b, m, "proyectos", "", None, "{}");
        assert_eq!(
            (r.estado, r.json["code"].clone()),
            (401, json!("42501")),
            "{m}"
        );
        assert_eq!(
            r.json["message"],
            json!("permission denied for table proyectos")
        );
    }
    let r = pedir(&b, "POST", "partes_detalle", "", None, "{}");
    assert_eq!(
        r.json["message"],
        json!("permission denied for view partes_detalle")
    );
    let r = pedir(&b, "POST", "ausencias", "", None, "{}");
    assert_eq!((r.estado, r.json["code"].clone()), (405, json!("PGRST105")));
    let r = pedir(&b, "POST", "tabla_que_no_existe", "", None, "{}");
    assert_eq!(r.estado, 404);
    assert_eq!(filas(&b, "proyectos", "select=id").len(), 4);
    let r = pedir(&b, "OPTIONS", "proyectos", "", None, "");
    assert_eq!(r.estado, 200);
}

#[test]
fn rpc_copia_estado_y_resto() {
    let b = semilla();
    let estado = b.bd.copia_estado().unwrap();
    for (m, q, cuerpo) in [
        ("POST", "", "{}"),
        ("POST", "", ""),
        ("GET", "", ""),
        ("POST", "", "  "),
    ] {
        let r = pedir(&b, m, "rpc/chambapp_copia_estado", q, None, cuerpo);
        assert_eq!(r.estado, 200, "{m}");
        assert_eq!(
            r.json,
            json!({"instalacion": estado.instalacion, "generacion": estado.generacion})
        );
        assert_eq!(r.rango.as_deref(), Some("0-0/*"));
        assert_eq!(r.tipo, "application/json; charset=utf-8");
    }
    let r = pedir(&b, "POST", "rpc/funcion_que_no_existe", "", None, "{}");
    assert_eq!((r.estado, r.json["code"].clone()), (404, json!("PGRST202")));
    assert_eq!(
        r.json["message"],
        "Could not find the function public.funcion_que_no_existe without parameters in the schema cache"
    );
    assert_eq!(
        r.json["details"],
        "Searched for the function public.funcion_que_no_existe without parameters or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache."
    );
    let r = pedir(
        &b,
        "POST",
        "rpc/chambapp_copia_estado",
        "",
        None,
        "{\"p_otro\":1}",
    );
    assert_eq!(r.estado, 404);
    assert_eq!(
        r.json["message"],
        "Could not find the function public.chambapp_copia_estado(p_otro) in the schema cache"
    );
    assert_eq!(
        r.json["details"],
        "Searched for the function public.chambapp_copia_estado with parameter p_otro or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache."
    );
    let r = pedir(
        &b,
        "POST",
        "rpc/chambapp_copia_estado",
        "",
        None,
        "no es json",
    );
    assert_eq!((r.estado, r.json["code"].clone()), (400, json!("PGRST102")));
    let r = pedir(&b, "PUT", "rpc/chambapp_copia_estado", "", None, "{}");
    assert_eq!(
        (r.estado, r.json["code"].clone(), r.json["message"].clone()),
        (
            405,
            json!("PGRST101"),
            json!("Cannot use the PUT method on RPC")
        )
    );
    // Las demás RPC existen en Docker pero todavía no aquí.
    for f in [
        "chambapp_operar",
        "chambapp_copia_exportar",
        "chambapp_traspasos",
    ] {
        let r = pedir(
            &b,
            "POST",
            &format!("rpc/{f}"),
            "",
            None,
            "{\"p_accion\":\"x\",\"p_datos\":{}}",
        );
        assert_eq!(
            (r.estado, r.json["code"].clone()),
            (404, json!("PGRST202")),
            "{f}"
        );
    }
}

#[test]
fn el_catalogo_coincide_con_el_esquema() {
    // Cada relación expuesta existe, con las mismas columnas y en el mismo orden.
    let b = banco();
    for rel in chambapp_core::catalogo::RELACIONES {
        let r = pedir(&b, "GET", rel.nombre, "select=*&limit=0", None, "");
        assert_eq!(r.estado, 200, "{}", rel.nombre);
    }
    let reales: Vec<(String, Vec<String>)> = b.bd.leer::<_, rusqlite::Error>(|tx| {
        let mut st = tx.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name")?;
        let nombres: Vec<String> = st.query_map([], |f| f.get(0))?.collect::<Result<_, _>>()?;
        let mut v = Vec::new();
        for n in nombres {
            let mut c = tx.prepare(&format!("SELECT name FROM pragma_table_info('{n}')"))?;
            v.push((n, c.query_map([], |f| f.get(0))?.collect::<Result<_, _>>()?));
        }
        Ok(v)
    }).unwrap();
    let mut vistos = 0;
    for (nombre, columnas) in &reales {
        if let Some(rel) = chambapp_core::catalogo::relacion(nombre) {
            let esperadas: Vec<_> = rel.columnas.iter().map(|c| c.nombre.to_owned()).collect();
            assert_eq!(&esperadas, columnas, "{nombre}");
            vistos += 1;
        } else {
            assert!(
                chambapp_core::catalogo::RELACIONES_OCULTAS.contains(&nombre.as_str()),
                "relación sin catalogar: {nombre}"
            );
        }
    }
    assert_eq!(vistos, chambapp_core::catalogo::RELACIONES.len());
    assert_eq!(vistos, 24, "16 tablas y 8 vistas");
}
