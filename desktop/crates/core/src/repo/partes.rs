//! Repositorio de `partes_horas`: `sincronizar_imputacion_odoo` (en **insertar y actualizar**),
//! `validar_fila`, `partes_horas_usuario_id_tstzrange_excl` (EXCLUDE de solapes),
//! `un_cronometro_por_usuario`, `limpiar_imputacion_odoo` y `validar_arbol` (diferido).
//!
//! Orden de Postgres: triggers `BEFORE` por nombre (`sincronizar_imputacion_odoo`, después
//! `validar_fila`) -> `NOT NULL` -> `CHECK` -> índices (el `EXCLUDE` antes que el único parcial)
//! -> `AFTER` (`limpiar_imputacion_odoo`) -> diferidos.

use rusqlite::OptionalExtension;

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, imputaciones_odoo,
    violacion_exclusion, violacion_unica,
};
use crate::rpc::error::ErrorRpc;
use crate::validar;

pub const NULABLES: &[&str] = &[
    "fin_en",
    "descripcion",
    "eliminado_en",
    "imputacion_odoo_id",
];

/// Restricciones `CHECK` de `partes_horas`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "partes_horas_check",
        ok: |f| match (f.entero("inicio_en"), f.entero("fin_en")) {
            (Some(i), Some(fin)) => fin > i,
            _ => true,
        },
    },
    Comprobacion {
        nombre: "partes_horas_imputado_coherente",
        ok: |f| {
            f.booleano("imputado_en_odoo")
                .is_none_or(|b| b != f.es_nulo("imputacion_odoo_id"))
        },
    },
    Comprobacion {
        nombre: "partes_horas_inicio_en_check",
        ok: |_| true,
    },
    Comprobacion {
        nombre: "partes_horas_intervalo_redondeo_minutos_check",
        ok: |f| {
            f.entero("intervalo_redondeo_minutos")
                .is_none_or(|n| matches!(n, 0 | 5 | 10 | 15 | 30 | 60))
        },
    },
    Comprobacion {
        nombre: "partes_horas_modo_redondeo_check",
        ok: |f| f.texto("modo_redondeo").is_none_or(|m| m == "superior"),
    },
    Comprobacion {
        nombre: "partes_horas_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// Fila nueva con id generado, el usuario fijo y los valores por defecto.
#[must_use]
pub fn nueva(ctx: &Ctx<'_>) -> Fila {
    let mut f = Fila::vacia(relacion("partes_horas").expect("partes_horas"));
    f.set("id", Valor::Texto(ctx.id_nuevo()));
    f.set("usuario_id", Valor::texto(ctx.usuario));
    f.set("modo_redondeo", Valor::texto("superior"));
    f.set("imputado_en_odoo", Valor::booleano(false));
    f
}

/// `select * from partes_horas where id = ? [and usuario_id = ?]`.
pub fn obtener(
    ctx: &Ctx<'_>,
    id: Option<&str>,
    usuario: Option<&str>,
) -> Result<Option<Fila>, ErrorRpc> {
    let Some(id) = id else { return Ok(None) };
    let rel = relacion("partes_horas").expect("partes_horas");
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

/// El cronómetro abierto del usuario (`fin_en is null and eliminado_en is null`).
pub fn abierto(ctx: &Ctx<'_>, usuario: &str) -> Result<Option<Fila>, ErrorRpc> {
    Fila::leer(
        ctx.tx,
        relacion("partes_horas").expect("partes_horas"),
        "WHERE usuario_id = ? AND fin_en IS NULL AND eliminado_en IS NULL",
        &[Valor::texto(usuario)],
    )
}

/// `IS DISTINCT FROM` (los `NULL` son iguales entre sí).
fn distinto(a: &Valor, b: &Valor) -> bool {
    a != b
}

/// `a <> b` de SQL: desconocido (falso aquí) si alguno es `NULL`.
fn difiere(a: &Fila, b: &Fila, col: &str) -> bool {
    !a.es_nulo(col) && !b.es_nulo(col) && a.get(col) != b.get(col)
}

/// Trigger `sincronizar_imputacion_odoo` (BEFORE INSERT/UPDATE).
fn sincronizar(ctx: &Ctx<'_>, antigua: Option<&Fila>, nueva: &mut Fila) -> Result<(), ErrorRpc> {
    let usuario = nueva.texto("usuario_id").unwrap_or_default().to_owned();
    // Asignación explícita (`chambapp_imputaciones`) gana.
    let asignacion_explicita = match antigua {
        Some(v) => distinto(v.get("imputacion_odoo_id"), nueva.get("imputacion_odoo_id")),
        None => !nueva.es_nulo("imputacion_odoo_id"),
    };
    if asignacion_explicita {
        let con = !nueva.es_nulo("imputacion_odoo_id");
        nueva.set("imputado_en_odoo", Valor::booleano(con));
        return Ok(());
    }
    let marcado = nueva.booleano("imputado_en_odoo") == Some(true);
    // Marca heredada activada.
    if marcado && antigua.is_none_or(|v| v.booleano("imputado_en_odoo") != Some(true)) {
        let id = imputaciones_odoo::insertar(
            ctx,
            &usuario,
            nueva.texto("tarea_id"),
            nueva.texto("jornada_id"),
        )?;
        nueva.set("imputacion_odoo_id", Valor::Texto(id));
        return Ok(());
    }
    let Some(vieja) = antigua else { return Ok(()) };
    // Marca heredada desactivada.
    if nueva.booleano("imputado_en_odoo") == Some(false)
        && vieja.booleano("imputado_en_odoo") == Some(true)
    {
        nueva.set("imputacion_odoo_id", Valor::Nulo);
        return Ok(());
    }
    // Un parte marcado que cambia de tarea o de día conserva la marca en una imputación nueva.
    if !nueva.es_nulo("imputacion_odoo_id")
        && (difiere(nueva, vieja, "tarea_id") || difiere(nueva, vieja, "jornada_id"))
    {
        let id = imputaciones_odoo::insertar(
            ctx,
            &usuario,
            nueva.texto("tarea_id"),
            nueva.texto("jornada_id"),
        )?;
        nueva.set("imputacion_odoo_id", Valor::Texto(id));
    }
    Ok(())
}

/// `EXCLUDE (usuario_id WITH =, tstzrange(inicio_en, fin_en, '[)') WITH &&) WHERE (eliminado_en IS NULL)`
/// y `un_cronometro_por_usuario`.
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
            "SELECT inicio_en, fin_en FROM partes_horas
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
            "partes_horas_usuario_id_tstzrange_excl",
            usuario,
            (inicio, fin),
            otro,
        ));
    }
    if fin.is_none() {
        let otro: Option<i64> = ctx
            .tx
            .query_row(
                "SELECT 1 FROM partes_horas WHERE usuario_id = ?1 AND id <> ?2
                 AND fin_en IS NULL AND eliminado_en IS NULL LIMIT 1",
                (usuario, id),
                |f| f.get(0),
            )
            .optional()?;
        if otro.is_some() {
            return Err(violacion_unica(
                "un_cronometro_por_usuario",
                &["usuario_id"],
                &[usuario.to_owned()],
            ));
        }
    }
    Ok(())
}

/// `insert into partes_horas ... returning *`.
pub fn insertar(ctx: &Ctx<'_>, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    sincronizar(ctx, None, &mut nueva)?;
    validar::fila::parte(ctx, None, &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    comprobar_indices(ctx, &nueva)?;
    nueva.insertar(ctx.tx)?;
    ctx.encolar_arbol(nueva.texto("usuario_id").unwrap_or_default());
    Ok(nueva)
}

/// `update partes_horas set ... returning *`.
pub fn actualizar(ctx: &Ctx<'_>, antigua: &Fila, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    sincronizar(ctx, Some(antigua), &mut nueva)?;
    validar::fila::parte(ctx, Some(antigua), &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    comprobar_indices(ctx, &nueva)?;
    nueva.actualizar(ctx.tx, &["id"])?;
    // AFTER UPDATE: `limpiar_imputacion_odoo`.
    if let Some(vieja_imputacion) = antigua.texto("imputacion_odoo_id")
        && distinto(
            antigua.get("imputacion_odoo_id"),
            nueva.get("imputacion_odoo_id"),
        )
    {
        imputaciones_odoo::borrar_si_huerfana(ctx, vieja_imputacion)?;
    }
    ctx.encolar_arbol(nueva.texto("usuario_id").unwrap_or_default());
    Ok(nueva)
}

/// `update partes_horas set eliminado_en = ahora where ...`: marca como eliminados los partes
/// de `condicion` (que usa `?1` = usuario y `?2` = id de la entidad). Cada parte pasa por
/// [`actualizar`] (versión, `actualizado_en`, `validar_fila`).
pub fn eliminar_donde(
    ctx: &Ctx<'_>,
    condicion: &str,
    usuario: &str,
    entidad: &str,
    ahora: i64,
) -> Result<(), ErrorRpc> {
    let filas = Fila::leer_todas(
        ctx.tx,
        relacion("partes_horas").expect("partes_horas"),
        &format!(
            "WHERE usuario_id = ?1 AND eliminado_en IS NULL AND ({condicion}) ORDER BY inicio_en, id"
        ),
        &[Valor::texto(usuario), Valor::texto(entidad)],
    )?;
    // `?2` solo existe si la condición lo usa; SQLite admite parámetros numerados sin usar.
    for vieja in filas {
        let mut nueva = vieja.clone();
        nueva.set("eliminado_en", Valor::Entero(ahora));
        actualizar(ctx, &vieja, nueva)?;
    }
    Ok(())
}
