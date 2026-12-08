//! Cargador de fixtures **solo para pruebas** (feature de Cargo `fixtures`).
//!
//! Acepta una copia en formato `chambapp-servidor-datos` v1 (el que produce
//! `chambapp_copia_exportar` en `docker/db/local/20261109000000_local_edition.sql`) y deja la
//! base exactamente con esas filas, en una transacción. No ejecuta las reglas de restauración
//! de `chambapp_copia_importar` (llegan en el hito 6): inserta las filas tal cual, con las
//! restricciones del esquema y la comprobación de claves foráneas, y rota la generación de los
//! datos como hace la importación de Docker.
//!
//! **No está en la API HTTP ni en las builds que se distribuyen.** Trabaja con el directorio de
//! datos **fuera de uso**: toma el cerrojo exclusivo (`chambapp.lock`) y falla si otro proceso lo
//! tiene. Ciclo de pruebas: directorio temporal -> `fixture cargar` -> arrancar el servidor ->
//! pruebas -> parar -> descartar el directorio.

use std::path::Path;
use std::sync::Arc;

use rusqlite::types::Value as Sql;
use rusqlite::{Transaction, params_from_iter};
use serde_json::Value;

use crate::BaseDatos;
use crate::catalogo::{self, TABLAS_COPIA, Tipo};
use crate::datos::{DirectorioDatos, ErrorDatos};
use crate::error::ErrorBase;
use crate::instalacion::USUARIO_LOCAL;
use crate::reloj::{GeneradorAleatorio, RelojSistema};
use crate::tiempo::{normalizar_fecha, normalizar_uuid, numero_a_micros, parsear_timestamptz};

/// Tablas privadas que la importación vacía (`chambapp_local.tablas_vaciadas`).
const TABLAS_VACIADAS: [&str; 3] = [
    "privado_operaciones_cronometro",
    "privado_operaciones_fichajes",
    "privado_traspasos",
];

/// Errores del cargador.
#[derive(Debug, thiserror::Error)]
pub enum ErrorFixture {
    /// El directorio de datos está en uso u otro problema de directorio.
    #[error(transparent)]
    Datos(#[from] ErrorDatos),
    /// Error de base de datos.
    #[error(transparent)]
    Base(#[from] ErrorBase),
    /// SQLite rechazó una fila.
    #[error("{tabla}: {fuente}")]
    Fila {
        /// Tabla afectada.
        tabla: String,
        /// Error de SQLite.
        fuente: rusqlite::Error,
    },
    /// Error de SQLite fuera de una fila concreta.
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    /// La copia no es válida.
    #[error("copia no válida: {0}")]
    Copia(String),
    /// No se pudo leer el fichero.
    #[error("no se puede leer {ruta}: {fuente}")]
    Lectura {
        /// Fichero.
        ruta: String,
        /// Error original.
        fuente: std::io::Error,
    },
}

/// Filas cargadas por tabla.
pub type ResumenCarga = Vec<(String, usize)>;

/// Carga `copia` (fichero JSON) en el directorio de datos `datos`, que debe estar libre.
pub fn cargar_fichero(datos: &Path, copia: &Path) -> Result<ResumenCarga, ErrorFixture> {
    let texto = std::fs::read_to_string(copia).map_err(|fuente| ErrorFixture::Lectura {
        ruta: copia.display().to_string(),
        fuente,
    })?;
    let json: Value = serde_json::from_str(&texto)
        .map_err(|e| ErrorFixture::Copia(format!("JSON inválido: {e}")))?;
    let directorio = DirectorioDatos::abrir(datos)?;
    let bd = BaseDatos::abrir(
        &directorio,
        Arc::new(RelojSistema),
        Arc::new(GeneradorAleatorio),
    )?;
    cargar_copia(&bd, &json)
}

/// Carga una copia ya leída en `bd` (transacción exclusiva).
pub fn cargar_copia(bd: &BaseDatos, json: &Value) -> Result<ResumenCarga, ErrorFixture> {
    // Se admite también el envoltorio de la RPC de importar: {generacion_esperada, datos}.
    let copia = json
        .get("datos")
        .filter(|_| json.get("tablas").is_none())
        .unwrap_or(json);
    validar_forma(copia)?;
    let tablas = copia["tablas"].as_object().expect("validado");
    let nueva = bd.ids().nuevo().hyphenated().to_string();
    bd.escribir_exclusivo(|tx| {
        tx.execute_batch("PRAGMA defer_foreign_keys = ON")?;
        for t in TABLAS_VACIADAS {
            tx.execute(&format!("DELETE FROM {t}"), [])?;
        }
        for t in TABLAS_COPIA.iter().rev() {
            tx.execute(&format!("DELETE FROM {t}"), [])?;
        }
        let mut resumen = Vec::new();
        for t in TABLAS_COPIA {
            let filas = tablas[&format!("public.{t}")].as_array().expect("validado");
            for fila in filas {
                insertar(tx, t, fila)?;
            }
            resumen.push((format!("public.{t}"), filas.len()));
        }
        if let Some(rota) = primera_clave_rota(tx)? {
            return Err(ErrorFixture::Copia(format!("referencia rota: {rota}")));
        }
        let perfiles: i64 = tx.query_row("SELECT count(*) FROM perfiles", [], |f| f.get(0))?;
        if perfiles != 1 {
            return Err(ErrorFixture::Copia("perfil".into()));
        }
        tx.execute("UPDATE instalacion SET generacion_datos = ?1", [&nueva])?;
        Ok(resumen)
    })
}

fn validar_forma(copia: &Value) -> Result<(), ErrorFixture> {
    let malo = |m: &str| Err(ErrorFixture::Copia(m.to_owned()));
    if copia.get("formato").and_then(Value::as_str) != Some("chambapp-servidor-datos")
        || copia.get("version") != Some(&Value::from(1))
        || copia.get("usuario_id").and_then(Value::as_str) != Some(USUARIO_LOCAL)
    {
        return malo("formato");
    }
    let Some(tablas) = copia.get("tablas").and_then(Value::as_object) else {
        return malo("formato");
    };
    for clave in tablas.keys() {
        let conocida = TABLAS_COPIA.iter().any(|t| clave == &format!("public.{t}"));
        if !conocida {
            return Err(ErrorFixture::Copia(format!("tabla desconocida: {clave}")));
        }
    }
    for t in TABLAS_COPIA {
        let clave = format!("public.{t}");
        let Some(filas) = tablas.get(&clave).and_then(Value::as_array) else {
            return Err(ErrorFixture::Copia(format!("falta la tabla {clave}")));
        };
        if filas.iter().any(|f| !f.is_object()) {
            return Err(ErrorFixture::Copia(format!("fila de {clave}")));
        }
    }
    Ok(())
}

fn insertar(tx: &Transaction<'_>, tabla: &str, fila: &Value) -> Result<(), ErrorFixture> {
    let rel = catalogo::relacion(tabla).expect("tabla del catálogo");
    let mut nombres = Vec::new();
    let mut valores = Vec::new();
    for c in rel.columnas {
        if let Some(v) = fila.get(c.nombre) {
            nombres.push(c.nombre);
            valores.push(convertir(tabla, c.nombre, c.tipo, v)?);
        }
    }
    let marcas = vec!["?"; nombres.len()].join(", ");
    let sql = format!(
        "INSERT INTO {tabla} ({}) VALUES ({marcas})",
        nombres.join(", ")
    );
    tx.execute(&sql, params_from_iter(valores))
        .map_err(|fuente| ErrorFixture::Fila {
            tabla: format!("public.{tabla}"),
            fuente,
        })?;
    Ok(())
}

fn convertir(tabla: &str, columna: &str, tipo: Tipo, v: &Value) -> Result<Sql, ErrorFixture> {
    let mala = |que: &str| {
        ErrorFixture::Copia(format!(
            "public.{tabla}.{columna}: valor no válido para {que}: {v}"
        ))
    };
    if v.is_null() {
        return Ok(Sql::Null);
    }
    let texto = || match v {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    };
    Ok(match tipo {
        Tipo::Uuid => Sql::Text(
            texto()
                .and_then(|s| normalizar_uuid(&s))
                .ok_or_else(|| mala("uuid"))?,
        ),
        Tipo::Texto => Sql::Text(texto().ok_or_else(|| mala("text"))?),
        Tipo::Fecha => Sql::Text(
            texto()
                .and_then(|s| normalizar_fecha(&s))
                .ok_or_else(|| mala("date"))?,
        ),
        Tipo::Ts => Sql::Integer(
            v.as_str()
                .and_then(parsear_timestamptz)
                .ok_or_else(|| mala("timestamptz"))?,
        ),
        Tipo::Entero => Sql::Integer(
            v.as_i64()
                .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
                .ok_or_else(|| mala("integer"))?,
        ),
        Tipo::Bool => Sql::Integer(match v {
            Value::Bool(b) => i64::from(*b),
            Value::String(s) if s == "true" => 1,
            Value::String(s) if s == "false" => 0,
            _ => return Err(mala("boolean")),
        }),
        Tipo::Json => Sql::Text(v.to_string()),
        Tipo::Num => Sql::Integer(
            texto()
                .and_then(|s| numero_a_micros(&s))
                .ok_or_else(|| mala("numeric"))?,
        ),
        Tipo::ArrUuid => return Err(mala("uuid[]")),
    })
}

/// Primera FK incumplida (`tabla -> padre`), o `None`.
fn primera_clave_rota(tx: &Transaction<'_>) -> rusqlite::Result<Option<String>> {
    let mut st = tx.prepare("SELECT \"table\", parent FROM pragma_foreign_key_check LIMIT 1")?;
    let mut filas = st.query([])?;
    Ok(match filas.next()? {
        Some(f) => Some(format!(
            "{} -> {}",
            f.get::<_, String>(0)?,
            f.get::<_, String>(1)?
        )),
        None => None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conexion::base_de_prueba;
    use serde_json::json;

    const U: &str = USUARIO_LOCAL;

    fn copia_base(extra: &Value) -> Value {
        let mut tablas: serde_json::Map<String, Value> = TABLAS_COPIA
            .iter()
            .map(|t| (format!("public.{t}"), json!([])))
            .collect();
        tablas.insert(
            "public.perfiles".into(),
            json!([{"id": U, "nombre": "Ada", "zona_horaria": "Europe/Madrid",
              "intervalo_redondeo_minutos": 15, "modo_redondeo": "superior",
              "creado_en": "2026-01-01T00:00:00+00:00", "actualizado_en": "2026-01-01T00:00:00+00:00",
              "version": 2, "onboarding_completado": true, "preferencias": {"moneda": "EUR"}}]),
        );
        if let Some(o) = extra.as_object() {
            for (k, v) in o {
                tablas.insert(format!("public.{k}"), v.clone());
            }
        }
        json!({"formato": "chambapp-servidor-datos", "version": 1, "usuario_id": U, "tablas": tablas})
    }

    #[test]
    fn carga_filas_tal_cual_y_rota_la_generacion() {
        let tmp = tempfile::tempdir().unwrap();
        let bd = base_de_prueba(tmp.path());
        let antes = bd.copia_estado().unwrap();
        let copia = copia_base(&json!({
            "proyectos": [{"id": "A0000000-0000-4000-8000-000000000031", "usuario_id": U, "nombre": "Alfa",
               "descripcion": null, "archivado_en": null, "eliminado_en": null,
               "creado_en": "2026-01-01T00:00:00.123456+00:00", "actualizado_en": "2026-01-01T00:00:00+00:00",
               "version": 1, "cliente": null, "presupuesto_minutos": 6000}]
        }));
        let resumen = cargar_copia(&bd, &copia).unwrap();
        assert!(resumen.contains(&("public.proyectos".to_owned(), 1)));
        let despues = bd.copia_estado().unwrap();
        assert_eq!(antes.instalacion, despues.instalacion);
        assert_ne!(antes.generacion, despues.generacion);
        let (id, creado, nombre): (String, i64, String) = bd
            .leer::<_, rusqlite::Error>(|tx| {
                tx.query_row(
                    "SELECT id, creado_en, (SELECT nombre FROM perfiles) FROM proyectos",
                    [],
                    |f| Ok((f.get(0)?, f.get(1)?, f.get(2)?)),
                )
            })
            .unwrap();
        assert_eq!(id, "a0000000-0000-4000-8000-000000000031");
        assert_eq!(creado % 1_000_000, 123_456);
        assert_eq!(nombre, "Ada");
    }

    #[test]
    fn recargar_reemplaza_todo() {
        let tmp = tempfile::tempdir().unwrap();
        let bd = base_de_prueba(tmp.path());
        let con = copia_base(
            &json!({"proyectos": [{"id": "a0000000-0000-4000-8000-000000000031", "usuario_id": U,
            "nombre": "Alfa", "creado_en": "2026-01-01T00:00:00+00:00", "actualizado_en": "2026-01-01T00:00:00+00:00"}]}),
        );
        cargar_copia(&bd, &con).unwrap();
        cargar_copia(&bd, &copia_base(&json!({}))).unwrap();
        let n: i64 = bd
            .leer::<_, rusqlite::Error>(|tx| {
                tx.query_row("SELECT count(*) FROM proyectos", [], |f| f.get(0))
            })
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn rechaza_y_no_cambia_nada() {
        let tmp = tempfile::tempdir().unwrap();
        let bd = base_de_prueba(tmp.path());
        let antes = bd.copia_estado().unwrap();
        let mut malas = vec![];
        malas.push(json!({"formato": "otro"}));
        let mut c = copia_base(&json!({}));
        c["tablas"]["public.rara"] = json!([]);
        malas.push(c);
        let mut c = copia_base(&json!({}));
        c["tablas"].as_object_mut().unwrap().remove("public.notas");
        malas.push(c);
        // Referencia rota: tarea sin proyecto.
        malas.push(copia_base(&json!({"tareas": [{"id": "a0000000-0000-4000-8000-000000000041", "usuario_id": U,
            "proyecto_id": "a0000000-0000-4000-8000-0000000000ff", "titulo": "X",
            "creado_en": "2026-01-01T00:00:00+00:00", "actualizado_en": "2026-01-01T00:00:00+00:00"}]})));
        // Tipo inválido y CHECK incumplido.
        malas.push(copia_base(
            &json!({"proyectos": [{"id": "no-uuid", "usuario_id": U, "nombre": "x"}]}),
        ));
        malas.push(copia_base(&json!({"proyectos": [{"id": "a0000000-0000-4000-8000-000000000031", "usuario_id": U,
            "nombre": "   ", "creado_en": "2026-01-01T00:00:00+00:00", "actualizado_en": "2026-01-01T00:00:00+00:00"}]})));
        for mala in malas {
            assert!(cargar_copia(&bd, &mala).is_err(), "{mala}");
        }
        assert_eq!(bd.copia_estado().unwrap(), antes);
        let nombre: String = bd
            .leer::<_, rusqlite::Error>(|tx| {
                tx.query_row("SELECT nombre FROM perfiles", [], |f| f.get(0))
            })
            .unwrap();
        assert_eq!(nombre, "Usuario");
    }

    #[test]
    fn acepta_el_envoltorio_de_importar() {
        let tmp = tempfile::tempdir().unwrap();
        let bd = base_de_prueba(tmp.path());
        let env = json!({"generacion_esperada": "x", "datos": copia_base(&json!({}))});
        cargar_copia(&bd, &env).unwrap();
    }

    #[test]
    fn el_directorio_en_uso_se_rechaza() {
        let tmp = tempfile::tempdir().unwrap();
        let _en_uso = DirectorioDatos::abrir(tmp.path()).unwrap();
        let f = tmp.path().join("c.json");
        std::fs::write(&f, copia_base(&json!({})).to_string()).unwrap();
        assert!(matches!(
            cargar_fichero(tmp.path(), &f),
            Err(ErrorFixture::Datos(ErrorDatos::YaAbierto { .. }))
        ));
    }
}
