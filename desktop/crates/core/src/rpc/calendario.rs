//! `chambapp_calendario`: `guardar_ausencia`, `eliminar_ausencia` y `sincronizar_festivos`.
//!
//! La función de Postgres no toma el bloqueo del perfil (solo un `pg_advisory_xact_lock`, que el
//! escritor único hace innecesario) y su mensaje `Ausencia no disponible` es literal.

use serde_json::{Value, json};

use crate::conexion::BaseDatos;
use crate::marco::Ctx;
use crate::pg::{texto_de, tiene};
use crate::repo::{Valor, ausencias};
use crate::rpc::args::{fecha_de, int4_de, int8_de, uuid_de};
use crate::rpc::error::ErrorRpc;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// `POST /rest/v1/rpc/chambapp_calendario` con `{p_accion, p_datos}`.
pub fn calendario(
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
    let Some(datos) = datos.filter(|d| d.is_object()) else {
        return exc("DATOS_INVALIDOS");
    };
    match accion {
        Some("guardar_ausencia") => guardar(ctx, datos),
        Some("eliminar_ausencia") => eliminar(ctx, datos),
        Some("sincronizar_festivos") => sincronizar(ctx, datos),
        _ => exc("ACCION_NO_ADMITIDA"),
    }
}

/// `btrim(p_datos->>clave)` (solo recorta espacios).
fn btrim_de(datos: &Value, clave: &str) -> Option<String> {
    texto_de(datos, clave).map(|t| t.trim_matches(' ').to_owned())
}

fn guardar(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let u = ctx.usuario;
    let tipo = texto_de(datos, "tipo");
    let propios = tipo.as_deref() == Some("asuntos_propios");
    let minutos = if propios {
        int4_de(datos, "minutos")?
    } else {
        None
    };
    if propios && minutos.is_none() {
        return exc("MINUTOS_REQUERIDOS");
    }
    if tiene(datos, "version") {
        let id = uuid_de(datos, "id")?;
        let Some(vieja) = ausencias::obtener(ctx, id.as_deref(), u)? else {
            return exc("Ausencia no disponible");
        };
        if vieja.entero("version") != int8_de(datos, "version")? {
            return exc("CONFLICTO_VERSION");
        }
        let mut nueva = vieja.clone();
        nueva.set("titulo", Valor::texto_opt(btrim_de(datos, "titulo")));
        nueva.set("tipo", Valor::texto_opt(tipo));
        nueva.set("inicio", Valor::texto_opt(fecha_de(datos, "inicio")?));
        nueva.set("fin", Valor::texto_opt(fecha_de(datos, "fin")?));
        nueva.set("minutos", Valor::entero_opt(minutos));
        nueva.set("fuente", Valor::texto("manual"));
        nueva.set("ambito", Valor::Nulo);
        return Ok(ausencias::actualizar(ctx, &vieja, nueva)?.a_json());
    }
    let id = uuid_de(datos, "id")?;
    let mut f = ausencias::por_defecto(ctx);
    f.set("id", Valor::texto_opt(id.clone()));
    f.set("usuario_id", Valor::texto(u));
    f.set("titulo", Valor::texto_opt(btrim_de(datos, "titulo")));
    f.set("tipo", Valor::texto_opt(tipo.clone()));
    let inicio = fecha_de(datos, "inicio")?;
    let fin = fecha_de(datos, "fin")?;
    f.set("inicio", Valor::texto_opt(inicio.clone()));
    f.set("fin", Valor::texto_opt(fin.clone()));
    f.set("minutos", Valor::entero_opt(minutos));
    if let Some(nueva) = ausencias::insertar_si_no_existe(ctx, &f)? {
        return Ok(nueva.a_json());
    }
    // Petición repetida: mismo id y mismo contenido.
    match ausencias::obtener(ctx, id.as_deref(), u)? {
        Some(e)
            if e.texto("titulo") == btrim_de(datos, "titulo").as_deref()
                && e.texto("tipo") == tipo.as_deref()
                && e.texto("inicio") == inicio.as_deref()
                && e.texto("fin") == fin.as_deref()
                && e.entero("minutos") == minutos =>
        {
            Ok(e.a_json())
        }
        _ => exc("OPERACION_ID_REUTILIZADO"),
    }
}

fn eliminar(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let id = uuid_de(datos, "id")?;
    let version = int8_de(datos, "version")?;
    match ausencias::eliminar(ctx, id.as_deref(), ctx.usuario, version)? {
        Some(fila) => Ok(fila.a_json()),
        None => exc("CONFLICTO_VERSION"),
    }
}

/// `^[A-Z]{2}(:[A-Z0-9-]{1,12})?$`.
fn ambito_valido(a: &str) -> bool {
    let b = a.as_bytes();
    if b.len() < 2 || !b[..2].iter().all(u8::is_ascii_uppercase) {
        return false;
    }
    if b.len() == 2 {
        return true;
    }
    b[2] == b':'
        && (1..=12).contains(&(b.len() - 3))
        && b[3..]
            .iter()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || *c == b'-')
}

fn sincronizar(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let u = ctx.usuario;
    let ambito = texto_de(datos, "ambito");
    let anio = int4_de(datos, "anio")?;
    let festivos = datos.get("festivos").and_then(Value::as_array);
    let (Some(ambito), Some(anio), Some(festivos)) = (ambito, anio, festivos) else {
        return exc("DATOS_INVALIDOS");
    };
    if !ambito_valido(&ambito) || !(1900..=2100).contains(&anio) || festivos.len() > 100 {
        return exc("DATOS_INVALIDOS");
    }
    let mut cantidad = 0_i64;
    for dato in festivos {
        let fecha = fecha_de(dato, "fecha")?;
        let anio_fecha = fecha
            .as_deref()
            .and_then(|f| f.get(..4)?.parse::<i64>().ok());
        if anio_fecha != Some(anio) {
            return exc("DATOS_INVALIDOS");
        }
        let ahora = ctx.ahora();
        let mut f = ausencias::por_defecto(ctx);
        f.set("id", Valor::Texto(ctx.id_nuevo()));
        f.set("usuario_id", Valor::texto(u));
        f.set("titulo", Valor::texto_opt(btrim_de(dato, "titulo")));
        f.set("tipo", Valor::texto("festivo"));
        f.set("inicio", Valor::texto_opt(fecha.clone()));
        f.set("fin", Valor::texto_opt(fecha));
        f.set("fuente", Valor::texto("nager"));
        f.set("ambito", Valor::Texto(ambito.clone()));
        f.set("creado_en", Valor::Entero(ahora));
        f.set("actualizado_en", Valor::Entero(ahora));
        ausencias::upsert_festivo(ctx, &f)?;
        cantidad += 1;
    }
    Ok(json!({"sincronizados": cantidad}))
}

#[cfg(test)]
mod tests {
    use super::ambito_valido;

    #[test]
    fn ambitos() {
        for ok in ["ES", "ES:CT", "ES:CT-1", "ES:ABCDEFGHIJKL"] {
            assert!(ambito_valido(ok), "{ok}");
        }
        for mal in [
            "",
            "E",
            "es",
            "ESP",
            "ES:",
            "ES:ABCDEFGHIJKLM",
            "ES:ct",
            "ES-CT",
            "ES:C T",
        ] {
            assert!(!ambito_valido(mal), "{mal}");
        }
    }
}
