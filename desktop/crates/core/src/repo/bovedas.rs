//! Repositorio de `bovedas`: sin triggers; `NOT NULL`, `CHECK` (con los regex de `sal` y
//! `clave_envuelta`) y la clave primaria. `version` y `actualizado_en` los pone la RPC.

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, violacion_unica,
};
use crate::rpc::error::ErrorRpc;
use crate::validar::cifrado::{sal_valida, sobre_valido};

pub const NULABLES: &[&str] = &[];

/// Restricciones `CHECK` de `bovedas`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "bovedas_clave_envuelta_check",
        ok: |f| {
            f.texto("clave_envuelta")
                .is_none_or(|t| sobre_valido(t) && t.len() <= 200)
        },
    },
    Comprobacion {
        nombre: "bovedas_iteraciones_check",
        ok: |f| {
            f.entero("iteraciones")
                .is_none_or(|n| (100_000..=10_000_000).contains(&n))
        },
    },
    Comprobacion {
        nombre: "bovedas_sal_check",
        ok: |f| f.texto("sal").is_none_or(sal_valida),
    },
    Comprobacion {
        nombre: "bovedas_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// `select * from bovedas where usuario_id = ?`.
pub fn obtener(ctx: &Ctx<'_>, usuario: &str) -> Result<Option<Fila>, ErrorRpc> {
    Fila::leer(
        ctx.tx,
        relacion("bovedas").expect("bovedas"),
        "WHERE usuario_id = ?",
        &[Valor::texto(usuario)],
    )
}

/// Fila nueva con los valores por defecto (`version = 1`, ambas marcas con el mismo instante).
#[must_use]
pub fn nueva(ctx: &Ctx<'_>) -> Fila {
    let ahora = ctx.ahora();
    let mut f = Fila::vacia(relacion("bovedas").expect("bovedas"));
    f.set("usuario_id", Valor::texto(ctx.usuario));
    f.set("creado_en", Valor::Entero(ahora));
    f.set("actualizado_en", Valor::Entero(ahora));
    f.set("version", Valor::Entero(1));
    f
}

/// `insert into bovedas ... returning *`.
pub fn insertar(ctx: &Ctx<'_>, nueva: Fila) -> Result<Fila, ErrorRpc> {
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    if let Some(u) = nueva.texto("usuario_id")
        && obtener(ctx, u)?.is_some()
    {
        return Err(violacion_unica(
            "bovedas_pkey",
            &["usuario_id"],
            &[u.to_owned()],
        ));
    }
    nueva.insertar(ctx.tx)?;
    Ok(nueva)
}

/// `update bovedas set ... returning *`.
pub fn actualizar(ctx: &Ctx<'_>, nueva: Fila) -> Result<Fila, ErrorRpc> {
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.actualizar(ctx.tx, &["usuario_id"])?;
    Ok(nueva)
}

/// `delete from bovedas where usuario_id = ?`.
pub fn eliminar(ctx: &Ctx<'_>, usuario: &str) -> Result<(), ErrorRpc> {
    ctx.tx
        .execute("DELETE FROM bovedas WHERE usuario_id = ?1", [usuario])?;
    Ok(())
}
