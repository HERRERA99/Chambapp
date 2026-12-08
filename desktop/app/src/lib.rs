//! Chambapp escritorio: la app Tauri 2.
//!
//! Un único proceso que:
//!
//! 1. toma el directorio de datos (cerrojo exclusivo) y abre el núcleo SQLite;
//! 2. arranca en proceso el servidor de `chambapp-server` (con el `dist/` incrustado) en
//!    `127.0.0.1:<puerto>`;
//! 3. abre una ventana que carga esa URL **sin IPC de Tauri expuesto a la página** (solo el
//!    permiso de notificación del polyfill, limitado a ese origen);
//! 4. vive en la bandeja del sistema (D4: solo muestra) y en una sola instancia.
//!
//! La documentación completa está en `docs/escritorio/README.md`.

// Firmas impuestas por Tauri (comandos con `State` por valor, closures de arranque largos).
#![allow(clippy::needless_pass_by_value, clippy::too_many_lines)]

mod arranque;
mod dialogos;
mod estado;
mod menus;
mod puerto;
mod registros;
mod sonda;
mod tarea;
mod ventana;
mod version;

use tauri::Manager;
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_window_state::StateFlags;

use crate::estado::{Estado, bloquear};

/// Arranca la app. No vuelve hasta que se cierra.
///
/// # Panics
///
/// Si Tauri no puede construir la aplicación (configuración o sistema gráfico rotos).
pub fn run() {
    let builder = tauri::Builder::default()
        .manage(Estado::default())
        // Debe ser el primer plugin: una segunda ejecución enfoca la primera y termina.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tracing::info!("segunda ejecución: se enfoca la ventana existente");
            ventana::traer_al_frente(app);
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&[puerto::ETIQUETA])
                // La visibilidad la decide el arranque (autoarranque → solo bandeja).
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![ventana::ARG_EN_BANDEJA]),
        ))
        .invoke_handler(tauri::generate_handler![
            puerto::datos_puerto,
            puerto::elegir_puerto,
            puerto::cancelar_puerto
        ])
        .on_menu_event(menus::al_elegir)
        .on_window_event(ventana::al_evento)
        .setup(|app| {
            let handle = app.handle().clone();
            let dir_registros = handle.path().app_log_dir()?;
            *bloquear(&handle.state::<Estado>().registros) = registros::iniciar(&dir_registros);
            tracing::info!("Chambapp escritorio {} arranca", env!("CARGO_PKG_VERSION"));
            tauri::async_runtime::spawn(arranque::arrancar(handle, dir_registros));
            Ok(())
        });
    // Windows: el actualizador propio (también en la Store). La clave pública y el flujo de
    // actualización llegan en el hito 9; ver docs/escritorio/README.md.
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .build(tauri::generate_context!())
        .expect("no se puede construir la aplicación Tauri")
        .run(ventana::al_evento_app);
}
