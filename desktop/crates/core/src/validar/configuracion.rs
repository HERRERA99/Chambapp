//! `validar_configuracion` (diferido) y `validar_dia_nuevo` (BEFORE INSERT de días).

use rusqlite::OptionalExtension;

use crate::marco::Ctx;
use crate::rpc::error::ErrorRpc;

/// La suma de los días de una configuración debe ser su total semanal
/// (`REPARTO_SEMANAL_INVALIDO`). Si la configuración no existe no hay nada que comprobar.
pub fn validar(ctx: &Ctx<'_>, configuracion_id: &str) -> Result<(), ErrorRpc> {
    let total: Option<i64> = ctx
        .tx
        .query_row(
            "SELECT minutos_semanales FROM configuraciones_semanales WHERE id = ?1",
            [configuracion_id],
            |f| f.get(0),
        )
        .optional()?;
    let Some(total) = total else { return Ok(()) };
    let suma: Option<i64> = ctx.tx.query_row(
        "SELECT SUM(minutos_objetivo) FROM dias_configuracion_semanal WHERE configuracion_id = ?1",
        [configuracion_id],
        |f| f.get(0),
    )?;
    if suma != Some(total) {
        return Err(ErrorRpc::excepcion("REPARTO_SEMANAL_INVALIDO"));
    }
    Ok(())
}

/// Un día nuevo no puede añadirse a una configuración que ya usa alguna jornada
/// (`CONFIGURACION_YA_UTILIZADA`).
pub fn dia_nuevo(ctx: &Ctx<'_>, configuracion_id: &str) -> Result<(), ErrorRpc> {
    let usada: Option<i64> = ctx
        .tx
        .query_row(
            "SELECT 1 FROM jornadas WHERE configuracion_id = ?1 LIMIT 1",
            [configuracion_id],
            |f| f.get(0),
        )
        .optional()?;
    if usada.is_some() {
        return Err(ErrorRpc::excepcion("CONFIGURACION_YA_UTILIZADA"));
    }
    Ok(())
}
