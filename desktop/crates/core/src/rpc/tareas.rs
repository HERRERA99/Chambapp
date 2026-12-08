//! `crear_tarea` y `editar_tarea` (las de `chambapp_private.operar`, con Odoo).

use serde_json::Value;

use crate::marco::Ctx;
use crate::pg::{texto_de, tiene};
use crate::repo::{Valor, tareas};
use crate::rpc::args::{int4_de, int8_de, uuid_de};
use crate::rpc::error::ErrorRpc;
use crate::rpc::proyectos::archivado;

/// `crear_tarea`.
pub fn crear(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let mut f = tareas::nueva(ctx);
    f.set(
        "proyecto_id",
        Valor::texto_opt(uuid_de(datos, "proyecto_id")?),
    );
    f.set("titulo", Valor::texto_opt(texto_de(datos, "titulo")));
    f.set(
        "descripcion",
        Valor::texto_opt(texto_de(datos, "descripcion")),
    );
    f.set(
        "estado",
        Valor::Texto(texto_de(datos, "estado").unwrap_or_else(|| "pendiente".to_owned())),
    );
    f.set(
        "estimacion_minutos",
        Valor::entero_opt(int4_de(datos, "estimacion_minutos")?),
    );
    f.set("odoo_id", Valor::texto_opt(texto_de(datos, "odoo_id")));
    f.set("odoo_url", Valor::texto_opt(texto_de(datos, "odoo_url")));
    Ok(tareas::insertar(ctx, f)?.a_json())
}

/// `editar_tarea`.
pub fn editar(ctx: &Ctx<'_>, datos: &Value, ahora: i64) -> Result<Value, ErrorRpc> {
    let id = uuid_de(datos, "id")?;
    let Some(vieja) =
        tareas::obtener(ctx, id.as_deref(), ctx.usuario)?.filter(|t| t.es_nulo("eliminado_en"))
    else {
        return Err(ErrorRpc::excepcion("TAREA_NO_DISPONIBLE"));
    };
    if int8_de(datos, "version")? != vieja.entero("version") {
        return Err(ErrorRpc::excepcion("CONFLICTO_VERSION"));
    }
    let mut nueva = vieja.clone();
    for col in ["titulo", "descripcion", "estado"] {
        if tiene(datos, col) {
            nueva.set(col, Valor::texto_opt(texto_de(datos, col)));
        }
    }
    if tiene(datos, "estimacion_minutos") {
        nueva.set(
            "estimacion_minutos",
            Valor::entero_opt(int4_de(datos, "estimacion_minutos")?),
        );
    }
    if tiene(datos, "proyecto_id") {
        nueva.set(
            "proyecto_id",
            Valor::texto_opt(uuid_de(datos, "proyecto_id")?),
        );
    }
    for col in ["odoo_id", "odoo_url"] {
        if tiene(datos, col) {
            nueva.set(col, Valor::texto_opt(texto_de(datos, col)));
        }
    }
    nueva.set(
        "archivado_en",
        Valor::entero_opt(archivado(datos, vieja.entero("archivado_en"), ahora)?),
    );
    Ok(tareas::actualizar(ctx, &vieja, nueva)?.a_json())
}
