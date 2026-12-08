//! Registro de operaciones del cronómetro (`chambapp_private.operaciones_cronometro`), la base
//! de la idempotencia de `iniciar` / `detener` y de `consultar_operacion`.

use rusqlite::OptionalExtension;
use serde_json::Value;

use crate::jsonb;
use crate::marco::Ctx;
use crate::rpc::error::ErrorRpc;

/// Una operación registrada.
#[derive(Debug, Clone)]
pub struct Operacion {
    /// `iniciar` o `detener`.
    pub tipo: String,
    /// `p_datos` de la primera llamada.
    pub parametros: Value,
    /// Parte al que se refiere.
    pub parte_id: Option<String>,
    /// Respuesta que se devolvió.
    pub resultado: Value,
}

/// `select * from operaciones_cronometro where usuario_id = u and id = oid`.
pub fn buscar(ctx: &Ctx<'_>, usuario: &str, id: &str) -> Result<Option<Operacion>, ErrorRpc> {
    let fila: Option<(String, String, Option<String>, String)> = ctx
        .tx
        .query_row(
            "SELECT tipo, parametros, parte_id, resultado FROM privado_operaciones_cronometro
             WHERE usuario_id = ?1 AND id = ?2",
            (usuario, id),
            |f| Ok((f.get(0)?, f.get(1)?, f.get(2)?, f.get(3)?)),
        )
        .optional()?;
    Ok(fila.map(|(tipo, p, parte_id, r)| Operacion {
        tipo,
        parametros: serde_json::from_str(&p).unwrap_or(Value::Null),
        parte_id,
        resultado: serde_json::from_str(&r).unwrap_or(Value::Null),
    }))
}

/// `insert into operaciones_cronometro(usuario_id, id, tipo, parametros, parte_id, resultado)`.
pub fn registrar(
    ctx: &Ctx<'_>,
    usuario: &str,
    id: &str,
    tipo: &str,
    parametros: &Value,
    parte_id: Option<&str>,
    resultado: &Value,
) -> Result<(), ErrorRpc> {
    ctx.tx.execute(
        "INSERT INTO privado_operaciones_cronometro(usuario_id, id, tipo, parametros, parte_id, resultado, creado_en)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        (
            usuario,
            id,
            tipo,
            jsonb::texto(parametros),
            parte_id,
            jsonb::texto(resultado),
            ctx.ahora(),
        ),
    )?;
    Ok(())
}

/// Una operación de fichajes registrada (`chambapp_private.operaciones_fichajes`).
#[derive(Debug, Clone)]
pub struct OperacionFichaje {
    /// `p_datos` de la primera llamada.
    pub parametros: Value,
    /// Respuesta que se devolvió.
    pub resultado: Value,
}

/// `select * from operaciones_fichajes where usuario_id = u and fichaje_id = ? and tipo = ?
/// and version_solicitada = ?`.
pub fn buscar_fichaje(
    ctx: &Ctx<'_>,
    usuario: &str,
    fichaje_id: &str,
    tipo: &str,
    version: i64,
) -> Result<Option<OperacionFichaje>, ErrorRpc> {
    let fila: Option<(String, String)> = ctx
        .tx
        .query_row(
            "SELECT parametros, resultado FROM privado_operaciones_fichajes
             WHERE usuario_id = ?1 AND fichaje_id = ?2 AND tipo = ?3 AND version_solicitada = ?4",
            (usuario, fichaje_id, tipo, version),
            |f| Ok((f.get(0)?, f.get(1)?)),
        )
        .optional()?;
    Ok(fila.map(|(p, r)| OperacionFichaje {
        parametros: serde_json::from_str(&p).unwrap_or(Value::Null),
        resultado: serde_json::from_str(&r).unwrap_or(Value::Null),
    }))
}

/// `insert into operaciones_fichajes(usuario_id, fichaje_id, tipo, version_solicitada,
/// parametros, resultado)`.
pub fn registrar_fichaje(
    ctx: &Ctx<'_>,
    usuario: &str,
    fichaje_id: &str,
    tipo: &str,
    version: i64,
    parametros: &Value,
    resultado: &Value,
) -> Result<(), ErrorRpc> {
    ctx.tx.execute(
        "INSERT INTO privado_operaciones_fichajes(usuario_id, fichaje_id, tipo, version_solicitada, parametros, resultado, creado_en)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        (
            usuario,
            fichaje_id,
            tipo,
            version,
            jsonb::texto(parametros),
            jsonb::texto(resultado),
            ctx.ahora(),
        ),
    )?;
    Ok(())
}
