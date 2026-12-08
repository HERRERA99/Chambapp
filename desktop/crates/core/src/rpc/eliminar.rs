//! `eliminar_proyecto`, `eliminar_tarea` y `eliminar_parte`: bajas lógicas con cascada.

use serde_json::Value;

use crate::marco::Ctx;
use crate::repo::{Valor, partes, proyectos, tareas};
use crate::rpc::args::{bool_de, int8_de, uuid_de};
use crate::rpc::error::ErrorRpc;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// Baja de un proyecto, una tarea o un parte. Idempotente si ya estaba eliminado (devuelve la
/// fila sin comprobar la versión). Las bajas de proyecto y tarea exigen `confirmar_cascada`; si
/// hay un cronómetro abierto en lo que se borra, hace falta `descartar_activo`.
pub fn eliminar(ctx: &Ctx<'_>, accion: &str, datos: &Value, ahora: i64) -> Result<Value, ErrorRpc> {
    let u = ctx.usuario;
    let entidad = uuid_de(datos, "id")?;
    let esperado = int8_de(datos, "version")?;
    let descartado = bool_de(datos, "descartar_activo")?.unwrap_or(false);
    let id = entidad.as_deref();

    // Fila, error si no existe, y devolución idempotente si ya está eliminada.
    let (fila, no_disponible) = match accion {
        "eliminar_proyecto" => (proyectos::obtener(ctx, id, u)?, "PROYECTO_NO_DISPONIBLE"),
        "eliminar_tarea" => (tareas::obtener(ctx, id, u)?, "TAREA_NO_DISPONIBLE"),
        _ => (partes::obtener(ctx, id, Some(u))?, "PARTE_NO_DISPONIBLE"),
    };
    let Some(fila) = fila else {
        return exc(no_disponible);
    };
    if !fila.es_nulo("eliminado_en") {
        return Ok(fila.a_json());
    }
    if esperado != fila.entero("version") {
        return exc("CONFLICTO_VERSION");
    }
    if accion != "eliminar_parte" && bool_de(datos, "confirmar_cascada")? != Some(true) {
        return exc("CONFIRMACION_CASCADA_REQUERIDA");
    }
    let id = id.unwrap_or_default();
    let (partes_afectados, activos) = match accion {
        "eliminar_parte" => ("id = ?2", "h.id = ?2"),
        "eliminar_tarea" => ("tarea_id = ?2", "t.id = ?2"),
        _ => (
            "tarea_id IN (SELECT id FROM tareas WHERE proyecto_id = ?2 AND usuario_id = ?1)",
            "t.proyecto_id = ?2",
        ),
    };
    if !descartado {
        let hay: Option<i64> = {
            use rusqlite::OptionalExtension;
            ctx.tx
                .query_row(
                    &format!(
                        "SELECT 1 FROM partes_horas h JOIN tareas t ON t.id = h.tarea_id
                         WHERE h.usuario_id = ?1 AND h.fin_en IS NULL AND h.eliminado_en IS NULL
                           AND ({activos}) LIMIT 1"
                    ),
                    (u, id),
                    |f| f.get(0),
                )
                .optional()?
        };
        if hay.is_some() {
            return exc("DETENER_O_DESCARTAR_ACTIVO");
        }
    }
    partes::eliminar_donde(ctx, partes_afectados, u, id, ahora)?;
    if accion == "eliminar_parte" {
        let parte = partes::obtener(ctx, Some(id), None)?;
        return Ok(parte.map_or(Value::Null, |p| p.a_json()));
    }
    // Tareas: la propia, o todas las del proyecto.
    let candidatas = if accion == "eliminar_tarea" {
        vec![fila.clone()]
    } else {
        crate::repo::Fila::leer_todas(
            ctx.tx,
            crate::catalogo::relacion("tareas").expect("tareas"),
            "WHERE usuario_id = ?1 AND eliminado_en IS NULL AND proyecto_id = ?2 ORDER BY creado_en, id",
            &[Valor::texto(u), Valor::texto(id)],
        )?
    };
    for vieja in candidatas {
        if vieja.es_nulo("eliminado_en") {
            let mut nueva = vieja.clone();
            nueva.set("eliminado_en", Valor::Entero(ahora));
            tareas::actualizar(ctx, &vieja, nueva)?;
        }
    }
    if accion == "eliminar_tarea" {
        let t = tareas::obtener(ctx, Some(id), u)?;
        return Ok(t.map_or(Value::Null, |t| t.a_json()));
    }
    let vieja = proyectos::obtener(ctx, Some(id), u)?.unwrap_or(fila);
    let mut nueva = vieja.clone();
    nueva.set("eliminado_en", Valor::Entero(ahora));
    Ok(proyectos::actualizar(ctx, &vieja, nueva)?.a_json())
}
