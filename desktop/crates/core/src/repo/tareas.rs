//! Repositorio de `tareas`: `validar_fila`, `validar_arbol` (diferido) y los `CHECK` con regex
//! (`tareas_odoo_id_formato`, `tareas_odoo_url_formato`).

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, longitud_btrim_ok,
};
use crate::rpc::error::ErrorRpc;
use crate::validar;
use crate::validar::odoo_url::{odoo_id_valido, odoo_url_valida};

pub const NULABLES: &[&str] = &[
    "descripcion",
    "estimacion_minutos",
    "archivado_en",
    "eliminado_en",
    "odoo_id",
    "odoo_url",
];

/// Restricciones `CHECK` de `tareas`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "tareas_estado_check",
        ok: |f| {
            f.texto("estado")
                .is_none_or(|e| matches!(e, "pendiente" | "en_curso" | "completada"))
        },
    },
    Comprobacion {
        nombre: "tareas_estimacion_minutos_check",
        ok: |f| f.entero("estimacion_minutos").is_none_or(|n| n >= 0),
    },
    Comprobacion {
        nombre: "tareas_notas_temporales_formato",
        ok: |f| {
            f.texto("notas_temporales").is_none_or(|t| {
                serde_json::from_str::<serde_json::Value>(t)
                    .is_ok_and(|v| v.as_array().is_some_and(|a| a.len() <= 200))
            })
        },
    },
    Comprobacion {
        nombre: "tareas_odoo_id_formato",
        ok: |f| f.texto("odoo_id").is_none_or(odoo_id_valido),
    },
    Comprobacion {
        nombre: "tareas_odoo_url_formato",
        ok: |f| f.texto("odoo_url").is_none_or(odoo_url_valida),
    },
    Comprobacion {
        nombre: "tareas_titulo_check",
        ok: |f| longitud_btrim_ok(f.texto("titulo"), 1, 300),
    },
    Comprobacion {
        nombre: "tareas_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// Fila nueva con id generado, el usuario fijo y los valores por defecto.
#[must_use]
pub fn nueva(ctx: &Ctx<'_>) -> Fila {
    let mut f = Fila::vacia(relacion("tareas").expect("tareas"));
    f.set("id", Valor::Texto(ctx.id_nuevo()));
    f.set("usuario_id", Valor::texto(ctx.usuario));
    f.set("estado", Valor::texto("pendiente"));
    f.set("notas_temporales", Valor::texto("[]"));
    f
}

/// `select * from tareas where id = ? and usuario_id = ?`.
pub fn obtener(ctx: &Ctx<'_>, id: Option<&str>, usuario: &str) -> Result<Option<Fila>, ErrorRpc> {
    let Some(id) = id else { return Ok(None) };
    Fila::leer(
        ctx.tx,
        relacion("tareas").expect("tareas"),
        "WHERE id = ? AND usuario_id = ?",
        &[Valor::texto(id), Valor::texto(usuario)],
    )
}

/// `insert into tareas ... returning *`.
pub fn insertar(ctx: &Ctx<'_>, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    validar::fila::tarea(ctx, None, &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.insertar(ctx.tx)?;
    ctx.encolar_arbol(nueva.texto("usuario_id").unwrap_or_default());
    Ok(nueva)
}

/// `update tareas set ... returning *`.
pub fn actualizar(ctx: &Ctx<'_>, antigua: &Fila, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    validar::fila::tarea(ctx, Some(antigua), &mut nueva)?;
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.actualizar(ctx.tx, &["id"])?;
    ctx.encolar_arbol(nueva.texto("usuario_id").unwrap_or_default());
    Ok(nueva)
}
