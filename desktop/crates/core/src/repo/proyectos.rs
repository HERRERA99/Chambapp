//! Repositorio de `proyectos`: `validar_fila`, `validar_arbol` (diferido) y
//! `proyectos_borrar_credenciales`.

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, longitud_btrim_ok,
};
use crate::rpc::error::ErrorRpc;
use crate::validar;

pub const NULABLES: &[&str] = &[
    "descripcion",
    "archivado_en",
    "eliminado_en",
    "cliente",
    "presupuesto_minutos",
];

/// Restricciones `CHECK` de `proyectos`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "proyectos_cliente_longitud",
        ok: |f| longitud_btrim_ok(f.texto("cliente"), 1, 200),
    },
    Comprobacion {
        nombre: "proyectos_nombre_check",
        ok: |f| longitud_btrim_ok(f.texto("nombre"), 1, 200),
    },
    Comprobacion {
        nombre: "proyectos_presupuesto_no_negativo",
        ok: |f| f.entero("presupuesto_minutos").is_none_or(|n| n >= 0),
    },
    Comprobacion {
        nombre: "proyectos_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// Fila nueva con id generado y el usuario fijo.
#[must_use]
pub fn nueva(ctx: &Ctx<'_>) -> Fila {
    let mut f = Fila::vacia(relacion("proyectos").expect("proyectos"));
    f.set("id", Valor::Texto(ctx.id_nuevo()));
    f.set("usuario_id", Valor::texto(ctx.usuario));
    f
}

/// `select * from proyectos where id = ? and usuario_id = ?`.
pub fn obtener(ctx: &Ctx<'_>, id: Option<&str>, usuario: &str) -> Result<Option<Fila>, ErrorRpc> {
    let Some(id) = id else { return Ok(None) };
    Fila::leer(
        ctx.tx,
        relacion("proyectos").expect("proyectos"),
        "WHERE id = ? AND usuario_id = ?",
        &[Valor::texto(id), Valor::texto(usuario)],
    )
}

/// `insert into proyectos ... returning *`.
pub fn insertar(ctx: &Ctx<'_>, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    validar::fila::proyecto(ctx, None, &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.insertar(ctx.tx)?;
    ctx.encolar_arbol(nueva.texto("usuario_id").unwrap_or_default());
    Ok(nueva)
}

/// `update proyectos set ... returning *`, con `proyectos_borrar_credenciales` (al pasar a
/// eliminado se borran las credenciales del proyecto).
pub fn actualizar(ctx: &Ctx<'_>, antigua: &Fila, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    validar::fila::proyecto(ctx, Some(antigua), &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.actualizar(ctx.tx, &["id"])?;
    ctx.encolar_arbol(nueva.texto("usuario_id").unwrap_or_default());
    if antigua.es_nulo("eliminado_en") && !nueva.es_nulo("eliminado_en") {
        ctx.tx.execute(
            "DELETE FROM credenciales WHERE proyecto_id = ?1 AND usuario_id = ?2",
            (
                nueva.texto("id").unwrap_or_default(),
                nueva.texto("usuario_id").unwrap_or_default(),
            ),
        )?;
    }
    Ok(nueva)
}
