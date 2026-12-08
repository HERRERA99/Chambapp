//! Conexiones: escritor único, lectores, cerrojo de instalación, reloj e identificadores.
//!
//! * **Escritor único** tras un `Mutex` (`journal_mode=WAL`, `foreign_keys=ON`,
//!   `synchronous=FULL`, `busy_timeout`). `FULL` garantiza que ninguna respuesta de escritura
//!   se envía antes de un commit duradero (PLAN-16, "Pragmas").
//! * **Lectores** de solo lectura en WAL (un pequeño conjunto reutilizable); cada lectura es una
//!   transacción, así que ve una instantánea coherente.
//! * **`RwLock` de instalación**: compartido para peticiones normales (lecturas y escrituras),
//!   exclusivo para importar copias (equivale a los `advisory locks` de Postgres).
//!   El orden es siempre cerrojo de instalación -> reserva del escritor -> `BEGIN IMMEDIATE`.
//! * [`Reloj`] y [`GeneradorId`] inyectables.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, RwLock};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags, Transaction, TransactionBehavior};

use crate::colacion::{NOMBRE_COLACION, comparar};
use crate::datos::DirectorioDatos;
use crate::error::ErrorBase;
use crate::instalacion;
use crate::migrar::{self, ResultadoMigracion, crear_fichero_privado};
use crate::reloj::{GeneradorId, Reloj};

/// Tiempo máximo de espera ante una base bloqueada por otra conexión.
const ESPERA_BLOQUEO: Duration = Duration::from_secs(5);
/// Lectores que se conservan para reutilizar.
const LECTORES_EN_RESERVA: usize = 8;

fn sin_envenenar<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// La base de datos SQLite de una instalación.
pub struct BaseDatos {
    ruta: PathBuf,
    escritor: Mutex<Connection>,
    lectores: Mutex<Vec<Connection>>,
    instalacion: RwLock<()>,
    reloj: Arc<dyn Reloj>,
    ids: Arc<dyn GeneradorId>,
    migracion: ResultadoMigracion,
}

impl std::fmt::Debug for BaseDatos {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BaseDatos")
            .field("ruta", &self.ruta)
            .finish_non_exhaustive()
    }
}

impl BaseDatos {
    /// Abre (y crea o migra si hace falta) la base del directorio de datos.
    pub fn abrir(
        directorio: &DirectorioDatos,
        reloj: Arc<dyn Reloj>,
        ids: Arc<dyn GeneradorId>,
    ) -> Result<Self, ErrorBase> {
        Self::abrir_en(&directorio.ruta_base_datos(), reloj, ids)
    }

    /// Igual que [`BaseDatos::abrir`] sobre una ruta de fichero concreta.
    ///
    /// Quien llama es responsable de haber tomado antes el cerrojo del directorio y de que el
    /// directorio sea privado (ver [`crate::datos`]).
    pub fn abrir_en(
        ruta: &Path,
        reloj: Arc<dyn Reloj>,
        ids: Arc<dyn GeneradorId>,
    ) -> Result<Self, ErrorBase> {
        match crear_fichero_privado(ruta) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.into()),
        }
        let mut escritor = Connection::open(ruta)?;
        configurar(&escritor)?;
        let modo: String = escritor.query_row("PRAGMA journal_mode = WAL", [], |f| f.get(0))?;
        if !modo.eq_ignore_ascii_case("wal") {
            return Err(ErrorBase::Inconsistente(format!(
                "no se pudo activar el modo WAL (modo actual: {modo})"
            )));
        }
        escritor.pragma_update(None, "foreign_keys", true)?;
        escritor.pragma_update(None, "synchronous", "FULL")?;
        let migracion = migrar::migrar(&mut escritor, ruta, reloj.ahora_micros())?;
        {
            let tx = escritor.transaction_with_behavior(TransactionBehavior::Immediate)?;
            instalacion::asegurar(&tx, reloj.as_ref(), ids.as_ref())?;
            tx.commit()?;
        }
        Ok(Self {
            ruta: ruta.to_path_buf(),
            escritor: Mutex::new(escritor),
            lectores: Mutex::new(Vec::new()),
            instalacion: RwLock::new(()),
            reloj,
            ids,
            migracion,
        })
    }

    /// Ruta del fichero de la base.
    #[must_use]
    pub fn ruta(&self) -> &Path {
        &self.ruta
    }

    /// Reloj inyectado.
    #[must_use]
    pub fn reloj(&self) -> &Arc<dyn Reloj> {
        &self.reloj
    }

    /// Generador de identificadores inyectado.
    #[must_use]
    pub fn ids(&self) -> &Arc<dyn GeneradorId> {
        &self.ids
    }

    /// Qué migración se aplicó al abrir.
    #[must_use]
    pub fn migracion(&self) -> &ResultadoMigracion {
        &self.migracion
    }

    /// Escritura normal: cerrojo de instalación compartido + escritor + `BEGIN IMMEDIATE`.
    /// Confirma (`COMMIT` duradero) solo si `f` devuelve `Ok`.
    pub fn escribir<T, E>(&self, f: impl FnOnce(&Transaction<'_>) -> Result<T, E>) -> Result<T, E>
    where
        E: From<rusqlite::Error>,
    {
        let _compartido = self
            .instalacion
            .read()
            .unwrap_or_else(PoisonError::into_inner);
        self.escribir_sin_cerrojo(f)
    }

    /// Escritura con el cerrojo de instalación **exclusivo** (importar copias).
    pub fn escribir_exclusivo<T, E>(
        &self,
        f: impl FnOnce(&Transaction<'_>) -> Result<T, E>,
    ) -> Result<T, E>
    where
        E: From<rusqlite::Error>,
    {
        let _exclusivo = self
            .instalacion
            .write()
            .unwrap_or_else(PoisonError::into_inner);
        self.escribir_sin_cerrojo(f)
    }

    fn escribir_sin_cerrojo<T, E>(
        &self,
        f: impl FnOnce(&Transaction<'_>) -> Result<T, E>,
    ) -> Result<T, E>
    where
        E: From<rusqlite::Error>,
    {
        let mut conn = sin_envenenar(&self.escritor);
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let valor = f(&tx)?;
        tx.commit()?;
        Ok(valor)
    }

    /// Lectura coherente (una transacción de lectura sobre un lector) con el cerrojo de
    /// instalación compartido.
    pub fn leer<T, E>(&self, f: impl FnOnce(&Transaction<'_>) -> Result<T, E>) -> Result<T, E>
    where
        E: From<rusqlite::Error>,
    {
        let _compartido = self
            .instalacion
            .read()
            .unwrap_or_else(PoisonError::into_inner);
        let reutilizado = sin_envenenar(&self.lectores).pop();
        let mut conn = match reutilizado {
            Some(c) => c,
            None => abrir_lector(&self.ruta)?,
        };
        let resultado = (|| {
            let tx = conn.transaction()?;
            let valor = f(&tx)?;
            drop(tx); // solo lectura: se deshace.
            Ok(valor)
        })();
        let mut reserva = sin_envenenar(&self.lectores);
        if reserva.len() < LECTORES_EN_RESERVA {
            reserva.push(conn);
        }
        resultado
    }

    /// Estado de la instalación (`chambapp_copia_estado`).
    pub fn copia_estado(&self) -> Result<instalacion::EstadoCopia, ErrorBase> {
        self.leer(instalacion::estado)
    }
}

fn configurar(conn: &Connection) -> rusqlite::Result<()> {
    conn.busy_timeout(ESPERA_BLOQUEO)?;
    conn.create_collation(NOMBRE_COLACION, comparar)?;
    Ok(())
}

fn abrir_lector(ruta: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open_with_flags(
        ruta,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    configurar(&conn)?;
    Ok(conn)
}

#[cfg(test)]
pub(crate) use tests::base_de_prueba;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::instalacion::USUARIO_LOCAL;
    use crate::reloj::{GeneradorSecuencial, RelojFijo};

    pub(crate) fn base_de_prueba(dir: &Path) -> BaseDatos {
        BaseDatos::abrir_en(
            &dir.join("chambapp.db"),
            Arc::new(RelojFijo::nuevo(1_800_000_000_000_000)),
            Arc::new(GeneradorSecuencial::desde(1)),
        )
        .unwrap()
    }

    #[test]
    fn pragmas_del_escritor() {
        let tmp = tempfile::tempdir().unwrap();
        let bd = base_de_prueba(tmp.path());
        bd.escribir::<_, rusqlite::Error>(|tx| {
            let g = |p: &str| {
                tx.query_row(&format!("PRAGMA {p}"), [], |f| f.get::<_, i64>(0))
                    .unwrap()
            };
            assert_eq!(g("foreign_keys"), 1);
            assert_eq!(g("synchronous"), 2, "FULL");
            assert!(g("busy_timeout") >= 1000);
            let modo: String = tx
                .query_row("PRAGMA journal_mode", [], |f| f.get(0))
                .unwrap();
            assert_eq!(modo, "wal");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn base_nueva_crea_instalacion_y_perfil_por_defecto() {
        let tmp = tempfile::tempdir().unwrap();
        let bd = base_de_prueba(tmp.path());
        let estado = bd.copia_estado().unwrap();
        assert_eq!(estado.instalacion, "00000000-0000-4000-8000-000000000001");
        assert_eq!(estado.generacion, "00000000-0000-4000-8000-000000000002");
        let fila: (String, String, String, i64, String, i64, i64, i64, i64, String) = bd
            .leer::<_, rusqlite::Error>(|tx| {
                tx.query_row("SELECT id, nombre, zona_horaria, intervalo_redondeo_minutos, modo_redondeo, creado_en, actualizado_en, version, onboarding_completado, preferencias FROM perfiles", [], |f| {
                    Ok((f.get(0)?, f.get(1)?, f.get(2)?, f.get(3)?, f.get(4)?, f.get(5)?, f.get(6)?, f.get(7)?, f.get(8)?, f.get(9)?))
                })
            })
            .unwrap();
        assert_eq!(
            fila,
            (
                USUARIO_LOCAL.into(),
                "Usuario".into(),
                "Europe/Madrid".into(),
                15,
                "superior".into(),
                1_800_000_000_000_000,
                1_800_000_000_000_000,
                1,
                0,
                "{}".into()
            )
        );
    }

    /// Unix: la base, su `-wal` y su `-shm` son solo del propietario (0600).
    #[cfg(unix)]
    #[test]
    fn los_ficheros_de_la_base_son_0600() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let bd = base_de_prueba(tmp.path());
        bd.escribir::<_, rusqlite::Error>(|tx| tx.execute("UPDATE perfiles SET nombre = 'x'", []))
            .unwrap();
        for nombre in ["chambapp.db", "chambapp.db-wal", "chambapp.db-shm"] {
            let modo = std::fs::metadata(tmp.path().join(nombre))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(modo, 0o600, "{nombre}");
        }
    }

    #[test]
    fn reabrir_conserva_la_instalacion() {
        let tmp = tempfile::tempdir().unwrap();
        let primera = base_de_prueba(tmp.path()).copia_estado().unwrap();
        let segunda = base_de_prueba(tmp.path()).copia_estado().unwrap();
        assert_eq!(primera, segunda);
    }

    #[test]
    fn el_lector_no_puede_escribir_y_ve_lo_confirmado() {
        let tmp = tempfile::tempdir().unwrap();
        let bd = base_de_prueba(tmp.path());
        let error =
            bd.leer::<_, rusqlite::Error>(|tx| tx.execute("UPDATE perfiles SET nombre = 'x'", []));
        assert!(error.is_err());
        bd.escribir::<_, rusqlite::Error>(|tx| {
            tx.execute("UPDATE perfiles SET nombre = 'Ana'", [])
        })
        .unwrap();
        let nombre: String = bd
            .leer::<_, rusqlite::Error>(|tx| {
                tx.query_row("SELECT nombre FROM perfiles", [], |f| f.get(0))
            })
            .unwrap();
        assert_eq!(nombre, "Ana");
    }

    #[test]
    fn escritura_con_error_se_deshace() {
        let tmp = tempfile::tempdir().unwrap();
        let bd = base_de_prueba(tmp.path());
        let r: Result<(), rusqlite::Error> = bd.escribir(|tx| {
            tx.execute("UPDATE perfiles SET nombre = 'Ana'", [])?;
            tx.execute("UPDATE perfiles SET version = 0", [])?; // viola version_check
            Ok(())
        });
        assert!(r.is_err());
        let nombre: String = bd
            .leer::<_, rusqlite::Error>(|tx| {
                tx.query_row("SELECT nombre FROM perfiles", [], |f| f.get(0))
            })
            .unwrap();
        assert_eq!(nombre, "Usuario");
    }

    #[test]
    fn el_cerrojo_exclusivo_espera_a_las_lecturas() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let tmp = tempfile::tempdir().unwrap();
        let bd = Arc::new(base_de_prueba(tmp.path()));
        let dentro = Arc::new(AtomicBool::new(false));
        let (b2, d2) = (bd.clone(), dentro.clone());
        let hilo = std::thread::spawn(move || {
            b2.leer::<_, rusqlite::Error>(|_| {
                d2.store(true, Ordering::SeqCst);
                std::thread::sleep(Duration::from_millis(300));
                Ok(())
            })
            .unwrap();
        });
        while !dentro.load(Ordering::SeqCst) {
            std::thread::yield_now();
        }
        let inicio = std::time::Instant::now();
        bd.escribir_exclusivo::<_, rusqlite::Error>(|_| Ok(()))
            .unwrap();
        assert!(inicio.elapsed() >= Duration::from_millis(150));
        hilo.join().unwrap();
    }
}
