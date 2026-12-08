//! Repositorio de `jornadas`: `validar_fila` y `obtener_jornada` (la crea si no existe).

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, configuraciones,
};
use crate::rpc::error::ErrorRpc;
use crate::validar;
use crate::validar::zona::{dia_iso, lunes_de};

pub const NULABLES: &[&str] = &["configuracion_id", "notas"];

/// Restricciones `CHECK` de `jornadas`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "jornadas_minutos_objetivo_check",
        ok: |f| f.entero("minutos_objetivo").is_none_or(|n| n >= 0),
    },
    Comprobacion {
        nombre: "jornadas_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// `select * from jornadas where usuario_id = ? and fecha = ?`.
pub fn por_fecha(ctx: &Ctx<'_>, usuario: &str, fecha: &str) -> Result<Option<Fila>, ErrorRpc> {
    Fila::leer(
        ctx.tx,
        relacion("jornadas").expect("jornadas"),
        "WHERE usuario_id = ? AND fecha = ?",
        &[Valor::texto(usuario), Valor::texto(fecha)],
    )
}

/// `select * from jornadas where id = ?` (con o sin filtro de usuario).
pub fn por_id(
    ctx: &Ctx<'_>,
    id: Option<&str>,
    usuario: Option<&str>,
) -> Result<Option<Fila>, ErrorRpc> {
    let Some(id) = id else { return Ok(None) };
    match usuario {
        Some(u) => Fila::leer(
            ctx.tx,
            relacion("jornadas").expect("jornadas"),
            "WHERE id = ? AND usuario_id = ?",
            &[Valor::texto(id), Valor::texto(u)],
        ),
        None => Fila::leer(
            ctx.tx,
            relacion("jornadas").expect("jornadas"),
            "WHERE id = ?",
            &[Valor::texto(id)],
        ),
    }
}

/// `chambapp_private.obtener_jornada(usuario, fecha, zona)`: la jornada del día, o la crea con
/// la configuración semanal vigente y el objetivo de ese día (0 si no hay).
pub fn obtener_o_crear(
    ctx: &Ctx<'_>,
    usuario: &str,
    fecha: &str,
    zona: &str,
) -> Result<Fila, ErrorRpc> {
    if let Some(j) = por_fecha(ctx, usuario, fecha)? {
        return Ok(j);
    }
    let lunes = lunes_de(fecha).unwrap_or_default();
    let cid = configuraciones::vigente_para(ctx, usuario, &lunes)?;
    let objetivo = match (&cid, dia_iso(fecha)) {
        (Some(c), Some(d)) => configuraciones::objetivo_dia(ctx, c, d)?,
        _ => None,
    };
    let mut f = Fila::vacia(relacion("jornadas").expect("jornadas"));
    f.set("id", Valor::Texto(ctx.id_nuevo()));
    f.set("usuario_id", Valor::texto(usuario));
    f.set("fecha", Valor::texto(fecha));
    f.set("zona_horaria", Valor::texto(zona));
    f.set("configuracion_id", Valor::texto_opt(cid));
    f.set("minutos_objetivo", Valor::Entero(objetivo.unwrap_or(0)));
    insertar(ctx, f)
}

/// `insert into jornadas ... returning *`.
pub fn insertar(ctx: &Ctx<'_>, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    validar::fila::jornada(ctx, None, &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.insertar(ctx.tx)?;
    Ok(nueva)
}

/// `update jornadas set ... returning *`.
pub fn actualizar(ctx: &Ctx<'_>, antigua: &Fila, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    validar::fila::jornada(ctx, Some(antigua), &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.actualizar(ctx.tx, &["id"])?;
    Ok(nueva)
}
