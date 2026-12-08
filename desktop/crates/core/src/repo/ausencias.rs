//! Repositorio de `ausencias`: trigger `ausencias_version` (BEFORE UPDATE), `NOT NULL`, `CHECK` y los
//! únicos (`ausencias_pkey`, `ausencias_usuario_id_ambito_inicio_key`).
//!
//! Orden de Postgres: trigger `BEFORE` -> `NOT NULL` -> `CHECK` (alfabético) -> únicos.

use rusqlite::OptionalExtension;

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, longitud_btrim_ok,
    violacion_unica,
};
use crate::rpc::error::ErrorRpc;

pub const NULABLES: &[&str] = &["ambito", "minutos"];

/// `ausencias_minutos_coherentes`.
fn minutos_coherentes(f: &Fila) -> bool {
    let (Some(tipo), Some(inicio), Some(fin)) =
        (f.texto("tipo"), f.texto("inicio"), f.texto("fin"))
    else {
        return true;
    };
    let minutos = f.entero("minutos");
    let propios = tipo == "asuntos_propios";
    (propios && inicio == fin && minutos.is_some_and(|m| (1..=1440).contains(&m)))
        || (!propios && minutos.is_none())
}

/// Restricciones `CHECK` de `ausencias`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "ausencias_check",
        ok: |f| match (f.texto("inicio"), f.texto("fin")) {
            (Some(i), Some(fin)) => fin >= i,
            _ => true,
        },
    },
    Comprobacion {
        nombre: "ausencias_check1",
        ok: |f| {
            let (Some(fuente), Some(tipo), Some(i), Some(fin)) = (
                f.texto("fuente"),
                f.texto("tipo"),
                f.texto("inicio"),
                f.texto("fin"),
            ) else {
                return true;
            };
            fuente == "manual" || (tipo == "festivo" && i == fin && !f.es_nulo("ambito"))
        },
    },
    Comprobacion {
        nombre: "ausencias_fuente_check",
        ok: |f| {
            f.texto("fuente")
                .is_none_or(|v| matches!(v, "manual" | "nager"))
        },
    },
    Comprobacion {
        nombre: "ausencias_minutos_coherentes",
        ok: minutos_coherentes,
    },
    Comprobacion {
        nombre: "ausencias_tipo_check",
        ok: |f| {
            f.texto("tipo")
                .is_none_or(|v| matches!(v, "festivo" | "vacaciones" | "asuntos_propios"))
        },
    },
    Comprobacion {
        nombre: "ausencias_titulo_check",
        ok: |f| longitud_btrim_ok(f.texto("titulo"), 1, 200),
    },
];

/// `NOT NULL` y `CHECK`. Sin `details`: `ausencias` tiene seguridad por filas y
/// `chambapp_calendario` corre con el rol del llamante, así que Postgres no filtra la fila.
fn comprobar_ausencia(f: &Fila) -> Result<(), ErrorRpc> {
    comprobar_no_nulos(f, NULABLES)
        .and_then(|()| comprobar_checks(f, CHECKS))
        .map_err(ErrorRpc::sin_detalle)
}

/// Fila con los valores por defecto de `insert into ausencias`: `fuente = 'manual'`,
/// `version = 1` y `creado_en = actualizado_en = now()`. El `id` y el usuario los pone quien llama
/// (un `id` explícito `NULL` es una violación de `NOT NULL`, no un valor por defecto).
#[must_use]
pub fn por_defecto(ctx: &Ctx<'_>) -> Fila {
    let mut f = Fila::vacia(relacion("ausencias").expect("ausencias"));
    let ahora = ctx.ahora();
    f.set("fuente", Valor::texto("manual"));
    f.set("creado_en", Valor::Entero(ahora));
    f.set("actualizado_en", Valor::Entero(ahora));
    f.set("version", Valor::Entero(1));
    f
}

/// `select * from ausencias where id = ? and usuario_id = ?`.
pub fn obtener(ctx: &Ctx<'_>, id: Option<&str>, usuario: &str) -> Result<Option<Fila>, ErrorRpc> {
    let Some(id) = id else { return Ok(None) };
    Fila::leer(
        ctx.tx,
        relacion("ausencias").expect("ausencias"),
        "WHERE id = ? AND usuario_id = ?",
        &[Valor::texto(id), Valor::texto(usuario)],
    )
}

fn existe_id(ctx: &Ctx<'_>, id: &str) -> Result<bool, ErrorRpc> {
    Ok(ctx
        .tx
        .query_row("SELECT 1 FROM ausencias WHERE id = ?1", [id], |f| {
            f.get::<_, i64>(0)
        })
        .optional()?
        .is_some())
}

/// Fila que choca por `(usuario_id, ambito, inicio)`; con `ambito` `NULL` nunca hay choque (los
/// `NULL` de un índice único son distintos).
fn por_ambito(
    ctx: &Ctx<'_>,
    usuario: &str,
    ambito: Option<&str>,
    inicio: &str,
) -> Result<Option<Fila>, ErrorRpc> {
    let Some(ambito) = ambito else {
        return Ok(None);
    };
    Fila::leer(
        ctx.tx,
        relacion("ausencias").expect("ausencias"),
        "WHERE usuario_id = ? AND ambito = ? AND inicio = ?",
        &[
            Valor::texto(usuario),
            Valor::texto(ambito),
            Valor::texto(inicio),
        ],
    )
}

/// `insert into ausencias ... on conflict (id) do nothing returning *`: `None` si el `id` ya
/// existe. Un choque por `(usuario_id, ambito, inicio)` es `23505` (el árbitro es solo el `id`).
pub fn insertar_si_no_existe(ctx: &Ctx<'_>, nueva: &Fila) -> Result<Option<Fila>, ErrorRpc> {
    comprobar_ausencia(nueva)?;
    if let Some(id) = nueva.texto("id")
        && existe_id(ctx, id)?
    {
        return Ok(None);
    }
    choque_ambito(ctx, nueva)?;
    nueva.insertar(ctx.tx)?;
    Ok(Some(nueva.clone()))
}

fn choque_ambito(ctx: &Ctx<'_>, nueva: &Fila) -> Result<(), ErrorRpc> {
    if let (Some(u), Some(i)) = (nueva.texto("usuario_id"), nueva.texto("inicio"))
        && por_ambito(ctx, u, nueva.texto("ambito"), i)?.is_some()
    {
        return Err(violacion_unica(
            "ausencias_usuario_id_ambito_inicio_key",
            &["usuario_id", "ambito", "inicio"],
            &[
                u.to_owned(),
                nueva.texto("ambito").unwrap_or_default().to_owned(),
                i.to_owned(),
            ],
        )
        .sin_detalle());
    }
    Ok(())
}

/// `insert ... on conflict (usuario_id, ambito, inicio) do update set titulo = excluded.titulo`
/// (festivos de Nager). Con conflicto, la actualización pasa por `ausencias_version`.
pub fn upsert_festivo(ctx: &Ctx<'_>, nueva: &Fila) -> Result<(), ErrorRpc> {
    comprobar_ausencia(nueva)?;
    let existente = match (nueva.texto("usuario_id"), nueva.texto("inicio")) {
        (Some(u), Some(i)) => por_ambito(ctx, u, nueva.texto("ambito"), i)?,
        _ => None,
    };
    match existente {
        Some(vieja) => {
            let mut actualizada = vieja.clone();
            actualizada.set(
                "titulo",
                Valor::texto_opt(nueva.texto("titulo").map(str::to_owned)),
            );
            actualizar(ctx, &vieja, actualizada)?;
        }
        None => {
            nueva.insertar(ctx.tx)?;
        }
    }
    Ok(())
}

/// `update ausencias set ... returning *` (trigger `ausencias_version` incluido).
pub fn actualizar(ctx: &Ctx<'_>, antigua: &Fila, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    // BEFORE UPDATE `actualizar_version_ausencia`.
    nueva.set("id", antigua.get("id").clone());
    nueva.set("usuario_id", antigua.get("usuario_id").clone());
    nueva.set("creado_en", antigua.get("creado_en").clone());
    nueva.set(
        "version",
        Valor::entero_opt(antigua.entero("version").map(|v| v + 1)),
    );
    nueva.set("actualizado_en", Valor::Entero(ctx.ahora()));
    comprobar_ausencia(&nueva)?;
    nueva.actualizar(ctx.tx, &["id"])?;
    Ok(nueva)
}

/// `delete from ausencias where id = ? and usuario_id = ? and version = ? returning *`.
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
        relacion("ausencias").expect("ausencias"),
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
        .execute("DELETE FROM ausencias WHERE id = ?1", [id])?;
    Ok(Some(fila))
}
