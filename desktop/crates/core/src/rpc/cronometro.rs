//! `iniciar`, `detener`, `consultar_operacion` y `consultar_cronometro`.

use serde_json::{Value, json};

use crate::marco::Ctx;
use crate::pg::texto_de;
use crate::repo::{Fila, Valor, jornadas, operaciones, partes};
use crate::rpc::args::{instante_fichaje, ts_json, uuid_de};
use crate::rpc::error::ErrorRpc;
use crate::rpc::partes::dia_de;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// `iniciar`: crea el parte abierto, o responde `CRONOMETRO_ACTIVO` con el que ya hay.
/// Devuelve la respuesta y el parte al que se asocia la operación.
pub fn iniciar(
    ctx: &Ctx<'_>,
    perfil: &Fila,
    datos: &Value,
    ahora: i64,
) -> Result<(Value, Option<String>), ErrorRpc> {
    if let Some(activo) = partes::abierto(ctx, ctx.usuario)? {
        let id = activo.texto("id").map(str::to_owned);
        return Ok((
            json!({"ok": false, "codigo": "CRONOMETRO_ACTIVO", "parte": activo.a_json()}),
            id,
        ));
    }
    let ini = if crate::pg::tiene(datos, "inicio_en") {
        instante_fichaje(texto_de(datos, "inicio_en").as_deref())?
    } else {
        Some(ahora)
    };
    let Some(ini) = ini else {
        return exc("ENTRADA_REQUERIDA");
    };
    if ini > ahora {
        return exc("INTERVALO_REAL_FUTURO");
    }
    let zona = perfil.texto("zona_horaria").unwrap_or_default();
    let jornada = jornadas::obtener_o_crear(ctx, ctx.usuario, &dia_de(ini, zona)?, zona)?;
    let mut f = partes::nueva(ctx);
    f.set(
        "jornada_id",
        Valor::texto_opt(jornada.texto("id").map(str::to_owned)),
    );
    f.set("tarea_id", Valor::texto_opt(uuid_de(datos, "tarea_id")?));
    f.set("inicio_en", Valor::Entero(ini));
    f.set(
        "intervalo_redondeo_minutos",
        Valor::entero_opt(perfil.entero("intervalo_redondeo_minutos")),
    );
    f.set(
        "descripcion",
        Valor::texto_opt(texto_de(datos, "descripcion")),
    );
    let parte = partes::insertar(ctx, f)?;
    let id = parte.texto("id").map(str::to_owned);
    Ok((
        json!({"ok": true, "parte": parte.a_json(), "hora_servidor": ts_json(ahora)}),
        id,
    ))
}

/// `detener`: cierra el parte (idempotente) o informa de que está eliminado.
pub fn detener(
    ctx: &Ctx<'_>,
    datos: &Value,
    ahora: i64,
) -> Result<(Value, Option<String>), ErrorRpc> {
    let id = uuid_de(datos, "parte_id")?;
    let Some(mut parte) = partes::obtener(ctx, id.as_deref(), Some(ctx.usuario))? else {
        return exc("PARTE_NO_DISPONIBLE");
    };
    let parte_id = parte.texto("id").map(str::to_owned);
    if !parte.es_nulo("eliminado_en") {
        return Ok((
            json!({"ok": false, "codigo": "PARTE_ELIMINADO", "parte": parte.a_json()}),
            parte_id,
        ));
    }
    if parte.es_nulo("fin_en") {
        let mut nueva = parte.clone();
        let minimo = parte.entero("inicio_en").map_or(ahora, |i| i + 1);
        nueva.set("fin_en", Valor::Entero(ahora.max(minimo)));
        parte = partes::actualizar(ctx, &parte, nueva)?;
    }
    Ok((
        json!({"ok": true, "parte": parte.a_json(), "hora_servidor": ts_json(ahora)}),
        parte_id,
    ))
}

/// `consultar_operacion`.
pub fn consultar_operacion(ctx: &Ctx<'_>, datos: &Value, ahora: i64) -> Result<Value, ErrorRpc> {
    let oid = uuid_de(datos, "operacion_id")?;
    let op = match &oid {
        Some(o) => operaciones::buscar(ctx, ctx.usuario, o)?,
        None => None,
    };
    let Some(op) = op else {
        return Ok(json!({"encontrada": false, "hora_servidor": ts_json(ahora)}));
    };
    let parte = partes::obtener(ctx, op.parte_id.as_deref(), Some(ctx.usuario))?;
    Ok(json!({
        "encontrada": true,
        "resultado": op.resultado,
        "parte_actual": parte.map_or(Value::Null, |p| p.a_json()),
        "hora_servidor": ts_json(ahora),
    }))
}

/// `consultar_cronometro`.
pub fn consultar_cronometro(ctx: &Ctx<'_>, ahora: i64) -> Result<Value, ErrorRpc> {
    let parte = partes::abierto(ctx, ctx.usuario)?;
    Ok(json!({
        "parte": parte.map_or(Value::Null, |p| p.a_json()),
        "hora_servidor": ts_json(ahora),
    }))
}
