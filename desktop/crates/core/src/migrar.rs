//! Migraciones del esquema con instantánea previa verificada.
//!
//! Antes de migrar una base **existente** que tenga migraciones pendientes:
//!
//! 1. se hace una instantánea consistente con la API de copia en caliente de SQLite
//!    (`rusqlite::backup`), que incluye lo confirmado que siga solo en el `-wal`;
//! 2. se comprueba con `PRAGMA integrity_check` y con el número de filas de cada tabla
//!    (instantánea frente a original);
//! 3. solo entonces se migra, **dentro de una transacción** (`rusqlite_migration`).
//!
//! Si la migración falla, la transacción se deshace: la base queda intacta y la instantánea
//! se conserva junto a ella (se devuelve su ruta en el error). Si sale bien, la instantánea
//! también se conserva (`chambapp.db.v<antes>-a-v<despues>-<µs>.bak`); el usuario puede
//! borrarla. La versión del esquema vive en `PRAGMA user_version`.

use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::backup::{Backup, StepResult};
use rusqlite::{Connection, OpenFlags};
use rusqlite_migration::{M, Migrations};

/// Migración 1: esquema inicial (tablas, índices y vistas).
const INICIAL: &str = include_str!("../migraciones/0001_inicial.sql");

/// Lista oficial de migraciones (la n-ésima lleva el esquema a `user_version = n`).
#[must_use]
pub fn migraciones() -> Vec<M<'static>> {
    vec![M::up(INICIAL)]
}

/// Errores de migración.
#[derive(Debug, thiserror::Error)]
pub enum ErrorMigracion {
    /// La base es de una versión posterior a la que esta app conoce.
    #[error("la base de datos es de una versión más nueva ({base}) que esta app ({app})")]
    BaseMasNueva {
        /// `user_version` de la base.
        base: usize,
        /// Última migración conocida.
        app: usize,
    },
    /// No se pudo hacer o verificar la instantánea; no se ha tocado la base.
    #[error("no se pudo crear una instantánea verificada antes de migrar: {0}")]
    Instantanea(String),
    /// La migración falló; la base está intacta y la instantánea se conserva.
    #[error(
        "la migración del esquema falló y se deshizo ({causa}); instantánea conservada en {}",
        .instantanea.as_ref().map_or_else(|| "(no hacía falta)".to_owned(), |p| p.display().to_string())
    )]
    Fallida {
        /// Motivo.
        causa: String,
        /// Instantánea hecha antes de intentarlo.
        instantanea: Option<PathBuf>,
    },
    /// Error de SQLite.
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
}

/// Qué ha pasado.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResultadoMigracion {
    /// `user_version` antes.
    pub desde: usize,
    /// `user_version` después.
    pub hasta: usize,
    /// Instantánea creada (solo si la base ya existía y había algo que migrar).
    pub instantanea: Option<PathBuf>,
}

/// Aplica las migraciones oficiales a `conn` (la base en `ruta_db`).
pub fn migrar(
    conn: &mut Connection,
    ruta_db: &Path,
    ahora_micros: i64,
) -> Result<ResultadoMigracion, ErrorMigracion> {
    migrar_con(conn, ruta_db, ahora_micros, &migraciones())
}

/// Igual que [`migrar`] con una lista de migraciones dada (para pruebas).
pub fn migrar_con(
    conn: &mut Connection,
    ruta_db: &Path,
    ahora_micros: i64,
    lista: &[M<'_>],
) -> Result<ResultadoMigracion, ErrorMigracion> {
    let migraciones = Migrations::new(lista.to_vec());
    let desde = usize::try_from(conn.query_row("PRAGMA user_version", [], |f| f.get::<_, i64>(0))?)
        .unwrap_or(0);
    let ultima = lista.len();
    if desde > ultima {
        return Err(ErrorMigracion::BaseMasNueva {
            base: desde,
            app: ultima,
        });
    }
    if desde == ultima {
        return Ok(ResultadoMigracion {
            desde,
            hasta: desde,
            instantanea: None,
        });
    }
    // Una base recién creada (sin tablas) no tiene nada que proteger.
    let instantanea = if base_vacia(conn)? {
        None
    } else {
        let destino = ruta_instantanea(ruta_db, desde, ultima, ahora_micros);
        hacer_instantanea(conn, &destino)?;
        Some(destino)
    };
    match migraciones.to_latest(conn) {
        Ok(()) => Ok(ResultadoMigracion {
            desde,
            hasta: ultima,
            instantanea,
        }),
        Err(e) => Err(ErrorMigracion::Fallida {
            causa: e.to_string(),
            instantanea,
        }),
    }
}

fn base_vacia(conn: &Connection) -> rusqlite::Result<bool> {
    let n: i64 = conn.query_row(
        "SELECT count(*) FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
        [],
        |f| f.get(0),
    )?;
    Ok(n == 0)
}

fn ruta_instantanea(ruta_db: &Path, desde: usize, hasta: usize, micros: i64) -> PathBuf {
    let nombre = ruta_db.file_name().map_or_else(
        || "chambapp.db".into(),
        |n| n.to_string_lossy().into_owned(),
    );
    ruta_db.with_file_name(format!("{nombre}.v{desde}-a-v{hasta}-{micros}.bak"))
}

/// Copia en caliente y verifica (integridad + filas por tabla).
fn hacer_instantanea(origen: &Connection, destino: &Path) -> Result<(), ErrorMigracion> {
    let fallo = |e: &dyn std::fmt::Display| ErrorMigracion::Instantanea(e.to_string());
    crear_fichero_privado(destino).map_err(|e| fallo(&e))?;
    let resultado = (|| -> Result<(), ErrorMigracion> {
        let mut copia = Connection::open(destino).map_err(|e| fallo(&e))?;
        {
            let backup = Backup::new(origen, &mut copia).map_err(|e| fallo(&e))?;
            loop {
                match backup.step(256).map_err(|e| fallo(&e))? {
                    StepResult::Done => break,
                    StepResult::Busy | StepResult::Locked => {
                        std::thread::sleep(Duration::from_millis(50));
                    }
                    // `More` (y cualquier variante futura): se sigue copiando.
                    _ => {}
                }
            }
        }
        let integridad: String = copia
            .query_row("PRAGMA integrity_check", [], |f| f.get(0))
            .map_err(|e| fallo(&e))?;
        if integridad != "ok" {
            return Err(ErrorMigracion::Instantanea(format!(
                "integrity_check de la instantánea: {integridad}"
            )));
        }
        let (en_origen, en_copia) = (
            recuento_filas(origen).map_err(|e| fallo(&e))?,
            recuento_filas(&copia).map_err(|e| fallo(&e))?,
        );
        if en_origen != en_copia {
            return Err(ErrorMigracion::Instantanea(format!(
                "el recuento de filas de la instantánea no coincide: {en_origen:?} frente a {en_copia:?}"
            )));
        }
        Ok(())
    })();
    if resultado.is_err() {
        // Una instantánea que no se ha podido verificar no sirve: no se deja a medias.
        let _ = fs::remove_file(destino);
    }
    resultado
}

/// Filas de cada tabla (ordenadas por nombre).
pub fn recuento_filas(conn: &Connection) -> rusqlite::Result<Vec<(String, i64)>> {
    let mut tablas = conn.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )?;
    let nombres: Vec<String> = tablas
        .query_map([], |f| f.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    nombres
        .into_iter()
        .map(|t| {
            let n = conn.query_row(&format!("SELECT count(*) FROM \"{t}\""), [], |f| f.get(0))?;
            Ok((t, n))
        })
        .collect()
}

/// Crea (vacío) un fichero accesible solo para el propietario.
pub(crate) fn crear_fichero_privado(ruta: &Path) -> std::io::Result<()> {
    let mut o = OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o.open(ruta).map(drop)
}

/// Abre una instantánea (o cualquier base) en solo lectura; útil para inspeccionarla.
pub fn abrir_solo_lectura(ruta: &Path) -> rusqlite::Result<Connection> {
    Connection::open_with_flags(ruta, OpenFlags::SQLITE_OPEN_READ_ONLY)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tabla_con_datos(ruta: &Path) -> Connection {
        let c = Connection::open(ruta).unwrap();
        c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;")
            .unwrap();
        c
    }

    fn conteo(c: &Connection, tabla: &str) -> i64 {
        c.query_row(&format!("SELECT count(*) FROM {tabla}"), [], |f| f.get(0))
            .unwrap()
    }

    #[test]
    fn base_nueva_se_migra_sin_instantanea() {
        let tmp = tempfile::tempdir().unwrap();
        let ruta = tmp.path().join("chambapp.db");
        let mut c = Connection::open(&ruta).unwrap();
        let r = migrar(&mut c, &ruta, 1).unwrap();
        assert_eq!((r.desde, r.hasta, r.instantanea), (0, 1, None));
        assert!(conteo(&c, "sqlite_master") > 20);
        // Idempotente.
        let r = migrar(&mut c, &ruta, 2).unwrap();
        assert_eq!((r.desde, r.hasta), (1, 1));
        assert_eq!(
            fs::read_dir(tmp.path())
                .unwrap()
                .filter(|e| e
                    .as_ref()
                    .unwrap()
                    .path()
                    .extension()
                    .is_some_and(|x| x == "bak"))
                .count(),
            0
        );
    }

    /// Unix: las instantáneas nacen 0600.
    #[cfg(unix)]
    #[test]
    fn la_instantanea_es_0600() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let ruta = tmp.path().join("chambapp.db");
        let v1 = vec![M::up("CREATE TABLE cosas (id INTEGER PRIMARY KEY) STRICT;")];
        let v2 = vec![
            M::up("CREATE TABLE cosas (id INTEGER PRIMARY KEY) STRICT;"),
            M::up("CREATE TABLE otra (id INTEGER) STRICT;"),
        ];
        let mut c = Connection::open(&ruta).unwrap();
        migrar_con(&mut c, &ruta, 1, &v1).unwrap();
        let inst = migrar_con(&mut c, &ruta, 2, &v2)
            .unwrap()
            .instantanea
            .unwrap();
        assert_eq!(
            fs::metadata(inst).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }

    #[test]
    fn base_mas_nueva_se_rechaza() {
        let tmp = tempfile::tempdir().unwrap();
        let ruta = tmp.path().join("chambapp.db");
        let mut c = Connection::open(&ruta).unwrap();
        c.execute_batch("PRAGMA user_version = 99").unwrap();
        assert!(matches!(
            migrar(&mut c, &ruta, 1),
            Err(ErrorMigracion::BaseMasNueva { base: 99, app: 1 })
        ));
    }

    /// Datos confirmados solo en el `-wal` + una migración que falla: sin pérdidas.
    #[test]
    fn recuperacion_con_datos_solo_en_el_wal_y_migracion_fallida() {
        let tmp = tempfile::tempdir().unwrap();
        let ruta = tmp.path().join("chambapp.db");
        let v1 = vec![M::up(
            "CREATE TABLE cosas (id INTEGER PRIMARY KEY, dato TEXT NOT NULL) STRICT;",
        )];
        let v2_rota = vec![
            M::up("CREATE TABLE cosas (id INTEGER PRIMARY KEY, dato TEXT NOT NULL) STRICT;"),
            M::up("ALTER TABLE cosas ADD COLUMN extra TEXT; INSERT INTO no_existe VALUES (1);"),
        ];
        // Escritor que confirma datos y NO hace checkpoint: viven solo en el -wal.
        let mut escritor = tabla_con_datos(&ruta);
        migrar_con(&mut escritor, &ruta, 1, &v1).unwrap();
        for i in 0..50 {
            escritor
                .execute("INSERT INTO cosas(dato) VALUES (?1)", [format!("fila {i}")])
                .unwrap();
        }
        let wal = ruta.with_file_name("chambapp.db-wal");
        assert!(
            fs::metadata(&wal).unwrap().len() > 0,
            "los datos deben estar en el -wal"
        );
        // Prueba de que el fichero principal NO los tiene: copiarlo solo (sin -wal) pierde las filas.
        let solo_principal = tmp.path().join("solo-principal.db");
        fs::copy(&ruta, &solo_principal).unwrap();
        let sin_wal = Connection::open(&solo_principal).unwrap();
        let visibles: i64 = sin_wal
            .query_row("SELECT count(*) FROM cosas", [], |f| f.get(0))
            .unwrap_or(0);
        assert_eq!(visibles, 0);
        drop(sin_wal);

        // Otra conexión (la del arranque) intenta migrar y falla.
        let mut otra = Connection::open(&ruta).unwrap();
        let error = migrar_con(&mut otra, &ruta, 2, &v2_rota).unwrap_err();
        let ErrorMigracion::Fallida {
            instantanea: Some(inst),
            ..
        } = &error
        else {
            panic!("se esperaba Fallida con instantánea: {error:?}");
        };
        // Base intacta: mismas filas, esquema y versión sin cambios.
        assert_eq!(conteo(&otra, "cosas"), 50);
        let version: i64 = otra
            .query_row("PRAGMA user_version", [], |f| f.get(0))
            .unwrap();
        assert_eq!(version, 1);
        let columnas: i64 = otra
            .query_row("SELECT count(*) FROM pragma_table_info('cosas')", [], |f| {
                f.get(0)
            })
            .unwrap();
        assert_eq!(columnas, 2);
        // Instantánea conservada, con TODAS las filas (incluidas las del -wal) y consistente.
        let copia = abrir_solo_lectura(inst).unwrap();
        assert_eq!(conteo(&copia, "cosas"), 50);
        let ok: String = copia
            .query_row("PRAGMA integrity_check", [], |f| f.get(0))
            .unwrap();
        assert_eq!(ok, "ok");
        drop((copia, otra, escritor));
        // Y tras cerrar todo, la base reabierta sigue teniendo los 50.
        let reabierta = Connection::open(&ruta).unwrap();
        assert_eq!(conteo(&reabierta, "cosas"), 50);
    }

    #[test]
    fn migracion_correcta_conserva_datos_y_deja_instantanea() {
        let tmp = tempfile::tempdir().unwrap();
        let ruta = tmp.path().join("chambapp.db");
        let v1 = vec![M::up(
            "CREATE TABLE cosas (id INTEGER PRIMARY KEY, dato TEXT) STRICT;",
        )];
        let v2 = vec![
            M::up("CREATE TABLE cosas (id INTEGER PRIMARY KEY, dato TEXT) STRICT;"),
            M::up("ALTER TABLE cosas ADD COLUMN extra TEXT;"),
        ];
        let mut c = Connection::open(&ruta).unwrap();
        migrar_con(&mut c, &ruta, 1, &v1).unwrap();
        c.execute("INSERT INTO cosas(dato) VALUES ('a')", [])
            .unwrap();
        let r = migrar_con(&mut c, &ruta, 7, &v2).unwrap();
        assert_eq!((r.desde, r.hasta), (1, 2));
        let inst = r.instantanea.unwrap();
        assert!(inst.to_string_lossy().ends_with(".v1-a-v2-7.bak"));
        assert_eq!(conteo(&c, "cosas"), 1);
        assert_eq!(conteo(&abrir_solo_lectura(&inst).unwrap(), "cosas"), 1);
    }

    #[test]
    fn esquema_real_pasa_la_comprobacion_de_claves_foraneas() {
        let mut c = Connection::open_in_memory().unwrap();
        Migrations::new(migraciones()).to_latest(&mut c).unwrap();
        let n: i64 = c
            .query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |f| {
                f.get(0)
            })
            .unwrap();
        assert_eq!(n, 0);
    }
}
