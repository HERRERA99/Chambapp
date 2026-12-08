//! `chambapp_descansos` -> `chambapp_private.descansos`: `guardar_descanso` y `eliminar_descanso`.

use serde_json::Value;

use crate::conexion::BaseDatos;
use crate::marco::Ctx;
use crate::pg::{texto_de, tiene};
use crate::repo::{Fila, Valor, descansos, perfiles};
use crate::rpc::args::{int8_de, ts_de, uuid_de};
use crate::rpc::error::ErrorRpc;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// `POST /rest/v1/rpc/chambapp_descansos` con `{p_accion, p_datos}`.
pub fn descansos(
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
    let Some(datos) = datos.filter(|d| d.is_object()) else {
        return exc("DATOS_INVALIDOS");
    };
    match accion {
        Some("guardar_descanso") => guardar(ctx, datos),
        Some("eliminar_descanso") => eliminar(ctx, datos),
        _ => exc("ACCION_NO_ADMITIDA"),
    }
}

/// `nullif(btrim(p_datos->>'nota'), '')`.
fn nota_de(datos: &Value) -> Option<String> {
    texto_de(datos, "nota")
        .map(|n| n.trim_matches(' ').to_owned())
        .filter(|n| !n.is_empty())
}

fn guardar(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let u = ctx.usuario;
    let ini = ts_de(datos, "inicio_en")?;
    let fin = ts_de(datos, "fin_en")?;
    let (Some(ini), Some(fin)) = (ini, fin) else {
        return exc("FECHA_INICIO_INVALIDA");
    };
    if fin <= ini {
        return exc("FECHA_INICIO_INVALIDA");
    }
    if fin - ini > descansos::VEINTICUATRO_HORAS {
        return exc("DESCANSO_DEMASIADO_LARGO");
    }
    let id = uuid_de(datos, "id")?;
    if descansos::hay_solape(ctx, u, id.as_deref(), ini, fin)? {
        return exc("DESCANSOS_SOLAPADOS");
    }
    let nota = nota_de(datos);
    let ahora = ctx.ahora();
    if tiene(datos, "version") {
        let Some(vieja) = descansos::obtener(ctx, id.as_deref(), u)? else {
            return exc("DESCANSO_NO_DISPONIBLE");
        };
        if vieja.entero("version") != int8_de(datos, "version")? {
            return exc("CONFLICTO_VERSION");
        }
        let mut nueva = vieja.clone();
        nueva.set("inicio_en", Valor::Entero(ini));
        nueva.set("fin_en", Valor::Entero(fin));
        nueva.set("nota", Valor::texto_opt(nota));
        nueva.set(
            "version",
            Valor::entero_opt(vieja.entero("version").map(|v| v + 1)),
        );
        nueva.set("actualizado_en", Valor::Entero(ahora));
        descansos::actualizar(ctx, &nueva)?;
        return Ok(nueva.a_json());
    }
    let mut f = Fila::vacia(crate::catalogo::relacion("descansos").expect("descansos"));
    f.set(
        "id",
        Valor::Texto(id.clone().unwrap_or_else(|| ctx.id_nuevo())),
    );
    f.set("usuario_id", Valor::texto(u));
    f.set("inicio_en", Valor::Entero(ini));
    f.set("fin_en", Valor::Entero(fin));
    f.set("nota", Valor::texto_opt(nota));
    f.set("creado_en", Valor::Entero(ahora));
    f.set("actualizado_en", Valor::Entero(ahora));
    f.set("version", Valor::Entero(1));
    if let Some(nueva) = descansos::insertar_si_no_existe(ctx, &f)? {
        return Ok(nueva.a_json());
    }
    // Petición repetida: mismo id y mismo intervalo (la nota no se compara).
    match descansos::obtener(ctx, id.as_deref(), u)? {
        Some(existente)
            if existente.entero("inicio_en") == Some(ini)
                && existente.entero("fin_en") == Some(fin) =>
        {
            Ok(existente.a_json())
        }
        _ => exc("OPERACION_ID_REUTILIZADO"),
    }
}

fn eliminar(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let id = uuid_de(datos, "id")?;
    let version = int8_de(datos, "version")?;
    match descansos::eliminar(ctx, id.as_deref(), ctx.usuario, version)? {
        Some(fila) => Ok(fila.a_json()),
        None => exc("CONFLICTO_VERSION"),
    }
}
