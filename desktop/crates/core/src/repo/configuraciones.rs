//! Repositorio de `configuraciones_semanales` y `dias_configuracion_semanal`:
//! `configuracion_inmutable`, `validar_dia_nuevo` y `validar_configuracion` (diferido).
//!
//! Las versiones solo se insertan: no hay función de actualización ni de borrado; intentarlo
//! (`actualizar` / `borrar`) falla con `CREAR_NUEVA_VERSION_SEMANAL`, como el trigger.

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, violacion_unica,
};
use crate::rpc::error::ErrorRpc;
use crate::validar;
use crate::validar::zona::dia_iso;

pub const CHECKS_CONFIGURACION: &[Comprobacion] = &[
    Comprobacion {
        nombre: "configuraciones_semanales_minutos_semanales_check",
        ok: |f| f.entero("minutos_semanales").is_none_or(|n| n > 0),
    },
    Comprobacion {
        nombre: "configuraciones_semanales_vigente_desde_check",
        ok: |f| {
            f.texto("vigente_desde")
                .is_none_or(|d| dia_iso(d) == Some(1))
        },
    },
];

pub const CHECKS_DIA: &[Comprobacion] = &[
    Comprobacion {
        nombre: "dias_configuracion_semanal_dia_semana_check",
        ok: |f| f.entero("dia_semana").is_none_or(|d| (1..=7).contains(&d)),
    },
    Comprobacion {
        nombre: "dias_configuracion_semanal_minutos_objetivo_check",
        ok: |f| f.entero("minutos_objetivo").is_none_or(|n| n > 0),
    },
];

/// `insert into configuraciones_semanales(usuario_id, minutos_semanales, vigente_desde)`.
pub fn insertar(
    ctx: &Ctx<'_>,
    minutos_semanales: Option<i64>,
    vigente_desde: Option<String>,
) -> Result<Fila, ErrorRpc> {
    let mut f = Fila::vacia(relacion("configuraciones_semanales").expect("configuraciones"));
    f.set("id", Valor::Texto(ctx.id_nuevo()));
    f.set("usuario_id", Valor::texto(ctx.usuario));
    f.set("minutos_semanales", Valor::entero_opt(minutos_semanales));
    f.set("vigente_desde", Valor::texto_opt(vigente_desde));
    f.set("creado_en", Valor::Entero(ctx.ahora()));
    comprobar_no_nulos(&f, &[])?;
    comprobar_checks(&f, CHECKS_CONFIGURACION)?;
    let repetida: Option<i64> = {
        use rusqlite::OptionalExtension;
        ctx.tx
            .query_row(
                "SELECT 1 FROM configuraciones_semanales WHERE usuario_id = ?1 AND vigente_desde = ?2",
                (f.texto("usuario_id"), f.texto("vigente_desde")),
                |r| r.get(0),
            )
            .optional()?
    };
    if repetida.is_some() {
        return Err(violacion_unica(
            "configuraciones_semanales_usuario_id_vigente_desde_key",
            &["usuario_id", "vigente_desde"],
            &[
                ctx.usuario.to_owned(),
                f.texto("vigente_desde").unwrap_or_default().to_owned(),
            ],
        ));
    }
    f.insertar(ctx.tx)?;
    ctx.encolar_configuracion(f.texto("id").unwrap_or_default());
    Ok(f)
}

/// `insert into dias_configuracion_semanal values(configuracion_id, dia, objetivo)`.
pub fn insertar_dia(
    ctx: &Ctx<'_>,
    configuracion_id: &str,
    dia_semana: i64,
    minutos_objetivo: Option<i64>,
) -> Result<Fila, ErrorRpc> {
    // BEFORE INSERT: `validar_dia_nuevo`.
    validar::configuracion::dia_nuevo(ctx, configuracion_id)?;
    let mut f = Fila::vacia(relacion("dias_configuracion_semanal").expect("dias"));
    f.set("configuracion_id", Valor::texto(configuracion_id));
    f.set("dia_semana", Valor::Entero(dia_semana));
    f.set("minutos_objetivo", Valor::entero_opt(minutos_objetivo));
    comprobar_no_nulos(&f, &[])?;
    comprobar_checks(&f, CHECKS_DIA)?;
    f.insertar(ctx.tx)?;
    ctx.encolar_configuracion(configuracion_id);
    Ok(f)
}

/// Actualizar una versión: prohibido (`configuracion_inmutable`).
pub fn actualizar(_ctx: &Ctx<'_>, _id: &str) -> Result<(), ErrorRpc> {
    Err(ErrorRpc::excepcion("CREAR_NUEVA_VERSION_SEMANAL"))
}

/// Borrar una versión: prohibido (`configuracion_inmutable`).
pub fn borrar(_ctx: &Ctx<'_>, _id: &str) -> Result<(), ErrorRpc> {
    Err(ErrorRpc::excepcion("CREAR_NUEVA_VERSION_SEMANAL"))
}

/// Id de la configuración vigente para el lunes `lunes`
/// (`vigente_desde <= lunes order by vigente_desde desc limit 1`).
pub fn vigente_para(ctx: &Ctx<'_>, usuario: &str, lunes: &str) -> Result<Option<String>, ErrorRpc> {
    use rusqlite::OptionalExtension;
    Ok(ctx
        .tx
        .query_row(
            "SELECT id FROM configuraciones_semanales WHERE usuario_id = ?1 AND vigente_desde <= ?2
             ORDER BY vigente_desde DESC LIMIT 1",
            (usuario, lunes),
            |f| f.get(0),
        )
        .optional()?)
}

/// Días (`dia_semana`) de una configuración, ascendentes.
pub fn dias(ctx: &Ctx<'_>, configuracion_id: &str) -> Result<Vec<i64>, ErrorRpc> {
    let mut st = ctx.tx.prepare(
        "SELECT dia_semana FROM dias_configuracion_semanal WHERE configuracion_id = ?1 ORDER BY dia_semana",
    )?;
    let v = st
        .query_map([configuracion_id], |f| f.get(0))?
        .collect::<Result<Vec<i64>, _>>()?;
    Ok(v)
}

/// Objetivo (minutos) de un día de la configuración.
pub fn objetivo_dia(
    ctx: &Ctx<'_>,
    configuracion_id: &str,
    dia: i64,
) -> Result<Option<i64>, ErrorRpc> {
    use rusqlite::OptionalExtension;
    Ok(ctx
        .tx
        .query_row(
            "SELECT minutos_objetivo FROM dias_configuracion_semanal WHERE configuracion_id = ?1 AND dia_semana = ?2",
            (configuracion_id, dia),
            |f| f.get(0),
        )
        .optional()?)
}
