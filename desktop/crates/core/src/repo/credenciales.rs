//! Repositorio de `credenciales`. Triggers BEFORE por nombre: `credenciales_version`
//! (`actualizar_version_nota`) y `enlace_propio`; después `NOT NULL`, `CHECK` y clave primaria.
//! El trigger `proyectos_borrar_credenciales` vive en [`crate::repo::proyectos`].

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::notas::version_nota;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, violacion_unica,
};
use crate::rpc::error::ErrorRpc;
use crate::validar::cifrado::sobre_valido;
use crate::validar::enlaces;

pub const NULABLES: &[&str] = &[];

/// Restricciones `CHECK` de `credenciales`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "credenciales_cifrado_check",
        ok: |f| {
            f.texto("cifrado")
                .is_none_or(|c| sobre_valido(c) && c.len() <= 262_144)
        },
    },
    Comprobacion {
        nombre: "credenciales_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// `select * from credenciales where id = ? and usuario_id = ?`.
pub fn obtener(ctx: &Ctx<'_>, id: &str, usuario: &str) -> Result<Option<Fila>, ErrorRpc> {
    Fila::leer(
        ctx.tx,
        relacion("credenciales").expect("credenciales"),
        "WHERE id = ? AND usuario_id = ?",
        &[Valor::texto(id), Valor::texto(usuario)],
    )
}

/// Fila nueva con el usuario fijo.
#[must_use]
pub fn nueva(ctx: &Ctx<'_>) -> Fila {
    let mut f = Fila::vacia(relacion("credenciales").expect("credenciales"));
    f.set("usuario_id", Valor::texto(ctx.usuario));
    f
}

fn enlace(ctx: &Ctx<'_>, f: &Fila) -> Result<(), ErrorRpc> {
    match (f.texto("proyecto_id"), f.texto("usuario_id")) {
        (Some(p), Some(u)) => enlaces::enlace_proyecto(ctx, p, u),
        _ => Ok(()),
    }
}

/// `insert into credenciales ... returning *`.
pub fn insertar(ctx: &Ctx<'_>, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    version_nota(ctx, None, &mut nueva);
    enlace(ctx, &nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    if let Some(id) = nueva.texto("id")
        && Fila::leer(
            ctx.tx,
            relacion("credenciales").expect("credenciales"),
            "WHERE id = ?",
            &[Valor::texto(id)],
        )?
        .is_some()
    {
        return Err(violacion_unica(
            "credenciales_pkey",
            &["id"],
            &[id.to_owned()],
        ));
    }
    nueva.insertar(ctx.tx)?;
    Ok(nueva)
}

/// `update credenciales set ... returning *`.
pub fn actualizar(ctx: &Ctx<'_>, antigua: &Fila, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    version_nota(ctx, Some(antigua), &mut nueva);
    enlace(ctx, &nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.actualizar(ctx.tx, &["id"])?;
    Ok(nueva)
}

/// `delete from credenciales where id = ? and usuario_id = ?`.
pub fn eliminar(ctx: &Ctx<'_>, id: &str, usuario: &str) -> Result<(), ErrorRpc> {
    ctx.tx.execute(
        "DELETE FROM credenciales WHERE id = ?1 AND usuario_id = ?2",
        (id, usuario),
    )?;
    Ok(())
}

/// `delete from credenciales where usuario_id = ?` (restablecer la bóveda).
pub fn eliminar_todas(ctx: &Ctx<'_>, usuario: &str) -> Result<(), ErrorRpc> {
    ctx.tx
        .execute("DELETE FROM credenciales WHERE usuario_id = ?1", [usuario])?;
    Ok(())
}
