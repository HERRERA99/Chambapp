//! `chambapp_operar` -> `chambapp_private.operar` -> `operar_legacy`.
//!
//! Despacho (el de `operar`): las acciones de fichajes son del hito 4; `crear_tarea` y
//! `editar_tarea` las resuelve el propio `operar` (con `odoo_id` / `odoo_url`; las versiones de
//! `operar_legacy` son código inalcanzable por esta vía y no se portan); el resto pasa a
//! `operar_legacy`.

use serde_json::Value;

use crate::conexion::BaseDatos;
use crate::jsonb;
use crate::marco::Ctx;
use crate::pg::tiene;
use crate::repo::{Fila, operaciones, perfiles};
use crate::rpc::args::uuid_de;
use crate::rpc::error::ErrorRpc;
use crate::rpc::{cronometro, eliminar, partes, perfil, proyectos, semana, tareas};

/// Acciones de fichajes de `operar` (hito 4).
const ACCIONES_FICHAJES: [&str; 5] = [
    "fichar_entrada",
    "fichar_salida",
    "crear_fichaje",
    "editar_fichaje",
    "eliminar_fichaje",
];

/// `POST /rest/v1/rpc/chambapp_operar` con `{p_accion, p_datos}`.
///
/// `accion` es `None` si `p_accion` es `null`; `datos` es `None` si `p_datos` es `null`
/// (SQL `NULL`; si no se envía vale `{}`, lo resuelve quien llama).
pub fn operar(
    bd: &BaseDatos,
    generacion: Option<&str>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    bd.escribir_rpc(generacion, |ctx| ejecutar(ctx, accion, datos))
}

/// Cuerpo de `operar` dentro de una transacción ya abierta (lo usan las pruebas de los hitos
/// siguientes sin pasar por HTTP).
pub fn ejecutar(
    ctx: &Ctx<'_>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    let Some(datos) = datos.filter(|d| d.is_object()) else {
        return Err(ErrorRpc::excepcion("DATOS_INVALIDOS"));
    };
    let perfil = perfiles::bloquear(ctx)?;
    if accion.is_some_and(|a| ACCIONES_FICHAJES.contains(&a)) {
        // TODO(hito 4): fichar_entrada, fichar_salida, crear/editar/eliminar_fichaje
        // (`operar`, `validar_fichaje`, `operaciones_fichajes`).
        return Err(ErrorRpc::NoImplementada(format!(
            "ACCION_NO_IMPLEMENTADA: TODO(hito 4) la acción {} (fichajes) aún no está portada al escritorio",
            accion.unwrap_or_default()
        )));
    }
    match accion {
        Some("crear_tarea") => tareas::crear(ctx, datos),
        Some("editar_tarea") => tareas::editar(ctx, datos, ctx.ahora()),
        _ => legacy(ctx, &perfil, accion, datos),
    }
}

/// `chambapp_private.operar_legacy`.
fn legacy(
    ctx: &Ctx<'_>,
    perfil: &Fila,
    accion: Option<&str>,
    datos: &Value,
) -> Result<Value, ErrorRpc> {
    let u = ctx.usuario;
    // Idempotencia del cronómetro: misma operación -> misma respuesta.
    let mut operacion_id = None;
    if matches!(accion, Some("iniciar" | "detener")) {
        let oid = uuid_de(datos, "operacion_id")?
            .ok_or_else(|| ErrorRpc::excepcion("OPERACION_ID_REQUERIDO"))?;
        if let Some(op) = operaciones::buscar(ctx, u, &oid)? {
            if Some(op.tipo.as_str()) != accion || !jsonb::igual(&op.parametros, datos) {
                return Err(ErrorRpc::excepcion("OPERACION_ID_REUTILIZADO"));
            }
            return Ok(op.resultado);
        }
        operacion_id = Some(oid);
    }
    let ahora = ctx.ahora();
    if matches!(accion, Some("crear_parte" | "editar_parte"))
        && tiene(datos, "imputado_en_odoo")
        && !datos["imputado_en_odoo"].is_boolean()
    {
        return Err(ErrorRpc::excepcion("IMPUTACION_ODOO_INVALIDA"));
    }

    let (respuesta, parte_id) = match accion {
        Some("editar_perfil") => return perfil::editar(ctx, perfil, datos),
        Some("crear_proyecto") => return proyectos::crear(ctx, datos),
        Some("editar_proyecto") => return proyectos::editar(ctx, datos, ahora),
        Some("crear_configuracion_semanal") => return semana::crear_configuracion(ctx, datos),
        Some("generar_semana") => return semana::generar(ctx, perfil, datos),
        Some("editar_jornada") => return semana::editar_jornada(ctx, datos),
        Some("iniciar") => cronometro::iniciar(ctx, perfil, datos, ahora)?,
        Some("detener") => cronometro::detener(ctx, datos, ahora)?,
        Some("crear_parte") => return partes::crear(ctx, perfil, datos),
        Some("editar_parte") => return partes::editar(ctx, datos),
        Some(a @ ("eliminar_proyecto" | "eliminar_tarea" | "eliminar_parte")) => {
            return eliminar::eliminar(ctx, a, datos, ahora);
        }
        Some("consultar_operacion") => return cronometro::consultar_operacion(ctx, datos, ahora),
        Some("consultar_cronometro") => return cronometro::consultar_cronometro(ctx, ahora),
        _ => return Err(ErrorRpc::excepcion("ACCION_NO_ADMITIDA")),
    };
    // `iniciar` / `detener`: se registra la operación para poder repetirla.
    let oid = operacion_id.unwrap_or_default();
    operaciones::registrar(
        ctx,
        u,
        &oid,
        accion.unwrap_or_default(),
        datos,
        parte_id.as_deref(),
        &respuesta,
    )?;
    Ok(respuesta)
}
