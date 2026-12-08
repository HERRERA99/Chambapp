//! Repositorio de `notas`, `nota_proyectos` y `nota_tareas`.
//!
//! Triggers de `notas` (BEFORE, por nombre): `notas_cifrado_obligatorio` (solo escritura,
//! [`crate::validar::enlaces::nota_cifrada`]) y `notas_version` (`actualizar_version_nota`).
//! Después `NOT NULL`, `CHECK` (por orden alfabético) y clave primaria. Los enlaces pasan por
//! `enlace_propio`.

use crate::catalogo::relacion;
use crate::marco::Ctx;
use crate::repo::{
    Comprobacion, Fila, Valor, comprobar_checks, comprobar_no_nulos, violacion_unica,
};
use crate::rpc::error::ErrorRpc;
use crate::validar::cifrado::sobre_valido;
use crate::validar::enlaces;

pub const NULABLES: &[&str] = &["cifrado", "boveda_generacion"];

fn octetos(t: &str) -> usize {
    t.len()
}

/// Longitud en caracteres de `btrim(titulo)` (solo espacios, como `btrim` sin argumentos).
fn largo_titulo(t: &str) -> usize {
    t.trim_matches(' ').chars().count()
}

fn contenido_o_cifrado(f: &Fila) -> bool {
    let en_claro = f.es_nulo("cifrado")
        && f.es_nulo("boveda_generacion")
        && f.texto("titulo")
            .is_none_or(|t| (1..=200).contains(&largo_titulo(t)));
    let cifrada = !f.es_nulo("cifrado")
        && !f.es_nulo("boveda_generacion")
        && f.texto("titulo").is_none_or(str::is_empty)
        && f.texto("contenido_md").is_none_or(str::is_empty)
        && f.texto("cifrado")
            .is_none_or(|c| sobre_valido(c) && octetos(c) <= 1_400_000);
    en_claro || cifrada
}

/// Restricciones `CHECK` de `notas`, por orden alfabético.
pub const CHECKS: &[Comprobacion] = &[
    Comprobacion {
        nombre: "notas_contenido_md_check",
        ok: |f| {
            f.texto("contenido_md")
                .is_none_or(|t| octetos(t) <= 1_000_000)
        },
    },
    Comprobacion {
        nombre: "notas_contenido_o_cifrado",
        ok: contenido_o_cifrado,
    },
    Comprobacion {
        nombre: "notas_version_check",
        ok: |f| f.entero("version").is_none_or(|v| v > 0),
    },
];

/// `actualizar_version_nota` (BEFORE INSERT/UPDATE de `notas` y `credenciales`): versión y marcas.
pub fn version_nota(ctx: &Ctx<'_>, antigua: Option<&Fila>, nueva: &mut Fila) {
    let ahora = ctx.ahora();
    match antigua {
        None => {
            nueva.set("version", Valor::Entero(1));
            nueva.set("creado_en", Valor::Entero(ahora));
            nueva.set("actualizado_en", Valor::Entero(ahora));
        }
        Some(vieja) => {
            nueva.set("id", vieja.get("id").clone());
            nueva.set("usuario_id", vieja.get("usuario_id").clone());
            nueva.set("creado_en", vieja.get("creado_en").clone());
            nueva.set(
                "version",
                Valor::entero_opt(vieja.entero("version").map(|v| v + 1)),
            );
            nueva.set("actualizado_en", Valor::Entero(ahora));
        }
    }
}

/// `select * from notas where id = ? and usuario_id = ?`.
pub fn obtener(ctx: &Ctx<'_>, id: &str, usuario: &str) -> Result<Option<Fila>, ErrorRpc> {
    Fila::leer(
        ctx.tx,
        relacion("notas").expect("notas"),
        "WHERE id = ? AND usuario_id = ?",
        &[Valor::texto(id), Valor::texto(usuario)],
    )
}

/// `select to_jsonb(d) from notas_detalle d where d.id = ? and d.usuario_id = ?`.
pub fn detalle(
    ctx: &Ctx<'_>,
    id: &str,
    usuario: &str,
) -> Result<Option<serde_json::Value>, ErrorRpc> {
    Ok(Fila::leer(
        ctx.tx,
        relacion("notas_detalle").expect("notas_detalle"),
        "WHERE id = ? AND usuario_id = ?",
        &[Valor::texto(id), Valor::texto(usuario)],
    )?
    .map(|f| f.a_json()))
}

/// Fila nueva con el usuario fijo y el contenido por defecto vacío.
#[must_use]
pub fn nueva(ctx: &Ctx<'_>) -> Fila {
    let mut f = Fila::vacia(relacion("notas").expect("notas"));
    f.set("usuario_id", Valor::texto(ctx.usuario));
    f.set("contenido_md", Valor::texto(""));
    f
}

/// `insert into notas ... returning *`.
pub fn insertar(ctx: &Ctx<'_>, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    enlaces::nota_cifrada(ctx, &nueva)?;
    version_nota(ctx, None, &mut nueva);
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    if let Some(id) = nueva.texto("id")
        && Fila::leer(
            ctx.tx,
            relacion("notas").expect("notas"),
            "WHERE id = ?",
            &[Valor::texto(id)],
        )?
        .is_some()
    {
        return Err(violacion_unica("notas_pkey", &["id"], &[id.to_owned()]));
    }
    nueva.insertar(ctx.tx)?;
    Ok(nueva)
}

/// `update notas set ... returning *`.
pub fn actualizar(ctx: &Ctx<'_>, antigua: &Fila, mut nueva: Fila) -> Result<Fila, ErrorRpc> {
    enlaces::nota_cifrada(ctx, &nueva)?;
    version_nota(ctx, Some(antigua), &mut nueva);
    comprobar_no_nulos(&nueva, NULABLES)?;
    comprobar_checks(&nueva, CHECKS)?;
    nueva.actualizar(ctx.tx, &["id"])?;
    Ok(nueva)
}

/// `delete from notas where id = ? and usuario_id = ?` (los enlaces caen en cascada).
pub fn eliminar(ctx: &Ctx<'_>, id: &str, usuario: &str) -> Result<(), ErrorRpc> {
    ctx.tx.execute(
        "DELETE FROM notas WHERE id = ?1 AND usuario_id = ?2",
        (id, usuario),
    )?;
    Ok(())
}

/// `delete from notas where usuario_id = ? and cifrado is not null` (restablecer la bóveda).
pub fn eliminar_cifradas(ctx: &Ctx<'_>, usuario: &str) -> Result<(), ErrorRpc> {
    ctx.tx.execute(
        "DELETE FROM notas WHERE usuario_id = ?1 AND cifrado IS NOT NULL",
        [usuario],
    )?;
    Ok(())
}

/// Sustituye los enlaces de la nota: borra los existentes e inserta los nuevos (cada uno pasa
/// por `enlace_propio`).
pub fn reemplazar_enlaces(
    ctx: &Ctx<'_>,
    nota: &str,
    usuario: &str,
    proyectos: &[String],
    tareas: &[String],
) -> Result<(), ErrorRpc> {
    ctx.tx.execute(
        "DELETE FROM nota_proyectos WHERE nota_id = ?1 AND usuario_id = ?2",
        (nota, usuario),
    )?;
    ctx.tx.execute(
        "DELETE FROM nota_tareas WHERE nota_id = ?1 AND usuario_id = ?2",
        (nota, usuario),
    )?;
    for p in proyectos {
        enlaces::enlace_proyecto(ctx, p, usuario)?;
        ctx.tx.execute(
            "INSERT INTO nota_proyectos (nota_id, proyecto_id, usuario_id) VALUES (?1, ?2, ?3)",
            (nota, p, usuario),
        )?;
    }
    for t in tareas {
        enlaces::enlace_tarea(ctx, t, usuario)?;
        ctx.tx.execute(
            "INSERT INTO nota_tareas (nota_id, tarea_id, usuario_id) VALUES (?1, ?2, ?3)",
            (nota, t, usuario),
        )?;
    }
    Ok(())
}
