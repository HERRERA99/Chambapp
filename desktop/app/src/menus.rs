//! Menú de la ventana, bandeja y acciones comunes.
//!
//! La bandeja (D4) **solo muestra**: abrir, tarea en curso con su tiempo, abrir en el
//! navegador, iniciar con el sistema (D5) y salir. No inicia ni para el cronómetro.

use std::sync::atomic::Ordering;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_dialog::MessageDialogKind;
use tauri_plugin_opener::OpenerExt as _;

use crate::estado::{Estado, bloquear};
use crate::{dialogos, tarea, ventana, version};

const ID_ABRIR: &str = "abrir";
const ID_NAVEGADOR: &str = "navegador";
const ID_DATOS: &str = "carpeta-datos";
const ID_REGISTROS: &str = "carpeta-registros";
const ID_VERSION: &str = "version";
const ID_AUTOARRANQUE: &str = "autoarranque";
const ID_TAREA: &str = "tarea";
const ID_SALIR: &str = "salir";

/// Menú de la ventana: «Chambapp» y «Ayuda».
pub fn menu_app(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let chambapp = Submenu::with_items(
        app,
        "Chambapp",
        true,
        &[
            &MenuItem::with_id(
                app,
                ID_NAVEGADOR,
                "Abrir en el navegador",
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, ID_SALIR, "Salir", true, None::<&str>)?,
        ],
    )?;
    let ayuda = Submenu::with_items(
        app,
        "Ayuda",
        true,
        &[
            &MenuItem::with_id(app, ID_DATOS, "Abrir carpeta de datos", true, None::<&str>)?,
            &MenuItem::with_id(
                app,
                ID_REGISTROS,
                "Abrir carpeta de registros",
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, ID_VERSION, "Versión…", true, None::<&str>)?,
        ],
    )?;
    Menu::with_items(app, &[&chambapp, &ayuda])
}

/// Crea la bandeja. Devuelve `false` si el sistema no la ofrece (entonces cerrar = salir).
pub fn crear_bandeja(app: &AppHandle) -> bool {
    match construir_bandeja(app) {
        Ok(()) => {
            app.state::<Estado>().bandeja.store(true, Ordering::SeqCst);
            true
        }
        Err(e) => {
            tracing::warn!("sin bandeja del sistema: {e}");
            false
        }
    }
}

fn construir_bandeja(app: &AppHandle) -> tauri::Result<()> {
    let estado = app.state::<Estado>();
    let tarea = MenuItem::with_id(app, ID_TAREA, tarea::etiqueta(None, 0), false, None::<&str>)?;
    let activado = app.autolaunch().is_enabled().unwrap_or(false);
    let autoarranque = CheckMenuItem::with_id(
        app,
        ID_AUTOARRANQUE,
        "Iniciar con el sistema",
        true,
        activado,
        None::<&str>,
    )?;
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, ID_ABRIR, "Abrir Chambapp", true, None::<&str>)?,
            &tarea,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                ID_NAVEGADOR,
                "Abrir en el navegador",
                true,
                None::<&str>,
            )?,
            &autoarranque,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, ID_SALIR, "Salir", true, None::<&str>)?,
        ],
    )?;
    let mut bandeja = TrayIconBuilder::with_id("chambapp")
        .tooltip("Chambapp")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|bandeja, evento| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = evento
            {
                ventana::traer_al_frente(bandeja.app_handle());
            }
        });
    if let Some(icono) = app.default_window_icon() {
        bandeja = bandeja.icon(icono.clone());
    }
    bandeja.build(app)?;
    *bloquear(&estado.tarea) = Some(tarea);
    *bloquear(&estado.autoarranque) = Some(autoarranque);
    Ok(())
}

/// Instante actual en microsegundos UTC.
fn ahora_micros() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_micros()).ok())
        .unwrap_or(0)
}

/// Relee la tarea en curso del núcleo y actualiza la entrada de la bandeja.
pub async fn actualizar_tarea(app: &AppHandle) {
    let estado = app.state::<Estado>();
    let Some(nucleo) = bloquear(&estado.nucleo).clone() else {
        return;
    };
    let etiqueta =
        tauri::async_runtime::spawn_blocking(move || match tarea::tarea_en_curso(&nucleo) {
            Ok(t) => tarea::etiqueta(t.as_ref(), ahora_micros()),
            Err(e) => {
                tracing::warn!("no se puede leer la tarea en curso: {e}");
                "Tarea en curso no disponible".to_owned()
            }
        })
        .await;
    if let (Ok(texto), Some(item)) = (etiqueta, bloquear(&estado.tarea).as_ref()) {
        let _ = item.set_text(texto);
    }
}

/// Acciones de menú (de la ventana y de la bandeja).
pub fn al_elegir(app: &AppHandle, evento: MenuEvent) {
    match evento.id().as_ref() {
        ID_ABRIR => ventana::traer_al_frente(app),
        ID_NAVEGADOR => abrir_en_navegador(app),
        ID_DATOS => abrir_carpeta(app, true),
        ID_REGISTROS => abrir_carpeta(app, false),
        ID_VERSION => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { mostrar_version(&app).await });
        }
        ID_AUTOARRANQUE => alternar_autoarranque(app),
        ID_SALIR => app.exit(0),
        _ => {}
    }
}

/// «Abrir en el navegador»: la vía para las funciones de la extensión (D9).
fn abrir_en_navegador(app: &AppHandle) {
    let puerto = app.state::<Estado>().puerto.load(Ordering::SeqCst);
    let url = format!("http://127.0.0.1:{puerto}/");
    if let Err(e) = app.opener().open_url(&url, None::<&str>) {
        tracing::error!("no se puede abrir el navegador: {e}");
    }
}

fn abrir_carpeta(app: &AppHandle, datos: bool) {
    let ruta = bloquear(&app.state::<Estado>().rutas).as_ref().map(|r| {
        if datos {
            r.datos.clone()
        } else {
            r.registros.clone()
        }
    });
    if let Some(ruta) = ruta
        && let Err(e) = app.opener().open_path(ruta.to_string_lossy(), None::<&str>)
    {
        tracing::error!("no se puede abrir {}: {e}", ruta.display());
    }
}

async fn mostrar_version(app: &AppHandle) {
    let estado = app.state::<Estado>();
    let web = bloquear(&estado.estaticos).as_deref().map_or(
        version::InfoWeb {
            digest: None,
            firmado: None,
        },
        version::leer_info_web,
    );
    let (datos, registros) = bloquear(&estado.rutas)
        .as_ref()
        .map(|r| {
            (
                r.datos.display().to_string(),
                r.registros.display().to_string(),
            )
        })
        .unwrap_or_default();
    let texto = version::texto_version(
        &app.package_info().version.to_string(),
        &web,
        estado.puerto.load(Ordering::SeqCst),
        &datos,
        &registros,
    );
    dialogos::mensaje(app, "Chambapp: versión", &texto, MessageDialogKind::Info).await;
}

fn alternar_autoarranque(app: &AppHandle) {
    let Some(item) = bloquear(&app.state::<Estado>().autoarranque).clone() else {
        return;
    };
    // El elemento ya cambió su marca al hacer clic: esa es la que se pide.
    let quiere = item.is_checked().unwrap_or(false);
    let gestor = app.autolaunch();
    let resultado = if quiere {
        gestor.enable()
    } else {
        gestor.disable()
    };
    if let Err(e) = resultado {
        tracing::error!("no se puede cambiar «Iniciar con el sistema»: {e}");
        let _ = item.set_checked(!quiere);
    } else {
        tracing::info!("iniciar con el sistema: {quiere}");
    }
}
