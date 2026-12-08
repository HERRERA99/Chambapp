//! `chambapp_private.validar_arbol` (trigger diferido de proyectos, tareas y partes).

use rusqlite::OptionalExtension;

use crate::marco::Ctx;
use crate::rpc::error::ErrorRpc;

/// Ningún hijo vivo bajo un padre eliminado, ni parte en curso bajo tarea o proyecto archivados.
pub fn validar(ctx: &Ctx<'_>, usuario: &str) -> Result<(), ErrorRpc> {
    let tareas_vivas_bajo_proyecto_eliminado: Option<i64> = ctx
        .tx
        .query_row(
            "SELECT 1 FROM tareas t JOIN proyectos p ON p.id = t.proyecto_id
             WHERE t.usuario_id = ?1 AND t.eliminado_en IS NULL AND p.eliminado_en IS NOT NULL LIMIT 1",
            [usuario],
            |f| f.get(0),
        )
        .optional()?;
    let partes_mal: Option<i64> = ctx
        .tx
        .query_row(
            "SELECT 1 FROM partes_horas h JOIN tareas t ON t.id = h.tarea_id
             JOIN proyectos p ON p.id = t.proyecto_id
             WHERE h.usuario_id = ?1 AND h.eliminado_en IS NULL
               AND (t.eliminado_en IS NOT NULL OR p.eliminado_en IS NOT NULL
                    OR (h.fin_en IS NULL AND (t.archivado_en IS NOT NULL OR p.archivado_en IS NOT NULL)))
             LIMIT 1",
            [usuario],
            |f| f.get(0),
        )
        .optional()?;
    if tareas_vivas_bajo_proyecto_eliminado.is_some() || partes_mal.is_some() {
        return Err(ErrorRpc::excepcion(
            "HIJOS_ACTIVOS_EN_PADRE_ELIMINADO_O_ARCHIVADO",
        ));
    }
    Ok(())
}
