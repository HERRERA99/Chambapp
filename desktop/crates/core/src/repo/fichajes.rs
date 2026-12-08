//! Repositorio de `fichajes`: `validar_fichaje`, `fichajes_usuario_id_tstzrange_excl` (EXCLUDE de
//! solapes, solo filas no borradas) y `un_fichaje_abierto_por_usuario`.
//!
//! Orden de Postgres: trigger `BEFORE` (`validar_fichaje`) -> `NOT NULL` -> `CHECK` -> índices (el
//! `EXCLUDE` antes que el único parcial, por orden de creación) -> claves foráneas.

use rusqlite::OptionalExtension;

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, violacion_exclusion,
    violacion_unica,
};
use crate::rpc::error::ErrorRpc;
use crate::validar;

pub const NULABLES: &[&str] = &["fin_en", "eliminado_en"];

/// Restricciones `CHECK` de `fichajes`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    // `isfinite(inicio_en)`: los instantes de SQLite siempre son finitos.
    Comprobacion {
        nombre: "fichajes_inicio_en_check",
        ok: |_| true,
    },
    // `isfinite(fin_en) AND fin_en > inicio_en`; un `NULL` pasa.
    Comprobacion {
        nombre: "fichajes_intervalo_valido",
        ok: |f| match (f.entero("inicio_en"), f.entero("fin_en")) {
            (Some(i), Some(fin)) => fin > i,
            _ => true,
        },
    },
    Comprobacion {
        nombre: "fichajes_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// `select * from fichajes where id = ? [and usuario_id = ?]`.
pub fn obtener(ctx: &Ctx<'_>, id: &str, usuario: Option<&str>) -> Result<Option<Fila>, ErrorRpc> {
    let rel = relacion("fichajes").expect("fichajes");
    match usuario {
        Some(u) => Fila::leer(
            ctx.tx,
            rel,
            "WHERE id = ? AND usuario_id = ?",
            &[Valor::texto(id), Valor::texto(u)],
        ),
        None => Fila::leer(ctx.tx, rel, "WHERE id = ?", &[Valor::texto(id)]),
    }
}

/// `exists(select 1 from fichajes where id = ?)` (de cualquier usuario).
pub fn existe(ctx: &Ctx<'_>, id: &str) -> Result<bool, ErrorRpc> {
    Ok(obtener(ctx, id, None)?.is_some())
}

/// `EXCLUDE (usuario_id WITH =, tstzrange(inicio_en, fin_en, '[)') WITH &&) WHERE (eliminado_en IS NULL)`
/// y `un_fichaje_abierto_por_usuario`.
fn comprobar_indices(ctx: &Ctx<'_>, nueva: &Fila) -> Result<(), ErrorRpc> {
    if !nueva.es_nulo("eliminado_en") {
        return Ok(());
    }
    let (Some(usuario), Some(id), Some(inicio)) = (
        nueva.texto("usuario_id"),
        nueva.texto("id"),
        nueva.entero("inicio_en"),
    ) else {
        return Ok(());
    };
    let fin = nueva.entero("fin_en");
    let choque: Option<(i64, Option<i64>)> = ctx
        .tx
        .query_row(
            "SELECT inicio_en, fin_en FROM fichajes
             WHERE usuario_id = ?1 AND eliminado_en IS NULL AND id <> ?2
               AND inicio_en < COALESCE(?4, 9223372036854775807)
               AND COALESCE(fin_en, 9223372036854775807) > ?3
             ORDER BY inicio_en LIMIT 1",
            (usuario, id, inicio, fin),
            |f| Ok((f.get(0)?, f.get(1)?)),
        )
        .optional()?;
    if let Some(otro) = choque {
        return Err(violacion_exclusion(
            "fichajes_usuario_id_tstzrange_excl",
            usuario,
            (inicio, fin),
            otro,
        ));
    }
    if fin.is_none() {
        let otro: Option<i64> = ctx
            .tx
            .query_row(
                "SELECT 1 FROM fichajes WHERE usuario_id = ?1 AND id <> ?2
                 AND fin_en IS NULL AND eliminado_en IS NULL LIMIT 1",
                (usuario, id),
                |f| f.get(0),
            )
            .optional()?;
        if otro.is_some() {
            return Err(violacion_unica(
                "un_fichaje_abierto_por_usuario",
                &["usuario_id"],
                &[usuario.to_owned()],
            ));
        }
    }
    Ok(())
}

/// `insert into fichajes(id, usuario_id, jornada_id, inicio_en, fin_en) ... returning *`.
pub fn insertar(
    ctx: &Ctx<'_>,
    id: &str,
    jornada_id: &str,
    inicio: i64,
    fin: Option<i64>,
) -> Result<Fila, ErrorRpc> {
    let mut nueva = Fila::vacia(relacion("fichajes").expect("fichajes"));
    nueva.set("id", Valor::texto(id));
    nueva.set("usuario_id", Valor::texto(ctx.usuario));
    nueva.set("jornada_id", Valor::texto(jornada_id));
    nueva.set("inicio_en", Valor::Entero(inicio));
    nueva.set("fin_en", Valor::entero_opt(fin));
    validar::fila::fichaje(ctx, None, &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    comprobar_indices(ctx, &nueva)?;
    nueva.insertar(ctx.tx)?;
    Ok(nueva)
}

/// `update fichajes set ... returning *`.
pub fn actualizar(ctx: &Ctx<'_>, antigua: &Fila, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    validar::fila::fichaje(ctx, Some(antigua), &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    comprobar_indices(ctx, &nueva)?;
    nueva.actualizar(ctx.tx, &["id"])?;
    Ok(nueva)
}
