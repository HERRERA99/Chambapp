//! `chambapp_imputaciones` -> `chambapp_private.imputaciones`: `imputar_partes` y
//! `deshacer_imputacion` (agrupar partes en una imputación de Odoo y deshacerla).

use serde_json::{Map, Value, json};

use crate::catalogo::relacion;
use crate::conexion::BaseDatos;
use crate::marco::Ctx;
use crate::pg::a_uuid;
use crate::repo::{Fila, Valor, imputaciones_odoo, partes, perfiles};
use crate::rpc::error::ErrorRpc;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

const DATOS_INVALIDOS: &str = "IMPUTACION_DATOS_INVALIDOS";

/// `POST /rest/v1/rpc/chambapp_imputaciones` con `{p_accion, p_datos}`.
pub fn imputaciones(
    bd: &BaseDatos,
    generacion: Option<&str>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    bd.escribir_rpc(generacion, |ctx| ejecutar(ctx, accion, datos))
}

/// Cuerpo de la RPC dentro de una transacción ya abierta.
pub fn ejecutar(
    ctx: &Ctx<'_>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    perfiles::bloquear(ctx)?;
    let Some(datos) = datos.filter(|d| d.is_object()) else {
        return exc("DATOS_INVALIDOS");
    };
    match accion {
        Some("imputar_partes") => imputar(ctx, datos),
        Some("deshacer_imputacion") => deshacer(ctx, datos),
        _ => exc("ACCION_NO_ADMITIDA"),
    }
}

/// `chambapp_private.es_uuid(valor)`: cadena con forma de uuid (sin distinguir mayúsculas).
fn es_uuid(v: Option<&Value>) -> bool {
    let Some(Value::String(s)) = v else {
        return false;
    };
    let b = s.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, c)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                *c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}

/// `(e->>'version') !~ '^[1-9][0-9]{0,17}$'` sobre un número JSON (su texto de `jsonb`).
fn version_valida(v: Option<&Value>) -> Option<i64> {
    let Some(Value::Number(n)) = v else {
        return None;
    };
    let t = n.to_string();
    let b = t.as_bytes();
    (!b.is_empty()
        && b.len() <= 18
        && (b'1'..=b'9').contains(&b[0])
        && b.iter().all(u8::is_ascii_digit))
    .then(|| t.parse().ok())
    .flatten()
}

/// Objeto de un parte en la respuesta.
fn resumen(f: &Fila) -> Value {
    let mut o = Map::new();
    o.insert("id".into(), json!(f.texto("id")));
    o.insert("version".into(), json!(f.entero("version")));
    o.insert(
        "imputacion_odoo_id".into(),
        json!(f.texto("imputacion_odoo_id")),
    );
    o.insert(
        "imputado_en_odoo".into(),
        json!(f.booleano("imputado_en_odoo")),
    );
    Value::Object(o)
}

/// `order by inicio_en, id`.
fn ordenar(filas: &mut [Fila]) {
    filas.sort_by(|a, b| {
        a.entero("inicio_en")
            .cmp(&b.entero("inicio_en"))
            .then_with(|| a.texto("id").cmp(&b.texto("id")))
    });
}

fn imputar(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let u = ctx.usuario;
    let Some(entradas) = datos.get("partes").and_then(Value::as_array) else {
        return exc(DATOS_INVALIDOS);
    };
    let n = entradas.len();
    if !(1..=1000).contains(&n) {
        return exc(DATOS_INVALIDOS);
    }
    let mut pedidos: Vec<(String, i64)> = Vec::with_capacity(n);
    for e in entradas {
        let valido = e.is_object() && es_uuid(e.get("id"));
        let version = version_valida(e.get("version"));
        let (true, Some(version), Some(Value::String(id))) = (valido, version, e.get("id")) else {
            return exc(DATOS_INVALIDOS);
        };
        pedidos.push((a_uuid(id)?, version));
    }
    let mut ids: Vec<String> = pedidos.iter().map(|(i, _)| i.clone()).collect();
    ids.sort();
    ids.dedup();
    if ids.len() != n {
        return exc(DATOS_INVALIDOS);
    }

    // Partes del usuario sin eliminar, en el orden físico (`for update` / `update ... where`).
    let marcas = (0..ids.len())
        .map(|i| format!("?{}", i + 2))
        .collect::<Vec<_>>()
        .join(", ");
    let mut params = vec![Valor::texto(u)];
    params.extend(ids.iter().map(|i| Valor::texto(i)));
    let mut filas = Fila::leer_todas(
        ctx.tx,
        relacion("partes_horas").expect("partes_horas"),
        &format!(
            "WHERE usuario_id = ?1 AND eliminado_en IS NULL AND id IN ({marcas}) ORDER BY rowid"
        ),
        &params,
    )?;
    if filas.len() != n {
        return exc("PARTE_NO_DISPONIBLE");
    }
    let version_de = |id: &str| pedidos.iter().find(|(i, _)| i == id).map(|(_, v)| *v);
    if filas
        .iter()
        .any(|h| h.entero("version") != h.texto("id").and_then(version_de))
    {
        return exc("CONFLICTO_VERSION");
    }
    if filas.iter().any(|h| h.es_nulo("fin_en")) {
        return exc("PARTE_EN_CURSO");
    }
    if filas.iter().any(|h| !h.es_nulo("imputacion_odoo_id")) {
        return exc("PARTE_YA_IMPUTADO");
    }
    let grupo = |h: &Fila| {
        (
            h.texto("tarea_id").map(str::to_owned),
            h.texto("jornada_id").map(str::to_owned),
        )
    };
    if filas.iter().any(|h| grupo(h) != grupo(&filas[0])) {
        return exc("PARTES_DE_DISTINTO_GRUPO");
    }

    let primero = ids
        .first()
        .and_then(|i| filas.iter().find(|h| h.texto("id") == Some(i)));
    let (tarea, jornada) = primero.map(grupo).unwrap_or_default();
    let imputacion = imputaciones_odoo::insertar(ctx, u, tarea.as_deref(), jornada.as_deref())?;
    let mut actualizados = Vec::with_capacity(n);
    for vieja in std::mem::take(&mut filas) {
        let mut nueva = vieja.clone();
        nueva.set("imputacion_odoo_id", Valor::texto(&imputacion));
        actualizados.push(partes::actualizar(ctx, &vieja, nueva)?);
    }
    ordenar(&mut actualizados);
    let fila = imputaciones_odoo::obtener(ctx, &imputacion, u)?
        .ok_or_else(|| ErrorRpc::excepcion("IMPUTACION_NO_DISPONIBLE"))?;
    Ok(json!({
        "id": fila.texto("id"),
        "tarea_id": fila.texto("tarea_id"),
        "jornada_id": fila.texto("jornada_id"),
        "estado": fila.texto("estado"),
        "partes": actualizados.iter().map(resumen).collect::<Vec<_>>(),
    }))
}

fn deshacer(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let u = ctx.usuario;
    if !es_uuid(datos.get("id")) {
        return exc(DATOS_INVALIDOS);
    }
    let id = datos
        .get("id")
        .and_then(Value::as_str)
        .map(a_uuid)
        .transpose()?;
    let Some(fila) = id
        .as_deref()
        .map(|i| imputaciones_odoo::obtener(ctx, i, u))
        .transpose()?
        .flatten()
    else {
        return exc("IMPUTACION_NO_DISPONIBLE");
    };
    let id = fila.texto("id").unwrap_or_default().to_owned();
    // Las lápidas conservan su referencia (no se pueden actualizar); `limpiar_imputacion_odoo`
    // borra la imputación cuando ya no la referencia nadie.
    let viejas = Fila::leer_todas(
        ctx.tx,
        relacion("partes_horas").expect("partes_horas"),
        "WHERE usuario_id = ?1 AND imputacion_odoo_id = ?2 AND eliminado_en IS NULL ORDER BY rowid",
        &[Valor::texto(u), Valor::texto(&id)],
    )?;
    let mut liberados = Vec::with_capacity(viejas.len());
    for vieja in viejas {
        let mut nueva = vieja.clone();
        nueva.set("imputacion_odoo_id", Valor::Nulo);
        liberados.push(partes::actualizar(ctx, &vieja, nueva)?);
    }
    ordenar(&mut liberados);
    Ok(json!({
        "id": id,
        "partes": liberados.iter().map(resumen).collect::<Vec<_>>(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uuid_y_version() {
        assert!(es_uuid(Some(&json!(
            "A0000000-0000-4000-8000-000000000001"
        ))));
        assert!(!es_uuid(Some(&json!("a0000000000040008000000000000001"))));
        assert!(!es_uuid(Some(&json!(5))));
        assert!(!es_uuid(None));
        assert_eq!(version_valida(Some(&json!(7))), Some(7));
        assert_eq!(version_valida(Some(&json!(0))), None);
        assert_eq!(version_valida(Some(&json!(1.5))), None);
        assert_eq!(version_valida(Some(&json!("7"))), None);
        assert_eq!(
            version_valida(Some(&json!(1_000_000_000_000_000_000_i64))),
            None
        );
    }
}
