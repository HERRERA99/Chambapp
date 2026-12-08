//! Repositorio de `descansos`: `NOT NULL`, `CHECK`, `descansos_sin_solape` (EXCLUDE de solapes) y la
//! clave primaria. La tabla no tiene triggers: `version` y `actualizado_en` los pone la RPC.

use rusqlite::OptionalExtension;

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, violacion_exclusion,
};
use crate::rpc::error::ErrorRpc;

pub const NULABLES: &[&str] = &["nota"];

/// 24 horas en microsegundos (`interval '24 hours'`).
pub const VEINTICUATRO_HORAS: i64 = 86_400_000_000;

/// Restricciones `CHECK` de `descansos`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "descansos_check",
        ok: |f| match (f.entero("inicio_en"), f.entero("fin_en")) {
            (Some(i), Some(fin)) => fin > i,
            _ => true,
        },
    },
    Comprobacion {
        nombre: "descansos_check1",
        ok: |f| match (f.entero("inicio_en"), f.entero("fin_en")) {
            (Some(i), Some(fin)) => fin - i <= VEINTICUATRO_HORAS,
            _ => true,
        },
    },
    Comprobacion {
        nombre: "descansos_nota_check",
        ok: |f| f.texto("nota").is_none_or(|n| n.chars().count() <= 200),
    },
    Comprobacion {
        nombre: "descansos_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// `select * from descansos where id = ? and usuario_id = ?`.
pub fn obtener(ctx: &Ctx<'_>, id: Option<&str>, usuario: &str) -> Result<Option<Fila>, ErrorRpc> {
    let Some(id) = id else { return Ok(None) };
    Fila::leer(
        ctx.tx,
        relacion("descansos").expect("descansos"),
        "WHERE id = ? AND usuario_id = ?",
        &[Valor::texto(id), Valor::texto(usuario)],
    )
}

/// `exists(select 1 from descansos d where d.usuario_id = u and d.id is distinct from ?
/// and tstzrange(d.inicio_en, d.fin_en, '[)') && tstzrange(ini, fin, '[)'))`.
pub fn hay_solape(
    ctx: &Ctx<'_>,
    usuario: &str,
    id: Option<&str>,
    inicio: i64,
    fin: i64,
) -> Result<bool, ErrorRpc> {
    Ok(solapado(ctx, usuario, id, inicio, fin)?.is_some())
}

fn solapado(
    ctx: &Ctx<'_>,
    usuario: &str,
    id: Option<&str>,
    inicio: i64,
    fin: i64,
) -> Result<Option<(i64, i64)>, ErrorRpc> {
    Ok(ctx
        .tx
        .query_row(
            "SELECT inicio_en, fin_en FROM descansos
             WHERE usuario_id = ?1 AND (?2 IS NULL OR id <> ?2)
               AND inicio_en < ?4 AND fin_en > ?3
             ORDER BY inicio_en LIMIT 1",
            (usuario, id, inicio, fin),
            |f| Ok((f.get(0)?, f.get(1)?)),
        )
        .optional()?)
}

fn comprobar_exclusion(ctx: &Ctx<'_>, nueva: &Fila) -> Result<(), ErrorRpc> {
    let (Some(usuario), Some(id), Some(inicio), Some(fin)) = (
        nueva.texto("usuario_id"),
        nueva.texto("id"),
        nueva.entero("inicio_en"),
        nueva.entero("fin_en"),
    ) else {
        return Ok(());
    };
    if let Some((i, f)) = solapado(ctx, usuario, Some(id), inicio, fin)? {
        return Err(violacion_exclusion(
            "descansos_sin_solape",
            usuario,
            (inicio, Some(fin)),
            (i, Some(f)),
        ));
    }
    Ok(())
}

/// `insert into descansos(...) on conflict (id) do nothing returning *`: `None` si el `id` ya
/// existe. Orden de Postgres: `NOT NULL`, `CHECK`, conflicto de la clave primaria (el árbitro) y
/// por último el `EXCLUDE`.
pub fn insertar_si_no_existe(ctx: &Ctx<'_>, nueva: &Fila) -> Result<Option<Fila>, ErrorRpc> {
    comprobar_no_nulos(nueva, NULABLES)?;
    comprobar_checks(nueva, CHECKS)?;
    if let Some(id) = nueva.texto("id")
        && obtener_por_id(ctx, id)?
    {
        return Ok(None);
    }
    comprobar_exclusion(ctx, nueva)?;
    nueva.insertar(ctx.tx)?;
    Ok(Some(nueva.clone()))
}

fn obtener_por_id(ctx: &Ctx<'_>, id: &str) -> Result<bool, ErrorRpc> {
    Ok(ctx
        .tx
        .query_row("SELECT 1 FROM descansos WHERE id = ?1", [id], |f| {
            f.get::<_, i64>(0)
        })
        .optional()?
        .is_some())
}

/// `update descansos set ... returning *`.
pub fn actualizar(ctx: &Ctx<'_>, nueva: &Fila) -> Result<(), ErrorRpc> {
    comprobar_no_nulos(nueva, NULABLES)?;
    comprobar_checks(nueva, CHECKS)?;
    comprobar_exclusion(ctx, nueva)?;
    nueva.actualizar(ctx.tx, &["id"])
}

/// `delete from descansos where id = ? and usuario_id = ? and version = ? returning *`.
pub fn eliminar(
    ctx: &Ctx<'_>,
    id: Option<&str>,
    usuario: &str,
    version: Option<i64>,
) -> Result<Option<Fila>, ErrorRpc> {
    let (Some(id), Some(version)) = (id, version) else {
        return Ok(None);
    };
    let Some(fila) = Fila::leer(
        ctx.tx,
        relacion("descansos").expect("descansos"),
        "WHERE id = ? AND usuario_id = ? AND version = ?",
        &[
            Valor::texto(id),
            Valor::texto(usuario),
            Valor::Entero(version),
        ],
    )?
    else {
        return Ok(None);
    };
    ctx.tx
        .execute("DELETE FROM descansos WHERE id = ?1", [id])?;
    Ok(Some(fila))
}
