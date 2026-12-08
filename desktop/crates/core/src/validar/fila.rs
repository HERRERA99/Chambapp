//! `chambapp_private.validar_fila`: trigger BEFORE INSERT/UPDATE de perfiles, proyectos, tareas,
//! jornadas y partes. Cada función recibe la fila antigua (en `UPDATE`) y la nueva, que modifica
//! (`version`, `creado_en`, `actualizado_en`) y valida con los mismos códigos y el mismo orden
//! que el SQL.
//!
//! El bloqueo `perform 1 from perfiles where id = u for update` no tiene equivalente: el
//! escritor único ya serializa todo.

use rusqlite::OptionalExtension;

use super::zona::zona_valida;
use crate::marco::Ctx;
use crate::repo::{Fila, Valor};
use crate::rpc::error::ErrorRpc;

fn exc<T>(codigo: &str) -> Result<T, ErrorRpc> {
    Err(ErrorRpc::excepcion(codigo))
}

/// Parte común: identidad, versión, marcas de tiempo y `REGISTRO_ELIMINADO`.
fn comun(
    ctx: &Ctx<'_>,
    es_perfil: bool,
    antigua: Option<&Fila>,
    nueva: &mut Fila,
    con_eliminado: bool,
) -> Result<(), ErrorRpc> {
    if let Some(vieja) = antigua {
        let distinto = |col: &str| {
            !vieja.es_nulo(col) && !nueva.es_nulo(col) && vieja.get(col) != nueva.get(col)
        };
        if distinto("id") || distinto("creado_en") || (!es_perfil && distinto("usuario_id")) {
            return exc("IDENTIDAD_INMUTABLE");
        }
        nueva.set(
            "version",
            Valor::entero_opt(vieja.entero("version").map(|v| v + 1)),
        );
        nueva.set("actualizado_en", Valor::Entero(ctx.ahora()));
        if con_eliminado && !vieja.es_nulo("eliminado_en") {
            return exc("REGISTRO_ELIMINADO");
        }
    } else {
        let ahora = ctx.ahora();
        nueva.set("version", Valor::Entero(1));
        nueva.set("creado_en", Valor::Entero(ahora));
        nueva.set("actualizado_en", Valor::Entero(ahora));
    }
    Ok(())
}

fn zona_ok(nueva: &Fila) -> Result<(), ErrorRpc> {
    // `not exists(select ... where name = new.zona_horaria)`: un `NULL` tampoco existe.
    match nueva.texto("zona_horaria") {
        Some(z) if zona_valida(z) => Ok(()),
        _ => exc("ZONA_HORARIA_INVALIDA"),
    }
}

/// `validar_fila` sobre `perfiles`.
pub fn perfil(ctx: &Ctx<'_>, antigua: Option<&Fila>, nueva: &mut Fila) -> Result<(), ErrorRpc> {
    comun(ctx, true, antigua, nueva, false)?;
    zona_ok(nueva)
}

/// `validar_fila` sobre `proyectos`.
pub fn proyecto(ctx: &Ctx<'_>, antigua: Option<&Fila>, nueva: &mut Fila) -> Result<(), ErrorRpc> {
    comun(ctx, false, antigua, nueva, true)
}

/// `validar_fila` sobre `jornadas`.
pub fn jornada(ctx: &Ctx<'_>, antigua: Option<&Fila>, nueva: &mut Fila) -> Result<(), ErrorRpc> {
    comun(ctx, false, antigua, nueva, false)?;
    zona_ok(nueva)?;
    if let Some(vieja) = antigua {
        let cambia = |col: &str| match (vieja.get(col), nueva.get(col)) {
            (Valor::Nulo, Valor::Nulo) => false,
            (a, b) => a != b,
        };
        // `new.fecha <> old.fecha or new.zona_horaria <> old.zona_horaria or
        //  new.configuracion_id is distinct from old.configuracion_id`
        let distinto_no_nulo = |col: &str| {
            !vieja.es_nulo(col) && !nueva.es_nulo(col) && vieja.get(col) != nueva.get(col)
        };
        if distinto_no_nulo("fecha")
            || distinto_no_nulo("zona_horaria")
            || cambia("configuracion_id")
        {
            return exc("HISTORIAL_JORNADA_INMUTABLE");
        }
    }
    Ok(())
}

/// `validar_fila` sobre `tareas`.
pub fn tarea(ctx: &Ctx<'_>, antigua: Option<&Fila>, nueva: &mut Fila) -> Result<(), ErrorRpc> {
    comun(ctx, false, antigua, nueva, true)?;
    let usuario = nueva.texto("usuario_id").unwrap_or_default().to_owned();
    let proyecto_id = nueva.texto("proyecto_id").map(str::to_owned);
    let padre: Option<(Option<i64>, Option<i64>)> = match &proyecto_id {
        Some(p) => ctx
            .tx
            .query_row(
                "SELECT eliminado_en, archivado_en FROM proyectos WHERE id = ?1 AND usuario_id = ?2",
                (p, &usuario),
                |f| Ok((f.get(0)?, f.get(1)?)),
            )
            .optional()?,
        None => None,
    };
    let Some((p_eliminado, p_archivado)) = padre else {
        return exc("PROYECTO_NO_DISPONIBLE");
    };
    let proyecto_cambia = match antigua {
        None => true,
        Some(v) => {
            !nueva.es_nulo("proyecto_id") && v.get("proyecto_id") != nueva.get("proyecto_id")
        }
    };
    if nueva.es_nulo("eliminado_en")
        && (p_eliminado.is_some() || (p_archivado.is_some() && proyecto_cambia))
    {
        return exc("PROYECTO_NO_DISPONIBLE");
    }
    Ok(())
}

/// `chambapp_private.validar_fichaje` (BEFORE INSERT/UPDATE de `fichajes`): identidad inmutable,
/// fichaje borrado, versión y marcas de tiempo, e `INTERVALO_REAL_FUTURO` mientras no esté borrado.
pub fn fichaje(ctx: &Ctx<'_>, antigua: Option<&Fila>, nueva: &mut Fila) -> Result<(), ErrorRpc> {
    comun(ctx, false, antigua, nueva, true)?;
    let ahora = ctx.ahora();
    if nueva.es_nulo("eliminado_en")
        && (nueva.entero("inicio_en").is_some_and(|i| i > ahora)
            || nueva.entero("fin_en").is_some_and(|f| f > ahora))
    {
        return exc("INTERVALO_REAL_FUTURO");
    }
    Ok(())
}

type Padre = (Option<i64>, Option<i64>, Option<i64>, Option<i64>);

/// `validar_fila` sobre `partes_horas`.
pub fn parte(ctx: &Ctx<'_>, antigua: Option<&Fila>, nueva: &mut Fila) -> Result<(), ErrorRpc> {
    comun(ctx, false, antigua, nueva, true)?;
    if !nueva.es_nulo("eliminado_en") {
        return Ok(());
    }
    let usuario = nueva.texto("usuario_id").unwrap_or_default().to_owned();
    let tarea_id = nueva.texto("tarea_id").map(str::to_owned);
    let padre: Option<Padre> = match &tarea_id {
        Some(t) => ctx
            .tx
            .query_row(
                "SELECT t.eliminado_en, t.archivado_en, p.eliminado_en, p.archivado_en
                 FROM tareas t JOIN proyectos p ON p.id = t.proyecto_id
                 WHERE t.id = ?1 AND t.usuario_id = ?2",
                (t, &usuario),
                |f| Ok((f.get(0)?, f.get(1)?, f.get(2)?, f.get(3)?)),
            )
            .optional()?,
        None => None,
    };
    let Some((t_eliminada, t_archivada, p_eliminado, p_archivado)) = padre else {
        return exc("TAREA_NO_DISPONIBLE");
    };
    let tarea_cambia = match antigua {
        None => true,
        Some(v) => !nueva.es_nulo("tarea_id") && v.get("tarea_id") != nueva.get("tarea_id"),
    };
    if t_eliminada.is_some()
        || p_eliminado.is_some()
        || (tarea_cambia && (t_archivada.is_some() || p_archivado.is_some()))
    {
        return exc("TAREA_NO_DISPONIBLE");
    }
    let ahora = ctx.ahora();
    if nueva.entero("inicio_en").is_some_and(|i| i > ahora)
        || nueva.entero("fin_en").is_some_and(|f| f > ahora)
    {
        return exc("INTERVALO_REAL_FUTURO");
    }
    if let Some(vieja) = antigua
        && !vieja.es_nulo("fin_en")
        && nueva.es_nulo("fin_en")
    {
        return exc("NO_REABRIR_PARTE");
    }
    let jornada = match nueva.texto("jornada_id") {
        Some(j) => ctx
            .tx
            .query_row(
                "SELECT 1 FROM jornadas WHERE id = ?1 AND usuario_id = ?2",
                (j, &usuario),
                |f| f.get::<_, i64>(0),
            )
            .optional()?,
        None => None,
    };
    if jornada.is_none() {
        return exc("JORNADA_NO_DISPONIBLE");
    }
    Ok(())
}
