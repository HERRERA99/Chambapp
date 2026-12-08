//! `chambapp_boveda` -> `chambapp_private.boveda`: `crear_boveda`, `cambiar_clave` y
//! `restablecer_boveda`. El servidor guarda lo que la app cifra en el cliente (sal, iteraciones,
//! clave envuelta); nunca descifra.
//!
//! Rarezas del SQL conservadas:
//! * `BOVEDA_DATOS_INVALIDOS` por `generacion` se comprueba **antes** que la acción;
//! * un `p_accion` nulo no cae en `ACCION_NO_ADMITIDA` (`null not in (...)` es `NULL`): sigue
//!   por la rama de `cambiar_clave`;
//! * `crear_boveda` repetida e idéntica devuelve la bóveda guardada; distinta, `BOVEDA_EXISTENTE`.

use serde_json::{Value, json};

use crate::conexion::BaseDatos;
use crate::marco::Ctx;
use crate::pg::texto_de;
use crate::repo::{Valor, bovedas, credenciales, notas, perfiles};
use crate::rpc::args::{int4_de, int8_de, uuid_de};
use crate::rpc::error::ErrorRpc;
use crate::validar::cifrado::{es_sobre, es_uuid, sal_valida};

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// `POST /rest/v1/rpc/chambapp_boveda` con `{p_accion, p_datos}`.
pub fn boveda(
    bd: &BaseDatos,
    generacion: Option<&str>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    bd.escribir_rpc(generacion, |ctx| ejecutar(ctx, accion, datos))
}

/// `(p_datos->>'iteraciones') ~ '^[0-9]{6,8}$'` y `between 100000 and 10000000`.
fn iteraciones_validas(datos: &Value) -> bool {
    datos.get("iteraciones").is_some_and(Value::is_number)
        && texto_de(datos, "iteraciones").is_some_and(|t| {
            (6..=8).contains(&t.len())
                && t.bytes().all(|b| b.is_ascii_digit())
                && t.parse::<i64>()
                    .is_ok_and(|n| (100_000..=10_000_000).contains(&n))
        })
}

fn datos_de_clave_validos(datos: &Value) -> bool {
    datos
        .get("sal")
        .and_then(Value::as_str)
        .is_some_and(sal_valida)
        && iteraciones_validas(datos)
        && es_sobre(datos.get("clave_envuelta"), 200)
}

/// Cuerpo de la RPC dentro de una transacción ya abierta.
pub fn ejecutar(
    ctx: &Ctx<'_>,
    accion: Option<&str>,
    datos: Option<&Value>,
) -> Result<Value, ErrorRpc> {
    perfiles::bloquear(ctx)?;
    let u = ctx.usuario;
    let Some(datos) = datos.filter(|d| d.is_object() && es_uuid(d.get("generacion"))) else {
        return exc("BOVEDA_DATOS_INVALIDOS");
    };
    let fila = bovedas::obtener(ctx, u)?;
    let generacion = uuid_de(datos, "generacion")?;

    if accion == Some("restablecer_boveda") {
        if texto_de(datos, "confirmacion").as_deref() != Some("BORRAR") {
            return exc("CONFIRMACION_REQUERIDA");
        }
        let Some(fila) = fila.filter(|f| f.texto("generacion") == generacion.as_deref()) else {
            return exc("BOVEDA_CAMBIADA");
        };
        credenciales::eliminar_todas(ctx, u)?;
        notas::eliminar_cifradas(ctx, u)?;
        bovedas::eliminar(ctx, u)?;
        return Ok(json!({"restablecida": true, "generacion": fila.texto("generacion")}));
    }

    if !matches!(accion, None | Some("crear_boveda" | "cambiar_clave")) {
        return exc("ACCION_NO_ADMITIDA");
    }
    if !datos_de_clave_validos(datos) {
        return exc("BOVEDA_DATOS_INVALIDOS");
    }
    let sal = texto_de(datos, "sal");
    let iteraciones = int4_de(datos, "iteraciones")?;
    let clave = texto_de(datos, "clave_envuelta");

    if accion == Some("crear_boveda") {
        if let Some(f) = fila {
            // Un reintento idéntico devuelve la bóveda guardada.
            if f.texto("generacion") == generacion.as_deref()
                && f.texto("sal") == sal.as_deref()
                && f.entero("iteraciones") == iteraciones
                && f.texto("clave_envuelta") == clave.as_deref()
            {
                return Ok(f.a_json());
            }
            return exc("BOVEDA_EXISTENTE");
        }
        let mut nueva = bovedas::nueva(ctx);
        nueva.set("generacion", Valor::texto_opt(generacion));
        nueva.set("sal", Valor::texto_opt(sal));
        nueva.set("iteraciones", Valor::entero_opt(iteraciones));
        nueva.set("clave_envuelta", Valor::texto_opt(clave));
        return Ok(bovedas::insertar(ctx, nueva)?.a_json());
    }

    // cambiar_clave (y `p_accion` nulo).
    let Some(vieja) = fila.filter(|f| f.texto("generacion") == generacion.as_deref()) else {
        return exc("BOVEDA_CAMBIADA");
    };
    if vieja.entero("version") != int8_de(datos, "version")? {
        return exc("CONFLICTO_VERSION");
    }
    let mut nueva = vieja.clone();
    nueva.set("sal", Valor::texto_opt(sal));
    nueva.set("iteraciones", Valor::entero_opt(iteraciones));
    nueva.set("clave_envuelta", Valor::texto_opt(clave));
    nueva.set(
        "version",
        Valor::entero_opt(vieja.entero("version").map(|v| v + 1)),
    );
    nueva.set("actualizado_en", Valor::Entero(ctx.ahora()));
    Ok(bovedas::actualizar(ctx, nueva)?.a_json())
}
