//! `chambapp_credenciales` -> `chambapp_private.credenciales`: `guardar_credencial` y
//! `eliminar_credencial`. El servidor solo guarda el sobre cifrado (<= 256 KiB) asociado a un
//! proyecto y a la generación vigente de la bóveda.
//!
//! Rarezas conservadas: un proyecto que la nube no conoce se admite (vive en el navegador);
//! solo se rechaza uno ajeno o borrado (`PROYECTO_NO_DISPONIBLE`). Un reintento sin `version`
//! con el mismo cifrado y proyecto devuelve la fila guardada (no la toca).

use rusqlite::OptionalExtension;
use serde_json::Value;

use crate::conexion::BaseDatos;
use crate::marco::Ctx;
use crate::pg::{texto_de, tiene};
use crate::repo::{Valor, credenciales, perfiles};
use crate::rpc::args::{int8_de, uuid_de};
use crate::rpc::error::ErrorRpc;
use crate::validar::cifrado::{es_uuid, sobre_valido};
use crate::validar::enlaces::generacion_boveda;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// `POST /rest/v1/rpc/chambapp_credenciales` con `{p_accion, p_datos}`.
pub fn credenciales(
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
    let u = ctx.usuario;
    let Some(datos) = datos.filter(|d| d.is_object() && es_uuid(d.get("id"))) else {
        return exc("CREDENCIAL_DATOS_INVALIDOS");
    };
    let id = uuid_de(datos, "id")?.unwrap_or_default();
    let fila = credenciales::obtener(ctx, &id, u)?;

    if accion == Some("eliminar_credencial") {
        let Some(fila) = fila else {
            return exc("CREDENCIAL_NO_DISPONIBLE");
        };
        if fila.entero("version") != int8_de(datos, "version")? {
            return exc("CONFLICTO_VERSION");
        }
        credenciales::eliminar(ctx, &id, u)?;
        return Ok(fila.a_json());
    }
    if accion != Some("guardar_credencial") {
        return exc("ACCION_NO_ADMITIDA");
    }

    let cifrado_valido = datos
        .get("cifrado")
        .and_then(Value::as_str)
        .is_some_and(sobre_valido);
    if !es_uuid(datos.get("proyecto_id"))
        || !es_uuid(datos.get("boveda_generacion"))
        || !cifrado_valido
    {
        return exc("CREDENCIAL_DATOS_INVALIDOS");
    }
    let cifrado = texto_de(datos, "cifrado");
    if cifrado.as_deref().is_some_and(|c| c.len() > 262_144) {
        return exc("CREDENCIAL_DEMASIADO_GRANDE");
    }
    let vigente = generacion_boveda(ctx, u)?;
    if vigente != uuid_de(datos, "boveda_generacion")? {
        return exc("BOVEDA_CAMBIADA");
    }
    let proyecto = uuid_de(datos, "proyecto_id")?.unwrap_or_default();

    if tiene(datos, "version") {
        let Some(vieja) = fila.as_ref() else {
            return exc("CREDENCIAL_NO_DISPONIBLE");
        };
        if vieja.entero("version") != int8_de(datos, "version")? {
            return exc("CONFLICTO_VERSION");
        }
    } else if let Some(f) = fila.as_ref() {
        if f.texto("cifrado") != cifrado.as_deref() || f.texto("proyecto_id") != Some(&proyecto) {
            return exc("CREDENCIAL_ID_REUTILIZADO");
        }
        return Ok(f.a_json());
    }

    // El proyecto es uno vivo de esta cuenta o uno que la nube no conoce.
    let no_disponible: Option<i64> = ctx
        .tx
        .query_row(
            "SELECT 1 FROM proyectos WHERE id = ?1 AND (usuario_id <> ?2 OR eliminado_en IS NOT NULL)",
            (&proyecto, u),
            |f| f.get(0),
        )
        .optional()?;
    if no_disponible.is_some() {
        return exc("PROYECTO_NO_DISPONIBLE");
    }

    match fila {
        None => {
            let mut nueva = credenciales::nueva(ctx);
            nueva.set("id", Valor::Texto(id));
            nueva.set("proyecto_id", Valor::Texto(proyecto));
            nueva.set("boveda_generacion", Valor::texto_opt(vigente));
            nueva.set("cifrado", Valor::texto_opt(cifrado));
            Ok(credenciales::insertar(ctx, nueva)?.a_json())
        }
        Some(vieja) => {
            let mut nueva = vieja.clone();
            nueva.set("proyecto_id", Valor::Texto(proyecto));
            nueva.set("boveda_generacion", Valor::texto_opt(vigente));
            nueva.set("cifrado", Valor::texto_opt(cifrado));
            Ok(credenciales::actualizar(ctx, &vieja, nueva)?.a_json())
        }
    }
}
