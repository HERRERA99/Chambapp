//! Estado compartido de la app (gestionado por Tauri con `manage`).

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU16};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use chambapp_core::BaseDatos;
use chambapp_core::datos::DirectorioDatos;
use chambapp_server::EmisorRecordatorios;
use chambapp_server::estaticos::Estaticos;
use tauri::Wry;
use tauri::menu::{CheckMenuItem, MenuItem};
use tokio::sync::oneshot;
use tracing_appender::non_blocking::WorkerGuard;

/// Petición pendiente de la ventana «elegir puerto».
pub struct PeticionPuerto {
    /// Puerto que no se pudo abrir.
    pub actual: u16,
    /// Explicación para la persona.
    pub motivo: String,
    /// Puerto propuesto.
    pub sugerido: u16,
    /// Respuesta: `Some(puerto)` o `None` si cancela.
    pub respuesta: oneshot::Sender<Option<u16>>,
}

/// Estado de la app.
#[derive(Default)]
pub struct Estado {
    /// «Hay una ventana capaz de notificar» (D9); lo lee el servidor en proceso.
    pub emisor: EmisorRecordatorios,
    /// Puerto en el que escucha el servidor (0 hasta que arranca).
    pub puerto: AtomicU16,
    /// La bandeja se creó: cerrar la ventana la oculta en lugar de salir.
    pub bandeja: AtomicBool,
    /// La página de la ventana principal terminó de cargar (webview viva).
    pub pagina_cargada: AtomicBool,
    /// Carpeta de datos y de registros (para «Ayuda»).
    pub rutas: Mutex<Option<Rutas>>,
    /// Web que sirve el servidor (para «Ayuda → Versión»).
    pub estaticos: Mutex<Option<Arc<dyn Estaticos>>>,
    /// Núcleo de datos (la bandeja lee de él).
    pub nucleo: Mutex<Option<Arc<BaseDatos>>>,
    /// Cerrojo del directorio de datos: se mantiene hasta salir.
    pub cerrojo: Mutex<Option<DirectorioDatos>>,
    /// Señal de apagado del servidor.
    pub apagado: Mutex<Option<oneshot::Sender<()>>>,
    /// Ventana «elegir puerto» esperando respuesta.
    pub peticion_puerto: Mutex<Option<PeticionPuerto>>,
    /// Entrada «Iniciar con el sistema» de la bandeja.
    pub autoarranque: Mutex<Option<CheckMenuItem<Wry>>>,
    /// Entrada de la bandeja con la tarea en curso.
    pub tarea: Mutex<Option<MenuItem<Wry>>>,
    /// Mantiene vivo el escritor de registros.
    pub registros: Mutex<Option<WorkerGuard>>,
}

/// Carpetas que muestra el menú «Ayuda».
#[derive(Debug, Clone)]
pub struct Rutas {
    /// Directorio de datos.
    pub datos: PathBuf,
    /// Directorio de registros.
    pub registros: PathBuf,
}

/// Bloquea un `Mutex` ignorando el envenenamiento (el estado es solo informativo).
pub fn bloquear<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}
