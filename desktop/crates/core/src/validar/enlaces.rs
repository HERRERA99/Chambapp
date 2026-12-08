//! Triggers de notas y credenciales: `notas_cifrado_obligatorio` y `enlace_propio`.
//!
//! * `notas_cifrado_obligatorio` es de **solo escritura**: lo ejecutan `guardar_nota` (y, en
//!   Docker, cualquier `INSERT`/`UPDATE` de `notas`) pero no la restauración de copias, que
//!   admite notas en claro conviviendo con una bóveda (anexo §8).
//! * `enlace_propio` impide que una nota o una credencial apunten a un proyecto o tarea de otra
//!   cuenta (`ENLACE_AJENO`); un id que no existe en la nube se admite.

use rusqlite::OptionalExtension;

use crate::marco::Ctx;
use crate::repo::Fila;
use crate::rpc::error::ErrorRpc;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// Generación de la bóveda del usuario (`select generacion from bovedas where usuario_id = ?`).
pub fn generacion_boveda(ctx: &Ctx<'_>, usuario: &str) -> Result<Option<String>, ErrorRpc> {
    Ok(ctx
        .tx
        .query_row(
            "SELECT generacion FROM bovedas WHERE usuario_id = ?1",
            [usuario],
            |f| f.get::<_, String>(0),
        )
        .optional()?)
}

/// `chambapp_private.notas_cifrado_obligatorio` (BEFORE INSERT/UPDATE de `notas`): con bóveda
/// la nota debe ir cifrada (`NOTA_DEBE_CIFRARSE`) y con la generación vigente (`BOVEDA_CAMBIADA`).
pub fn nota_cifrada(ctx: &Ctx<'_>, nueva: &Fila) -> Result<(), ErrorRpc> {
    let vigente = generacion_boveda(ctx, nueva.texto("usuario_id").unwrap_or_default())?;
    if vigente.is_some() && nueva.es_nulo("cifrado") {
        return exc("NOTA_DEBE_CIFRARSE");
    }
    if !nueva.es_nulo("cifrado") && nueva.texto("boveda_generacion") != vigente.as_deref() {
        return exc("BOVEDA_CAMBIADA");
    }
    Ok(())
}

/// `enlace_propio` sobre `nota_proyectos` y `credenciales`: el proyecto, si existe, es del usuario.
pub fn enlace_proyecto(ctx: &Ctx<'_>, proyecto_id: &str, usuario: &str) -> Result<(), ErrorRpc> {
    let ajeno: Option<i64> = ctx
        .tx
        .query_row(
            "SELECT 1 FROM proyectos WHERE id = ?1 AND usuario_id <> ?2",
            (proyecto_id, usuario),
            |f| f.get(0),
        )
        .optional()?;
    if ajeno.is_some() {
        return exc("ENLACE_AJENO");
    }
    Ok(())
}

/// `enlace_propio` sobre `nota_tareas`: la tarea, si existe, es del usuario.
pub fn enlace_tarea(ctx: &Ctx<'_>, tarea_id: &str, usuario: &str) -> Result<(), ErrorRpc> {
    let ajeno: Option<i64> = ctx
        .tx
        .query_row(
            "SELECT 1 FROM tareas WHERE id = ?1 AND usuario_id <> ?2",
            (tarea_id, usuario),
            |f| f.get(0),
        )
        .optional()?;
    if ajeno.is_some() {
        return exc("ENLACE_AJENO");
    }
    Ok(())
}
