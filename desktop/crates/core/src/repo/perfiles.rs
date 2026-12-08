//! Repositorio de `perfiles` (trigger `validar_fila`, versión y `actualizado_en`).

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::pg::a_int8;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, longitud_btrim_ok,
};
use crate::rpc::error::ErrorRpc;
use crate::validar;

pub const NULABLES: &[&str] = &[];

fn intervalo_valido(f: &Fila) -> bool {
    f.entero("intervalo_redondeo_minutos")
        .is_none_or(|n| matches!(n, 0 | 5 | 10 | 15 | 30 | 60))
}

/// Restricciones `CHECK` de `perfiles`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "perfiles_intervalo_redondeo_minutos_check",
        ok: intervalo_valido,
    },
    Comprobacion {
        nombre: "perfiles_modo_redondeo_check",
        ok: |f| f.texto("modo_redondeo").is_none_or(|m| m == "superior"),
    },
    Comprobacion {
        nombre: "perfiles_nombre_check",
        ok: |f| longitud_btrim_ok(f.texto("nombre"), 1, 200),
    },
    Comprobacion {
        nombre: "perfiles_preferencias_objeto",
        ok: |f| {
            f.texto("preferencias").is_none_or(|t| {
                serde_json::from_str::<serde_json::Value>(t).is_ok_and(|v| v.is_object())
            })
        },
    },
    Comprobacion {
        nombre: "perfiles_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// `select * from perfiles where id = u` (el `for update` lo cubre el escritor único).
pub fn obtener(ctx: &Ctx<'_>, id: &str) -> Result<Option<Fila>, ErrorRpc> {
    Fila::leer(
        ctx.tx,
        relacion("perfiles").expect("perfiles"),
        "WHERE id = ?",
        &[Valor::texto(id)],
    )
}

/// `bloquear_perfil(u)`: `PERFIL_NO_DISPONIBLE` (42501) si no hay perfil.
pub fn bloquear(ctx: &Ctx<'_>) -> Result<Fila, ErrorRpc> {
    obtener(ctx, ctx.usuario)?.ok_or_else(|| ErrorRpc::SinPermiso("PERFIL_NO_DISPONIBLE".into()))
}

/// `update perfiles set ... returning *`.
pub fn actualizar(ctx: &Ctx<'_>, antigua: &Fila, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    validar::fila::perfil(ctx, Some(antigua), &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.actualizar(ctx.tx, &["id"])?;
    Ok(nueva)
}

/// Versión como `bigint` desde texto (atajo para las RPC).
pub fn version_de(texto: Option<&str>) -> Result<Option<i64>, ErrorRpc> {
    texto.map(a_int8).transpose()
}
