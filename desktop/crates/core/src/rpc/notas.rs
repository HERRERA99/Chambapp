//! `chambapp_notas` -> `chambapp_private.notas` (`guardar_nota`, `eliminar_nota`) y
//! `chambapp_notas_tarea` -> `chambapp_private.notas_tarea` (`guardar_notas_tarea`).
//!
//! El servidor no descifra: una nota cifrada llega como sobre `v1.<iv>.<datos>` con la
//! generación de la bóveda y se guarda con `titulo` y `contenido_md` vacíos. Con bóveda creada
//! las notas en claro se rechazan (`NOTA_DEBE_CIFRARSE`).
//!
//! Rarezas conservadas:
//! * el `id` se valida **antes** que la acción: una acción desconocida con un id inválido da
//!   `NOTA_DATOS_INVALIDOS`, no `ACCION_NO_ADMITIDA`;
//! * `cifrada = p_datos ? 'cifrado'`: la clave presente, aunque sea `null`, elige la rama cifrada;
//! * los vínculos (proyectos y tareas) se ordenan y deduplican; un id que la nube no conoce se
//!   admite, uno ajeno o borrado no (`PROYECTO_NO_DISPONIBLE` / `TAREA_NO_DISPONIBLE`);
//! * un reintento de creación (misma id, sin `version`) solo devuelve la nota si es idéntica;
//! * `eliminar_nota` devuelve la fila de `notas_detalle` previa al borrado.

use std::collections::BTreeSet;

use rusqlite::OptionalExtension;
use serde_json::Value;

use crate::conexion::BaseDatos;
use crate::marco::Ctx;
use crate::pg::{texto_de, tiene};
use crate::repo::{Fila, Valor, notas, perfiles, tareas};
use crate::rpc::args::{int8_de, uuid_de};
use crate::rpc::error::ErrorRpc;
use crate::validar::cifrado::{es_uuid, sobre_valido};
use crate::validar::enlaces::generacion_boveda;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// `POST /rest/v1/rpc/chambapp_notas` con `{p_accion, p_datos}`.
pub fn notas(
    bd: &BaseDatos,
    generacion: Option<&str>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    bd.escribir_rpc(generacion, |ctx| ejecutar(ctx, accion, datos))
}

/// `POST /rest/v1/rpc/chambapp_notas_tarea` con `{p_accion, p_datos}`.
pub fn notas_tarea(
    bd: &BaseDatos,
    generacion: Option<&str>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    bd.escribir_rpc(generacion, |ctx| ejecutar_tarea(ctx, accion, datos))
}

/// Cuerpo de `chambapp_notas` dentro de una transacción ya abierta.
pub fn ejecutar(
    ctx: &Ctx<'_>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    perfiles::bloquear(ctx)?;
    let u = ctx.usuario;
    let Some(datos) = datos.filter(|d| d.is_object() && es_uuid(d.get("id"))) else {
        return exc("NOTA_DATOS_INVALIDOS");
    };
    let id = uuid_de(datos, "id")?.unwrap_or_default();
    let fila = notas::obtener(ctx, &id, u)?;

    if accion == Some("eliminar_nota") {
        let Some(fila) = fila else {
            return exc("NOTA_NO_DISPONIBLE");
        };
        if fila.entero("version") != int8_de(datos, "version")? {
            return exc("CONFLICTO_VERSION");
        }
        let resultado = notas::detalle(ctx, &id, u)?.unwrap_or(Value::Null);
        notas::eliminar(ctx, &id, u)?;
        return Ok(resultado);
    }
    if accion != Some("guardar_nota") {
        return exc("ACCION_NO_ADMITIDA");
    }
    guardar(ctx, datos, &id, fila)
}

/// Vínculos de `p_datos`: ordenados y sin repetidos (`array_agg(distinct value::uuid order by ...)`).
fn vinculos(datos: &Value, clave: &str) -> Vec<String> {
    let conjunto: BTreeSet<String> = datos
        .get(clave)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_ascii_lowercase)
        .collect();
    conjunto.into_iter().collect()
}

/// Validaciones de la rama cifrada (`p_datos ? 'cifrado'`) y de la rama en claro, en el orden
/// del SQL. `vigente` es la generación de la bóveda de la cuenta.
fn validar_contenido(
    datos: &Value,
    es_cifrada: bool,
    vigente: Option<&str>,
) -> Result<(), ErrorRpc> {
    if es_cifrada {
        let sobre_ok = datos
            .get("cifrado")
            .and_then(Value::as_str)
            .is_some_and(sobre_valido);
        if tiene(datos, "titulo")
            || tiene(datos, "contenido_md")
            || !es_uuid(datos.get("boveda_generacion"))
            || !sobre_ok
        {
            return exc("NOTA_DATOS_INVALIDOS");
        }
        if texto_de(datos, "cifrado").is_some_and(|c| c.len() > 1_400_000) {
            return exc("NOTA_DEMASIADO_GRANDE");
        }
        if vigente != uuid_de(datos, "boveda_generacion")?.as_deref() {
            return exc("BOVEDA_CAMBIADA");
        }
        return Ok(());
    }
    let titulo_ok = datos
        .get("titulo")
        .and_then(Value::as_str)
        .is_some_and(|t| (1..=200).contains(&t.trim_matches(' ').chars().count()));
    if !titulo_ok || !datos.get("contenido_md").is_some_and(Value::is_string) {
        return exc("NOTA_DATOS_INVALIDOS");
    }
    if texto_de(datos, "contenido_md").is_some_and(|c| c.len() > 1_000_000) {
        return exc("NOTA_DEMASIADO_GRANDE");
    }
    if vigente.is_some() {
        return exc("NOTA_DEBE_CIFRARSE");
    }
    Ok(())
}

/// Tamaño y forma de los vínculos: como mucho 100 de cada tipo y todos uuid.
fn validar_forma_vinculos(datos: &Value) -> Result<(), ErrorRpc> {
    let largo = |k: &str| datos.get(k).and_then(Value::as_array).map_or(0, Vec::len);
    if largo("proyecto_ids") > 100 || largo("tarea_ids") > 100 {
        return exc("NOTA_DEMASIADOS_VINCULOS");
    }
    let todos_uuid = ["proyecto_ids", "tarea_ids"].iter().all(|k| {
        datos
            .get(k)
            .and_then(Value::as_array)
            .is_some_and(|a| a.iter().all(|e| es_uuid(Some(e))))
    });
    if !todos_uuid {
        return exc("NOTA_DATOS_INVALIDOS");
    }
    Ok(())
}

/// Un vínculo nombra un proyecto o tarea vivo de esta cuenta, o un id que la nube no conoce.
fn comprobar_vinculos_disponibles(
    ctx: &Ctx<'_>,
    proyectos: &[String],
    tareas_ids: &[String],
) -> Result<(), ErrorRpc> {
    let u = ctx.usuario;
    for p in proyectos {
        let malo: Option<i64> = ctx
            .tx
            .query_row(
                "SELECT 1 FROM proyectos WHERE id = ?1 AND (usuario_id <> ?2 OR eliminado_en IS NOT NULL)",
                (p, u),
                |f| f.get(0),
            )
            .optional()?;
        if malo.is_some() {
            return exc("PROYECTO_NO_DISPONIBLE");
        }
    }
    for t in tareas_ids {
        let malo: Option<i64> = ctx
            .tx
            .query_row(
                "SELECT 1 FROM tareas t JOIN proyectos p ON p.id = t.proyecto_id AND p.usuario_id = t.usuario_id
                 WHERE t.id = ?1 AND (t.usuario_id <> ?2 OR t.eliminado_en IS NOT NULL OR p.eliminado_en IS NOT NULL)",
                (t, u),
                |f| f.get(0),
            )
            .optional()?;
        if malo.is_some() {
            return exc("TAREA_NO_DISPONIBLE");
        }
    }
    Ok(())
}

/// Contenido normalizado de la nota que se guarda.
struct Cuerpo {
    es_cifrada: bool,
    titulo: Option<String>,
    contenido: Option<String>,
    sobre: Option<String>,
    proyectos: Vec<String>,
    tareas: Vec<String>,
}

/// Reintento de creación (misma id, sin `version`): solo una petición idéntica devuelve la nota.
fn reintento(ctx: &Ctx<'_>, id: &str, f: &Fila, c: &Cuerpo) -> Result<Value, ErrorRpc> {
    let resultado = notas::detalle(ctx, id, ctx.usuario)?.unwrap_or(Value::Null);
    let lista = |v: &[String]| Value::from(v.to_vec());
    let contenido_distinto = if c.es_cifrada {
        f.texto("cifrado") != c.sobre.as_deref()
    } else {
        !f.es_nulo("cifrado")
            || f.texto("titulo") != c.titulo.as_deref()
            || f.texto("contenido_md") != c.contenido.as_deref()
    };
    if contenido_distinto
        || resultado.get("proyecto_ids") != Some(&lista(&c.proyectos))
        || resultado.get("tarea_ids") != Some(&lista(&c.tareas))
    {
        return exc("NOTA_ID_REUTILIZADO");
    }
    Ok(resultado)
}

/// `insert`/`update` de la nota y sustitución de sus vínculos.
fn escribir(
    ctx: &Ctx<'_>,
    datos: &Value,
    id: &str,
    fila: Option<Fila>,
    c: &Cuerpo,
) -> Result<Value, ErrorRpc> {
    let u = ctx.usuario;
    let rellenar = |f: &mut Fila| -> Result<(), ErrorRpc> {
        let (titulo, contenido) = if c.es_cifrada {
            (String::new(), String::new())
        } else {
            (
                c.titulo.clone().unwrap_or_default(),
                c.contenido.clone().unwrap_or_default(),
            )
        };
        f.set("titulo", Valor::Texto(titulo));
        f.set("contenido_md", Valor::Texto(contenido));
        if c.es_cifrada {
            f.set("cifrado", Valor::texto_opt(c.sobre.clone()));
            f.set(
                "boveda_generacion",
                Valor::texto_opt(uuid_de(datos, "boveda_generacion")?),
            );
        } else {
            f.set("cifrado", Valor::Nulo);
            f.set("boveda_generacion", Valor::Nulo);
        }
        Ok(())
    };
    match fila {
        None => {
            let mut nueva = notas::nueva(ctx);
            nueva.set("id", Valor::texto(id));
            rellenar(&mut nueva)?;
            notas::insertar(ctx, nueva)?;
        }
        Some(vieja) => {
            let mut nueva = vieja.clone();
            rellenar(&mut nueva)?;
            notas::actualizar(ctx, &vieja, nueva)?;
        }
    }
    notas::reemplazar_enlaces(ctx, id, u, &c.proyectos, &c.tareas)?;
    let resultado = notas::detalle(ctx, id, u)?.unwrap_or(Value::Null);
    if resultado.get("proyecto_ids") != Some(&Value::from(c.proyectos.clone())) {
        return exc("PROYECTO_NO_DISPONIBLE");
    }
    if resultado.get("tarea_ids") != Some(&Value::from(c.tareas.clone())) {
        return exc("TAREA_NO_DISPONIBLE");
    }
    Ok(resultado)
}

fn guardar(ctx: &Ctx<'_>, datos: &Value, id: &str, fila: Option<Fila>) -> Result<Value, ErrorRpc> {
    let es_cifrada = tiene(datos, "cifrado");
    let es_array = |k: &str| datos.get(k).is_some_and(Value::is_array);
    if !es_array("proyecto_ids") || !es_array("tarea_ids") {
        return exc("NOTA_DATOS_INVALIDOS");
    }
    let vigente = generacion_boveda(ctx, ctx.usuario)?;
    validar_contenido(datos, es_cifrada, vigente.as_deref())?;
    validar_forma_vinculos(datos)?;
    let cuerpo = Cuerpo {
        es_cifrada,
        titulo: texto_de(datos, "titulo").map(|t| t.trim_matches(' ').to_owned()),
        contenido: texto_de(datos, "contenido_md"),
        sobre: texto_de(datos, "cifrado"),
        proyectos: vinculos(datos, "proyecto_ids"),
        tareas: vinculos(datos, "tarea_ids"),
    };

    if tiene(datos, "version") {
        let Some(vieja) = fila.as_ref() else {
            return exc("NOTA_NO_DISPONIBLE");
        };
        if vieja.entero("version") != int8_de(datos, "version")? {
            return exc("CONFLICTO_VERSION");
        }
    } else if let Some(f) = fila.as_ref() {
        return reintento(ctx, id, f, &cuerpo);
    }
    comprobar_vinculos_disponibles(ctx, &cuerpo.proyectos, &cuerpo.tareas)?;
    escribir(ctx, datos, id, fila, &cuerpo)
}

/// `nota de tarea`: `{id, texto, creado_en, hecha?}` con `texto` de 1 a 4000 caracteres.
fn nota_tarea_valida(e: &Value) -> bool {
    let Some(o) = e.as_object() else { return false };
    o.get("id").is_some_and(Value::is_string)
        && o.get("texto")
            .and_then(Value::as_str)
            .is_some_and(|t| (1..=4000).contains(&t.chars().count()))
        && o.get("creado_en").is_some_and(Value::is_string)
        && o.get("hecha").is_none_or(Value::is_boolean)
}

/// Cuerpo de `chambapp_notas_tarea` dentro de una transacción ya abierta.
pub fn ejecutar_tarea(
    ctx: &Ctx<'_>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    perfiles::bloquear(ctx)?;
    if accion != Some("guardar_notas_tarea") {
        return exc("ACCION_NO_ADMITIDA");
    }
    let lista = datos
        .filter(|d| d.is_object())
        .and_then(|d| d.get("notas"))
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 200 && a.iter().all(nota_tarea_valida));
    let (Some(datos), Some(lista)) = (datos, lista) else {
        return exc("DATOS_INVALIDOS");
    };
    let id = uuid_de(datos, "id")?;
    let Some(vieja) =
        tareas::obtener(ctx, id.as_deref(), ctx.usuario)?.filter(|t| t.es_nulo("eliminado_en"))
    else {
        return exc("TAREA_NO_DISPONIBLE");
    };
    if vieja.entero("version") != int8_de(datos, "version")? {
        return exc("CONFLICTO_VERSION");
    }
    let mut nueva = vieja.clone();
    nueva.set(
        "notas_temporales",
        Valor::Texto(Value::Array(lista.clone()).to_string()),
    );
    Ok(tareas::actualizar(ctx, &vieja, nueva)?.a_json())
}
