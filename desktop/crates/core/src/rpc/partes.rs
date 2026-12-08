//! `crear_parte` y `editar_parte`.

use serde_json::Value;

use crate::marco::Ctx;
use crate::pg::{texto_de, tiene};
use crate::repo::{Fila, Valor, jornadas, partes};
use crate::rpc::args::{bool_de, int8_de, ts_de, uuid_de};
use crate::rpc::error::ErrorRpc;
use crate::validar::zona::fecha_local;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// `(instante at time zone zona)::date`.
pub(crate) fn dia_de(micros: i64, zona: &str) -> Result<String, ErrorRpc> {
    fecha_local(micros, zona).ok_or_else(|| ErrorRpc::Tipo {
        code: "22008",
        mensaje: "timestamp out of range".into(),
        pista: None,
    })
}

/// `crear_parte`: intervalo completo, jornada del día local del perfil, redondeo del perfil.
pub fn crear(ctx: &Ctx<'_>, perfil: &Fila, datos: &Value) -> Result<Value, ErrorRpc> {
    let ini = ts_de(datos, "inicio_en")?;
    let fin = ts_de(datos, "fin_en")?;
    let (Some(ini), Some(fin)) = (ini, fin) else {
        return exc("INTERVALO_COMPLETO_REQUERIDO");
    };
    let zona = perfil.texto("zona_horaria").unwrap_or_default();
    let jornada = jornadas::obtener_o_crear(ctx, ctx.usuario, &dia_de(ini, zona)?, zona)?;
    let mut f = partes::nueva(ctx);
    f.set(
        "jornada_id",
        Valor::texto_opt(jornada.texto("id").map(str::to_owned)),
    );
    f.set("tarea_id", Valor::texto_opt(uuid_de(datos, "tarea_id")?));
    f.set("inicio_en", Valor::Entero(ini));
    f.set("fin_en", Valor::Entero(fin));
    f.set(
        "intervalo_redondeo_minutos",
        Valor::entero_opt(perfil.entero("intervalo_redondeo_minutos")),
    );
    f.set(
        "descripcion",
        Valor::texto_opt(texto_de(datos, "descripcion")),
    );
    f.set(
        "imputado_en_odoo",
        Valor::booleano(bool_de(datos, "imputado_en_odoo")?.unwrap_or(false)),
    );
    Ok(partes::insertar(ctx, f)?.a_json())
}

/// `editar_parte`: reubica en la jornada del nuevo día (con confirmación si cambia la zona).
pub fn editar(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let id = uuid_de(datos, "id")?;
    let Some(vieja) = partes::obtener(ctx, id.as_deref(), Some(ctx.usuario))?
        .filter(|p| p.es_nulo("eliminado_en"))
    else {
        return exc("PARTE_NO_DISPONIBLE");
    };
    if int8_de(datos, "version")? != vieja.entero("version") {
        return exc("CONFLICTO_VERSION");
    }
    let ini = if tiene(datos, "inicio_en") {
        ts_de(datos, "inicio_en")?
    } else {
        vieja.entero("inicio_en")
    };
    let fin = if tiene(datos, "fin_en") {
        ts_de(datos, "fin_en")?
    } else {
        vieja.entero("fin_en")
    };
    let mut jornada = jornadas::por_id(ctx, vieja.texto("jornada_id"), None)?;
    let zona = jornada
        .as_ref()
        .and_then(|j| j.texto("zona_horaria"))
        .map(str::to_owned);
    if let (Some(ini), Some(zona), Some(j)) = (ini, zona.as_deref(), jornada.as_ref()) {
        let fecha_destino = dia_de(ini, zona)?;
        if j.texto("fecha") != Some(fecha_destino.as_str()) {
            let destino = jornadas::obtener_o_crear(ctx, ctx.usuario, &fecha_destino, zona)?;
            let zona_destino = destino.texto("zona_horaria").unwrap_or_default().to_owned();
            if zona_destino != zona
                && texto_de(datos, "confirmar_zona").unwrap_or_default() != zona_destino
            {
                return Err(ErrorRpc::excepcion(format!(
                    "CONFIRMAR_CAMBIO_ZONA:{zona_destino}"
                )));
            }
            jornada = Some(destino);
        }
    }
    let mut nueva = vieja.clone();
    nueva.set("inicio_en", Valor::entero_opt(ini));
    nueva.set("fin_en", Valor::entero_opt(fin));
    nueva.set(
        "jornada_id",
        Valor::texto_opt(
            jornada
                .as_ref()
                .and_then(|j| j.texto("id"))
                .map(str::to_owned),
        ),
    );
    if tiene(datos, "imputado_en_odoo") {
        nueva.set(
            "imputado_en_odoo",
            Valor::entero_opt(bool_de(datos, "imputado_en_odoo")?.map(i64::from)),
        );
    }
    if tiene(datos, "tarea_id") {
        nueva.set("tarea_id", Valor::texto_opt(uuid_de(datos, "tarea_id")?));
    }
    if tiene(datos, "descripcion") {
        nueva.set(
            "descripcion",
            Valor::texto_opt(texto_de(datos, "descripcion")),
        );
    }
    Ok(partes::actualizar(ctx, &vieja, nueva)?.a_json())
}
