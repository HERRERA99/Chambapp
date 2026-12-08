//! Registros (`tracing`) con rotación diaria en el directorio de logs de la app.

use std::path::Path;

use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling::{RollingFileAppender, Rotation};
use tracing_subscriber::EnvFilter;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;

/// Ficheros de registro que se conservan (uno por día).
const DIAS_CONSERVADOS: usize = 14;

/// Activa el registro en `<dir>/chambapp.AAAA-MM-DD.log` (y en stderr). Devuelve el guardián
/// que hay que mantener vivo hasta salir; `None` si no se pudo abrir el fichero (se registra
/// solo por stderr).
pub fn iniciar(dir: &Path) -> Option<WorkerGuard> {
    let filtro = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let stderr = tracing_subscriber::fmt::layer().with_writer(std::io::stderr);
    let fichero = RollingFileAppender::builder()
        .rotation(Rotation::DAILY)
        .filename_prefix("chambapp")
        .filename_suffix("log")
        .max_log_files(DIAS_CONSERVADOS)
        .build(dir);
    match fichero {
        Ok(appender) => {
            let (escritor, guardian) = tracing_appender::non_blocking(appender);
            let capa = tracing_subscriber::fmt::layer()
                .with_ansi(false)
                .with_writer(escritor);
            let _ = tracing_subscriber::registry()
                .with(filtro)
                .with(stderr)
                .with(capa)
                .try_init();
            Some(guardian)
        }
        Err(e) => {
            let _ = tracing_subscriber::registry()
                .with(filtro)
                .with(stderr)
                .try_init();
            tracing::warn!("no se pueden abrir los registros en {}: {e}", dir.display());
            None
        }
    }
}
