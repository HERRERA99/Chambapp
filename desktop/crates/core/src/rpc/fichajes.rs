//! Acciones de fichajes de `chambapp_private.operar`: `fichar_entrada`, `fichar_salida`,
//! `crear_fichaje`, `editar_fichaje` y `eliminar_fichaje`.
//!
//! Idempotencia: cada operación se registra en `operaciones_fichajes` con la versión que pidió
//! (`0` para las que crean). Repetirla con los mismos parámetros devuelve la respuesta guardada;
//! con otros, `FICHAJE_ID_REUTILIZADO` (crear) o `CONFLICTO_VERSION` (el resto).

use serde_json::Value;

use crate::jsonb;
use crate::marco::Ctx;
use crate::pg::{texto_de, tiene};
use crate::repo::{Fila, Valor, fichajes, jornadas, operaciones};
use crate::rpc::args::{instante_fichaje, int8_de, uuid_de};
use crate::rpc::error::ErrorRpc;
use crate::rpc::partes::dia_de;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// Cuerpo de la rama de fichajes de `operar`. `perfil` es la fila ya bloqueada.
pub fn ejecutar(
    ctx: &Ctx<'_>,
    perfil: &Fila,
    accion: &str,
    datos: &Value,
) -> Result<Value, ErrorRpc> {
    let u = ctx.usuario;
    let ahora = ctx.ahora();
    let Some(entidad) = uuid_de(datos, "id")? else {
        return exc("FICHAJE_ID_REQUERIDO");
    };
    let esperado = if matches!(accion, "fichar_entrada" | "crear_fichaje") {
        0
    } else {
        match int8_de(datos, "version")? {
            Some(v) if v >= 1 => v,
            _ => return exc("CONFLICTO_VERSION"),
        }
    };
    if let Some(op) = operaciones::buscar_fichaje(ctx, u, &entidad, accion, esperado)? {
        if !jsonb::igual(&op.parametros, datos) {
            return exc(if esperado == 0 {
                "FICHAJE_ID_REUTILIZADO"
            } else {
                "CONFLICTO_VERSION"
            });
        }
        return Ok(op.resultado);
    }
    let zona = perfil.texto("zona_horaria").unwrap_or_default();

    let fichaje = if matches!(accion, "fichar_entrada" | "crear_fichaje") {
        if fichajes::existe(ctx, &entidad)? {
            return exc("FICHAJE_ID_REUTILIZADO");
        }
        let (ini, fin) = if accion == "fichar_entrada" {
            (Some(ahora), None)
        } else {
            let ini = instante_fichaje(texto_de(datos, "inicio_en").as_deref())?;
            let fin = instante_fichaje(texto_de(datos, "fin_en").as_deref())?;
            (ini, fin)
        };
        let Some(ini) = ini else {
            return exc("ENTRADA_REQUERIDA");
        };
        let jornada = jornadas::obtener_o_crear(ctx, u, &dia_de(ini, zona)?, zona)?;
        fichajes::insertar(
            ctx,
            &entidad,
            jornada.texto("id").unwrap_or_default(),
            ini,
            fin,
        )?
    } else {
        let Some(fichaje) = fichajes::obtener(ctx, &entidad, Some(u))? else {
            return exc("FICHAJE_NO_DISPONIBLE");
        };
        if !fichaje.es_nulo("eliminado_en") {
            if accion == "eliminar_fichaje" {
                return Ok(fichaje.a_json());
            }
            return exc("FICHAJE_NO_DISPONIBLE");
        }
        if Some(esperado) != fichaje.entero("version") {
            return exc("CONFLICTO_VERSION");
        }
        match accion {
            "fichar_salida" => {
                if fichaje.es_nulo("fin_en") {
                    let inicio = fichaje.entero("inicio_en").unwrap_or_default();
                    let mut nueva = fichaje.clone();
                    nueva.set("fin_en", Valor::Entero(ahora.max(inicio + 1)));
                    fichajes::actualizar(ctx, &fichaje, nueva)?
                } else {
                    fichaje
                }
            }
            "eliminar_fichaje" => {
                let mut nueva = fichaje.clone();
                nueva.set("eliminado_en", Valor::Entero(ahora));
                fichajes::actualizar(ctx, &fichaje, nueva)?
            }
            _ => editar(ctx, &fichaje, datos)?,
        }
    };
    let respuesta = fichaje.a_json();
    operaciones::registrar_fichaje(ctx, u, &entidad, accion, esperado, datos, &respuesta)?;
    Ok(respuesta)
}

/// `editar_fichaje`: reubica el fichaje en la jornada del nuevo día (con confirmación si la
/// jornada de destino tiene otra zona horaria).
fn editar(ctx: &Ctx<'_>, fichaje: &Fila, datos: &Value) -> Result<Fila, ErrorRpc> {
    let u = ctx.usuario;
    let ini = if tiene(datos, "inicio_en") {
        instante_fichaje(texto_de(datos, "inicio_en").as_deref())?
    } else {
        fichaje.entero("inicio_en")
    };
    let fin = if tiene(datos, "fin_en") {
        instante_fichaje(texto_de(datos, "fin_en").as_deref())?
    } else {
        fichaje.entero("fin_en")
    };
    let Some(ini) = ini else {
        return exc("ENTRADA_REQUERIDA");
    };
    let Some(mut jornada) = jornadas::por_id(ctx, fichaje.texto("jornada_id"), Some(u))? else {
        return exc("JORNADA_NO_DISPONIBLE");
    };
    let zona = jornada.texto("zona_horaria").unwrap_or_default().to_owned();
    let fecha_destino = dia_de(ini, &zona)?;
    if jornada.texto("fecha") != Some(fecha_destino.as_str()) {
        jornada = jornadas::obtener_o_crear(ctx, u, &fecha_destino, &zona)?;
        let zona_destino = jornada.texto("zona_horaria").unwrap_or_default();
        if zona_destino != zona
            && texto_de(datos, "confirmar_zona").unwrap_or_default() != zona_destino
        {
            return Err(ErrorRpc::excepcion(format!(
                "CONFIRMAR_CAMBIO_ZONA:{zona_destino}"
            )));
        }
    }
    let mut nueva = fichaje.clone();
    nueva.set("inicio_en", Valor::Entero(ini));
    nueva.set("fin_en", Valor::entero_opt(fin));
    nueva.set(
        "jornada_id",
        Valor::texto_opt(jornada.texto("id").map(str::to_owned)),
    );
    fichajes::actualizar(ctx, fichaje, nueva)
}
