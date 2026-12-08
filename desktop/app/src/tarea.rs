//! Tarea en curso para la bandeja (D4: la bandeja solo muestra, no inicia ni para).
//!
//! Es una consulta **de solo lectura** sobre `partes_detalle` con `fin_en` nulo, hecha con un
//! lector del núcleo; no pasa por la API REST ni escribe nada.

use chambapp_core::BaseDatos;
use chambapp_core::error::ErrorBase;

/// Un parte abierto (sin `fin_en`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TareaEnCurso {
    /// Título de la tarea.
    pub titulo: String,
    /// Inicio del parte, en microsegundos UTC.
    pub inicio_micros: i64,
}

/// El parte abierto más reciente, si lo hay.
pub fn tarea_en_curso(bd: &BaseDatos) -> Result<Option<TareaEnCurso>, ErrorBase> {
    bd.leer::<_, ErrorBase>(|tx| {
        let mut consulta = tx.prepare(
            "SELECT t.titulo, d.inicio_en
               FROM partes_detalle d JOIN tareas t ON t.id = d.tarea_id
              WHERE d.fin_en IS NULL
              ORDER BY d.inicio_en DESC
              LIMIT 1",
        )?;
        let mut filas = consulta.query([])?;
        match filas.next()? {
            Some(fila) => Ok(Some(TareaEnCurso {
                titulo: fila.get(0)?,
                inicio_micros: fila.get(1)?,
            })),
            None => Ok(None),
        }
    })
}

/// «1 h 05 min», «12 min» o «menos de 1 min».
#[must_use]
pub fn formatear_duracion(segundos: i64) -> String {
    let minutos = segundos.max(0) / 60;
    match minutos {
        0 => "menos de 1 min".to_owned(),
        1..=59 => format!("{minutos} min"),
        _ => format!("{} h {:02} min", minutos / 60, minutos % 60),
    }
}

/// Texto de la entrada de la bandeja. `ahora_micros` es el instante actual (µs UTC).
#[must_use]
pub fn etiqueta(tarea: Option<&TareaEnCurso>, ahora_micros: i64) -> String {
    match tarea {
        None => "Sin tarea en curso".to_owned(),
        Some(t) => {
            let titulo: String = t.titulo.chars().take(40).collect();
            let puntos = if t.titulo.chars().count() > 40 {
                "…"
            } else {
                ""
            };
            let segundos = (ahora_micros - t.inicio_micros) / 1_000_000;
            format!("▶ {titulo}{puntos} · {}", formatear_duracion(segundos))
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use chambapp_core::reloj::{GeneradorSecuencial, RelojFijo};

    use super::*;

    const USUARIO: &str = "00000000-0000-4000-8000-000000000001";

    #[test]
    fn formato_de_duraciones() {
        assert_eq!(formatear_duracion(-5), "menos de 1 min");
        assert_eq!(formatear_duracion(59), "menos de 1 min");
        assert_eq!(formatear_duracion(60), "1 min");
        assert_eq!(formatear_duracion(59 * 60 + 59), "59 min");
        assert_eq!(formatear_duracion(3600), "1 h 00 min");
        assert_eq!(formatear_duracion(3600 + 5 * 60), "1 h 05 min");
        assert_eq!(formatear_duracion(26 * 3600), "26 h 00 min");
    }

    #[test]
    fn etiquetas() {
        assert_eq!(etiqueta(None, 0), "Sin tarea en curso");
        let t = TareaEnCurso {
            titulo: "Revisar PR".into(),
            inicio_micros: 1_000_000,
        };
        assert_eq!(
            etiqueta(Some(&t), 1_000_000 + 83 * 60 * 1_000_000),
            "▶ Revisar PR · 1 h 23 min"
        );
        let larga = TareaEnCurso {
            titulo: "x".repeat(60),
            inicio_micros: 0,
        };
        let e = etiqueta(Some(&larga), 0);
        assert!(e.starts_with(&format!("▶ {}…", "x".repeat(40))), "{e}");
    }

    #[test]
    fn lee_el_parte_abierto_mas_reciente() {
        let tmp = tempfile::tempdir().unwrap();
        let bd = BaseDatos::abrir_en(
            &tmp.path().join("chambapp.db"),
            Arc::new(RelojFijo::nuevo(1_800_000_000_000_000)),
            Arc::new(GeneradorSecuencial::desde(1)),
        )
        .unwrap();
        assert_eq!(tarea_en_curso(&bd).unwrap(), None);

        bd.escribir::<_, ErrorBase>(|tx| {
            tx.execute_batch(&format!(
                "INSERT INTO proyectos (id, usuario_id, nombre, creado_en, actualizado_en)
                   VALUES ('p1', '{USUARIO}', 'Proyecto', 1, 1);
                 INSERT INTO tareas (id, usuario_id, proyecto_id, titulo, creado_en, actualizado_en)
                   VALUES ('t1', '{USUARIO}', 'p1', 'Cerrada', 1, 1),
                          ('t2', '{USUARIO}', 'p1', 'Abierta', 1, 1);
                 INSERT INTO jornadas (id, usuario_id, fecha, zona_horaria, creado_en, actualizado_en)
                   VALUES ('j1', '{USUARIO}', '2026-12-08', 'Europe/Madrid', 1, 1);
                 INSERT INTO partes_horas (id, usuario_id, jornada_id, tarea_id, inicio_en, fin_en,
                                           intervalo_redondeo_minutos, creado_en, actualizado_en)
                   VALUES ('h1', '{USUARIO}', 'j1', 't1', 1000000, 2000000, 0, 1, 1),
                          ('h2', '{USUARIO}', 'j1', 't2', 3000000, NULL, 0, 1, 1);"
            ))?;
            Ok(())
        })
        .unwrap();

        let t = tarea_en_curso(&bd).unwrap().expect("hay un parte abierto");
        assert_eq!(t.titulo, "Abierta");
        assert_eq!(t.inicio_micros, 3_000_000);
    }
}
