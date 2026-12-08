//! Repositorio de `imputaciones_odoo` (las crea `sincronizar_imputacion_odoo` y las limpia
//! `limpiar_imputacion_odoo`).

use rusqlite::OptionalExtension;

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, violacion_foranea,
};
use crate::rpc::error::ErrorRpc;

pub const CHECKS: &[Comprobacion] = &[Comprobacion {
    nombre: "imputaciones_odoo_estado_check",
    ok: |f| f.texto("estado").is_none_or(|e| e == "manual"),
}];

/// `insert into imputaciones_odoo(usuario_id, tarea_id, jornada_id) returning id`.
///
/// Se ejecuta dentro del trigger `BEFORE` de los partes, así que sus claves foráneas se
/// comprueban **antes** que `validar_fila` del parte (rareza del SQL que se conserva).
pub fn insertar(
    ctx: &Ctx<'_>,
    usuario: &str,
    tarea_id: Option<&str>,
    jornada_id: Option<&str>,
) -> Result<String, ErrorRpc> {
    let mut f = Fila::vacia(relacion("imputaciones_odoo").expect("imputaciones_odoo"));
    f.set("id", Valor::Texto(ctx.id_nuevo()));
    f.set("usuario_id", Valor::texto(usuario));
    f.set("tarea_id", Valor::texto_opt(tarea_id.map(str::to_owned)));
    f.set(
        "jornada_id",
        Valor::texto_opt(jornada_id.map(str::to_owned)),
    );
    f.set("estado", Valor::texto("manual"));
    f.set("creado_en", Valor::Entero(ctx.ahora()));
    comprobar_no_nulos(&f, &[])?;
    comprobar_checks(&f, CHECKS)?;
    let id = f.texto("id").unwrap_or_default().to_owned();
    let existe = |sql: &str, a: &str| -> Result<bool, ErrorRpc> {
        Ok(ctx
            .tx
            .query_row(sql, (a, usuario), |r| r.get::<_, i64>(0))
            .optional()?
            .is_some())
    };
    if let Some(t) = tarea_id
        && !existe("SELECT 1 FROM tareas WHERE id = ?1 AND usuario_id = ?2", t)?
    {
        return Err(violacion_foranea(
            "imputaciones_odoo",
            "imputaciones_odoo_tarea_id_usuario_id_fkey",
            &["tarea_id", "usuario_id"],
            &[t.to_owned(), usuario.to_owned()],
            "tareas",
        ));
    }
    if let Some(j) = jornada_id
        && !existe(
            "SELECT 1 FROM jornadas WHERE id = ?1 AND usuario_id = ?2",
            j,
        )?
    {
        return Err(violacion_foranea(
            "imputaciones_odoo",
            "imputaciones_odoo_jornada_id_usuario_id_fkey",
            &["jornada_id", "usuario_id"],
            &[j.to_owned(), usuario.to_owned()],
            "jornadas",
        ));
    }
    f.insertar(ctx.tx)?;
    Ok(id)
}

/// `limpiar_imputacion_odoo`: borra la imputación si ya no la referencia ningún parte.
pub fn borrar_si_huerfana(ctx: &Ctx<'_>, id: &str) -> Result<(), ErrorRpc> {
    ctx.tx.execute(
        "DELETE FROM imputaciones_odoo WHERE id = ?1
         AND NOT EXISTS (SELECT 1 FROM partes_horas h WHERE h.imputacion_odoo_id = imputaciones_odoo.id)",
        [id],
    )?;
    Ok(())
}

/// `select * from imputaciones_odoo where id = ? and usuario_id = ?`.
pub fn obtener(ctx: &Ctx<'_>, id: &str, usuario: &str) -> Result<Option<Fila>, ErrorRpc> {
    Fila::leer(
        ctx.tx,
        relacion("imputaciones_odoo").expect("imputaciones_odoo"),
        "WHERE id = ? AND usuario_id = ?",
        &[Valor::texto(id), Valor::texto(usuario)],
    )
}
