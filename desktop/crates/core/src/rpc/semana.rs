//! `crear_configuracion_semanal`, `generar_semana` y `editar_jornada`.

use serde_json::Value;

use crate::marco::Ctx;
use crate::pg::{a_int4, texto_de, texto_valor, tiene};
use crate::repo::{Fila, Valor, configuraciones, jornadas};
use crate::rpc::args::{fecha_de, int4_de, int8_de, uuid_de};
use crate::rpc::error::ErrorRpc;
use crate::validar::zona::{dia_iso, sumar_dias};

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// `array_agg(value::integer order by value::integer) from jsonb_array_elements_text(p_datos -> 'dias')`.
/// Los `NULL` van al final; una clave ausente no produce filas.
fn dias_de(datos: &Value) -> Result<Vec<Option<i64>>, ErrorRpc> {
    let elementos = match datos.get("dias") {
        None => return Ok(Vec::new()),
        Some(Value::Array(a)) => a,
        Some(Value::Object(_)) => {
            return Err(ErrorRpc::Tipo {
                code: "22023",
                mensaje: "cannot extract elements from an object".into(),
                pista: None,
            });
        }
        Some(_) => {
            return Err(ErrorRpc::Tipo {
                code: "22023",
                mensaje: "cannot extract elements from a scalar".into(),
                pista: None,
            });
        }
    };
    let mut dias = elementos
        .iter()
        .map(|e| texto_valor(e).as_deref().map(a_int4).transpose())
        .collect::<Result<Vec<_>, _>>()?;
    dias.sort_by(|a, b| match (a, b) {
        (Some(x), Some(y)) => x.cmp(y),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => std::cmp::Ordering::Equal,
    });
    Ok(dias)
}

/// `crear_configuracion_semanal`.
pub fn crear_configuracion(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let minutos = int4_de(datos, "minutos_semanales")?;
    let dias = dias_de(datos)?;
    let n = i64::try_from(dias.len()).unwrap_or(i64::MAX);
    let validos: Vec<i64> = dias.iter().flatten().copied().collect();
    let mut distintos = validos.clone();
    distintos.dedup();
    if !(1..=7).contains(&n)
        || validos.iter().any(|d| !(1..=7).contains(d))
        || i64::try_from(distintos.len()).unwrap_or(-1) != n
    {
        return exc("DIAS_INVALIDOS");
    }
    let minutos = match minutos {
        Some(m) if m >= n => m,
        _ => return exc("TOTAL_SEMANAL_INVALIDO"),
    };
    let vigente_desde = fecha_de(datos, "vigente_desde")?;
    let configuracion = configuraciones::insertar(ctx, Some(minutos), vigente_desde)?;
    let cid = configuracion.texto("id").unwrap_or_default().to_owned();
    for (i, dia) in validos.iter().enumerate() {
        let pos = i64::try_from(i + 1).unwrap_or(i64::MAX);
        let objetivo = if tiene(datos, "reparto") {
            match datos.get("reparto") {
                Some(Value::Object(o)) => o
                    .get(&dia.to_string())
                    .and_then(texto_valor)
                    .as_deref()
                    .map(a_int4)
                    .transpose()?,
                _ => None,
            }
        } else {
            Some(minutos / n + i64::from(pos <= minutos % n))
        };
        configuraciones::insertar_dia(ctx, &cid, *dia, objetivo)?;
    }
    // Validación inmediata (da un error útil aunque el trigger diferido también la haría).
    let suma: Option<i64> = ctx.tx.query_row(
        "SELECT SUM(minutos_objetivo) FROM dias_configuracion_semanal WHERE configuracion_id = ?1",
        [&cid],
        |f| f.get(0),
    )?;
    if suma != Some(minutos) {
        return exc("REPARTO_SEMANAL_INVALIDO");
    }
    Ok(configuracion.a_json())
}

/// `generar_semana`.
pub fn generar(ctx: &Ctx<'_>, perfil: &Fila, datos: &Value) -> Result<Value, ErrorRpc> {
    let lunes = fecha_de(datos, "lunes")?;
    let Some(lunes) = lunes.filter(|l| dia_iso(l) == Some(1)) else {
        return exc("LUNES_REQUERIDO");
    };
    let Some(cid) = configuraciones::vigente_para(ctx, ctx.usuario, &lunes)? else {
        return exc("CONFIGURACION_SEMANAL_REQUERIDA");
    };
    let zona = perfil.texto("zona_horaria").unwrap_or_default().to_owned();
    for dia in configuraciones::dias(ctx, &cid)? {
        let fecha = sumar_dias(&lunes, dia - 1).unwrap_or_default();
        jornadas::obtener_o_crear(ctx, ctx.usuario, &fecha, &zona)?;
    }
    let fin = sumar_dias(&lunes, 6).unwrap_or_default();
    let filas = Fila::leer_todas(
        ctx.tx,
        crate::catalogo::relacion("jornadas").expect("jornadas"),
        "WHERE usuario_id = ?1 AND fecha BETWEEN ?2 AND ?3 ORDER BY fecha",
        &[
            Valor::texto(ctx.usuario),
            Valor::Texto(lunes),
            Valor::Texto(fin),
        ],
    )?;
    let lista = if filas.is_empty() {
        Value::Null
    } else {
        Value::Array(filas.iter().map(Fila::a_json).collect())
    };
    Ok(serde_json::json!({ "jornadas": lista }))
}

/// `editar_jornada`.
pub fn editar_jornada(ctx: &Ctx<'_>, datos: &Value) -> Result<Value, ErrorRpc> {
    let id = uuid_de(datos, "id")?;
    let Some(vieja) = jornadas::por_id(ctx, id.as_deref(), Some(ctx.usuario))? else {
        return exc("JORNADA_NO_DISPONIBLE");
    };
    if int8_de(datos, "version")? != vieja.entero("version") {
        return exc("CONFLICTO_VERSION");
    }
    let mut nueva = vieja.clone();
    if tiene(datos, "minutos_objetivo") {
        nueva.set(
            "minutos_objetivo",
            Valor::entero_opt(int4_de(datos, "minutos_objetivo")?),
        );
    }
    if tiene(datos, "notas") {
        nueva.set("notas", Valor::texto_opt(texto_de(datos, "notas")));
    }
    Ok(jornadas::actualizar(ctx, &vieja, nueva)?.a_json())
}
