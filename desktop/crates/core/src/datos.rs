//! Directorio de datos de la instalación y su cerrojo de propietario único.
//!
//! Un solo proceso (la app o `chambapp-servidor`) puede tener abierto un
//! directorio de datos a la vez. Se garantiza con un cerrojo exclusivo de fichero
//! (`chambapp.lock`) que el sistema operativo libera solo si el proceso muere.
//!
//! # Permisos: solo del propietario
//!
//! - **Unix**: el directorio se crea con modo `0700` y, si ya existía, se corrige a
//!   `0700`; los ficheros que se creen aquí (`chambapp.lock`) llevan `0600`. Si el
//!   directorio pertenece a otro usuario se rechaza ([`ErrorDatos::NoEsDelUsuario`]).
//! - **Windows**: antes de crear el cerrojo, abrir SQLite o hacer instantáneas se comprueba la
//!   DACL **efectiva** del directorio (exista ya o no) con `chambapp-permisos`: solo pueden
//!   acceder el usuario actual y, si vienen heredados, `SYSTEM` y los administradores. Si hay
//!   acceso de más se repara (DACL protegida: usuario actual + `SYSTEM`); si no se puede, la
//!   apertura falla con [`ErrorDatos::Permisos`]. La base, su `-wal`/`-shm` y las
//!   instantáneas heredan esa DACL. (El `unsafe` de Win32 vive solo en `chambapp-permisos`.)
//!   [`DirectorioDatos::bajo_perfil_usuario`] sigue informando de si la ruta cuelga del perfil.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

use fs4::{FileExt, TryLockError};

/// Nombre del fichero de cerrojo dentro del directorio de datos.
pub const NOMBRE_CERROJO: &str = "chambapp.lock";
/// Nombre de la base de datos SQLite dentro del directorio de datos.
pub const NOMBRE_BASE_DATOS: &str = "chambapp.db";

/// Errores al abrir un directorio de datos.
#[derive(Debug, thiserror::Error)]
pub enum ErrorDatos {
    /// Otro proceso (o esta misma instancia) ya tiene tomado el cerrojo.
    #[error("Chambapp ya está abierto con estos datos ({})", .ruta.display())]
    YaAbierto {
        /// Directorio de datos en disputa.
        ruta: PathBuf,
    },
    /// El directorio existe pero pertenece a otro usuario (solo Unix).
    #[error("el directorio de datos {} no pertenece al usuario actual", .ruta.display())]
    NoEsDelUsuario {
        /// Directorio rechazado.
        ruta: PathBuf,
    },
    /// La DACL del directorio (Windows) da acceso a otros y no se pudo corregir.
    #[error(transparent)]
    Permisos(#[from] chambapp_permisos::ErrorPermisos),
    /// Fallo de entrada/salida al preparar el directorio o el cerrojo.
    #[error("no se puede preparar el directorio de datos {}: {fuente}", .ruta.display())]
    Io {
        /// Directorio de datos afectado.
        ruta: PathBuf,
        /// Error original.
        #[source]
        fuente: io::Error,
    },
}

/// Directorio de datos con su cerrojo exclusivo tomado.
///
/// El cerrojo se libera al soltar el valor (o al terminar el proceso).
#[derive(Debug)]
pub struct DirectorioDatos {
    ruta: PathBuf,
    // Mantiene el descriptor abierto: al cerrarlo se libera el cerrojo.
    _cerrojo: File,
}

impl DirectorioDatos {
    /// Crea el directorio si hace falta y toma el cerrojo exclusivo.
    ///
    /// Devuelve [`ErrorDatos::YaAbierto`] si ya está tomado.
    pub fn abrir(ruta: impl AsRef<Path>) -> Result<Self, ErrorDatos> {
        let ruta = ruta.as_ref().to_path_buf();
        let io_err = |fuente| ErrorDatos::Io {
            ruta: ruta.clone(),
            fuente,
        };
        crear_directorio_privado(&ruta).map_err(io_err)?;
        // Windows: DACL efectiva solo del usuario (no hace nada en Unix, donde ya es 0700).
        chambapp_permisos::asegurar_directorio(&ruta)?;
        let mut opciones = OpenOptions::new();
        opciones.read(true).write(true).create(true).truncate(false);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut opciones, 0o600);
        let cerrojo = opciones.open(ruta.join(NOMBRE_CERROJO)).map_err(io_err)?;
        #[cfg(unix)]
        verificar_propietario(&ruta, &cerrojo)?;
        // Llamada cualificada: `File::try_lock` de std (1.89+) taparía el método de fs4.
        match FileExt::try_lock(&cerrojo) {
            Ok(()) => Ok(Self {
                ruta,
                _cerrojo: cerrojo,
            }),
            Err(TryLockError::WouldBlock) => Err(ErrorDatos::YaAbierto { ruta }),
            Err(TryLockError::Error(fuente)) => Err(io_err(fuente)),
        }
    }

    /// `true` si la ruta cuelga del perfil del usuario (`USERPROFILE` en Windows,
    /// `HOME` en el resto), donde los permisos heredados son privados.
    #[must_use]
    pub fn bajo_perfil_usuario(&self) -> bool {
        ruta_bajo_perfil(&self.ruta)
    }

    /// Ruta del directorio de datos.
    #[must_use]
    pub fn ruta(&self) -> &Path {
        &self.ruta
    }

    /// Ruta prevista de la base de datos SQLite (`chambapp.db`).
    #[must_use]
    pub fn ruta_base_datos(&self) -> PathBuf {
        self.ruta.join(NOMBRE_BASE_DATOS)
    }
}

/// Crea el directorio (y padres) y deja el final accesible solo al propietario.
fn crear_directorio_privado(ruta: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(ruta)?;
        if fs::metadata(ruta)?.permissions().mode() & 0o777 != 0o700 {
            fs::set_permissions(ruta, fs::Permissions::from_mode(0o700))?;
        }
        Ok(())
    }
    #[cfg(not(unix))]
    {
        fs::create_dir_all(ruta)
    }
}

/// El directorio debe tener el mismo propietario que un fichero recién creado por
/// este proceso (así se evita pedir el uid actual, que exigiría `unsafe`).
#[cfg(unix)]
fn verificar_propietario(ruta: &Path, propio: &File) -> Result<(), ErrorDatos> {
    use std::os::unix::fs::MetadataExt;
    let io_err = |fuente| ErrorDatos::Io {
        ruta: ruta.to_path_buf(),
        fuente,
    };
    let dir = fs::metadata(ruta).map_err(io_err)?;
    let fichero = propio.metadata().map_err(io_err)?;
    if dir.uid() == fichero.uid() {
        Ok(())
    } else {
        Err(ErrorDatos::NoEsDelUsuario {
            ruta: ruta.to_path_buf(),
        })
    }
}

fn ruta_bajo_perfil(ruta: &Path) -> bool {
    let variable = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    let Some(perfil) = std::env::var_os(variable) else {
        return false;
    };
    let (Ok(perfil), Ok(ruta)) = (fs::canonicalize(perfil), fs::canonicalize(ruta)) else {
        return false;
    };
    ruta.starts_with(perfil)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crea_el_directorio_y_el_cerrojo() {
        let tmp = tempfile::tempdir().unwrap();
        let ruta = tmp.path().join("a").join("b");
        let datos = DirectorioDatos::abrir(&ruta).unwrap();
        assert!(ruta.join(NOMBRE_CERROJO).is_file());
        assert_eq!(datos.ruta(), ruta);
        assert_eq!(datos.ruta_base_datos(), ruta.join("chambapp.db"));
    }

    #[test]
    fn segunda_apertura_falla_con_mensaje_claro() {
        let tmp = tempfile::tempdir().unwrap();
        let _primera = DirectorioDatos::abrir(tmp.path()).unwrap();
        let error = DirectorioDatos::abrir(tmp.path()).unwrap_err();
        assert!(matches!(error, ErrorDatos::YaAbierto { .. }));
        assert!(
            error
                .to_string()
                .starts_with("Chambapp ya está abierto con estos datos")
        );
    }

    #[test]
    fn el_cerrojo_se_libera_al_soltar() {
        let tmp = tempfile::tempdir().unwrap();
        drop(DirectorioDatos::abrir(tmp.path()).unwrap());
        DirectorioDatos::abrir(tmp.path()).unwrap();
    }

    #[test]
    fn directorios_distintos_son_independientes() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let _a = DirectorioDatos::abrir(a.path()).unwrap();
        let _b = DirectorioDatos::abrir(b.path()).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn modos_privados_en_unix() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let ruta = tmp.path().join("nuevo");
        drop(DirectorioDatos::abrir(&ruta).unwrap());
        let modo = |p: &Path| fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(modo(&ruta), 0o700);
        assert_eq!(modo(&ruta.join(NOMBRE_CERROJO)), 0o600);
        // Un directorio existente y demasiado abierto se corrige.
        fs::set_permissions(&ruta, fs::Permissions::from_mode(0o755)).unwrap();
        let _d = DirectorioDatos::abrir(&ruta).unwrap();
        assert_eq!(modo(&ruta), 0o700);
    }

    #[cfg(windows)]
    #[test]
    fn en_windows_el_directorio_temporal_esta_bajo_el_perfil() {
        let tmp = tempfile::tempdir().unwrap();
        let datos = DirectorioDatos::abrir(tmp.path()).unwrap();
        assert!(datos.bajo_perfil_usuario());
    }

    /// Windows: una DACL abierta (Todos/Users) se repara al abrir, **antes** de que exista
    /// ningún fichero de la base, y la base, su `-wal` y las instantáneas nacen privadas.
    #[cfg(windows)]
    #[test]
    fn dacl_abierta_se_repara_y_los_ficheros_de_la_base_la_heredan() {
        use chambapp_permisos::{
            analisis::analizar, fijar_sddl_para_pruebas, leer_sddl, sid_usuario_actual,
        };
        use std::sync::Arc;
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("datos");
        fs::create_dir(&dir).unwrap();
        let sid = sid_usuario_actual().unwrap();
        fijar_sddl_para_pruebas(
            &dir,
            &format!("D:PAI(A;OICI;FA;;;WD)(A;OICI;FA;;;BU)(A;OICI;FA;;;{sid})"),
            true,
        )
        .unwrap();
        assert!(!analizar(&leer_sddl(&dir).unwrap(), &sid).es_privada());
        let datos = DirectorioDatos::abrir(&dir).unwrap();
        assert!(analizar(&leer_sddl(&dir).unwrap(), &sid).es_privada());
        let bd = crate::BaseDatos::abrir(
            &datos,
            Arc::new(crate::reloj::RelojSistema),
            Arc::new(crate::reloj::GeneradorAleatorio),
        )
        .unwrap();
        bd.escribir::<_, rusqlite::Error>(|tx| tx.execute("UPDATE perfiles SET nombre = 'x'", []))
            .unwrap();
        for f in fs::read_dir(&dir).unwrap() {
            let ruta = f.unwrap().path();
            let informe = analizar(&leer_sddl(&ruta).unwrap(), &sid);
            assert!(informe.es_privada(), "{}: {informe:?}", ruta.display());
        }
        assert!(dir.join("chambapp.db-wal").exists());
    }

    #[test]
    fn fuera_del_perfil_se_detecta() {
        assert!(!ruta_bajo_perfil(Path::new("/ruta/que/no/existe")));
    }
}
