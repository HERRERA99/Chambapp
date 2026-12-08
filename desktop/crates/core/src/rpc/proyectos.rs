//! `crear_proyecto` y `editar_proyecto`.

use serde_json::Value;

use crate::marco::Ctx;
use crate::pg::{texto_de, tiene};
use crate::repo::{Valor, proyectos};
use crate::rpc::args::{bool_de, int4_de, int8_de, uuid_de};
use crate::rpc::error::ErrorRpc;

/// `archivado_en` según `archivado`: `true` conserva o fija `ahora`; `false`/`null` lo limpia.
pub(crate) fn archivado(
    datos: &Value,
    actual: Option<i64>,
    ahora: i64,
) -> Result<Option<i64>, ErrorRpc> {
    if !tiene(datos, "archivado") {
        return Ok(actual);
    }
    Ok(if bool_de(datos, "archivado")? == Some(true) {
        Some(actual.unwrap_or(ahora))
    } else {
        None
    })
}

/// `crear_proyecto`.
pub fn crear(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let mut f = proyectos::nueva(ctx);
    f.set("nombre", Valor::texto_opt(texto_de(datos, "nombre")));
    f.set(
        "descripcion",
        Valor::texto_opt(texto_de(datos, "descripcion")),
    );
    f.set("cliente", Valor::texto_opt(texto_de(datos, "cliente")));
    f.set(
        "presupuesto_minutos",
        Valor::entero_opt(int4_de(datos, "presupuesto_minutos")?),
    );
    Ok(proyectos::insertar(ctx, f)?.a_json())
}

/// `editar_proyecto`.
pub fn editar(ctx: &Ctx<'_>, datos: &Value, ahora: i64) -> Result<Value, ErrorRpc> {
    let id = uuid_de(datos, "id")?;
    let Some(vieja) =
        proyectos::obtener(ctx, id.as_deref(), ctx.usuario)?.filter(|p| p.es_nulo("eliminado_en"))
    else {
        return Err(ErrorRpc::excepcion("PROYECTO_NO_DISPONIBLE"));
    };
    if int8_de(datos, "version")? != vieja.entero("version") {
        return Err(ErrorRpc::excepcion("CONFLICTO_VERSION"));
    }
    let mut nueva = vieja.clone();
    if tiene(datos, "nombre") {
        nueva.set("nombre", Valor::texto_opt(texto_de(datos, "nombre")));
    }
    if tiene(datos, "descripcion") {
        nueva.set(
            "descripcion",
            Valor::texto_opt(texto_de(datos, "descripcion")),
        );
    }
    if tiene(datos, "cliente") {
        nueva.set("cliente", Valor::texto_opt(texto_de(datos, "cliente")));
    }
    if tiene(datos, "presupuesto_minutos") {
        nueva.set(
            "presupuesto_minutos",
            Valor::entero_opt(int4_de(datos, "presupuesto_minutos")?),
        );
    }
    nueva.set(
        "archivado_en",
        Valor::entero_opt(archivado(datos, vieja.entero("archivado_en"), ahora)?),
    );
    Ok(proyectos::actualizar(ctx, &vieja, nueva)?.a_json())
}
