//! Ventana principal, cierre por plataforma y estado «ventana capaz de notificar» (D9).
//!
//! La ventana carga la URL externa `http://127.0.0.1:<puerto>/`. **No** tiene capability
//! estática: solo se le añade, en tiempo de ejecución y limitada a ese origen, el permiso de
//! las tres órdenes del polyfill de `tauri-plugin-notification` (S2/D9). Así todas las
//! notificaciones de la webview pasan por el lado nativo y este sabe si la ventana puede
//! notificar.

use std::sync::atomic::Ordering;

use tauri::{
    AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent,
};
use tauri_plugin_notification::{NotificationExt, PermissionState};

use crate::estado::Estado;
use crate::{menus, puerto};

/// Etiqueta de la ventana principal.
pub const ETIQUETA: &str = "main";
/// Argumento con el que el autoarranque abre la app sin mostrar la ventana.
pub const ARG_EN_BANDEJA: &str = "--en-bandeja";

/// Capability de la ventana principal: solo notificaciones, solo ese origen.
fn capability_notificaciones(puerto: u16) -> String {
    serde_json::json!({
        "identifier": "ventana-principal-notificaciones",
        "description": "Polyfill de Notification (S2/D9): la ventana externa solo puede notificar.",
        "windows": [ETIQUETA],
        "remote": { "urls": [format!("http://127.0.0.1:{puerto}/*")] },
        "permissions": [
            "notification:allow-is-permission-granted",
            "notification:allow-request-permission",
            "notification:allow-notify"
        ]
    })
    .to_string()
}

/// Una ventana puede notificar si su webview está viva y el permiso está concedido.
#[must_use]
pub fn ventana_capaz(webview_viva: bool, permiso_concedido: bool) -> bool {
    webview_viva && permiso_concedido
}

/// Recalcula el estado que el servidor anuncia a la extensión.
pub fn actualizar_emisor(app: &AppHandle) {
    let estado = app.state::<Estado>();
    let viva =
        estado.pagina_cargada.load(Ordering::SeqCst) && app.get_webview_window(ETIQUETA).is_some();
    let permiso = app
        .notification()
        .permission_state()
        .is_ok_and(|p| p == PermissionState::Granted);
    let capaz = ventana_capaz(viva, permiso);
    if estado.emisor.activo() != capaz {
        tracing::info!("ventana capaz de notificar: {capaz}");
    }
    estado.emisor.establecer(capaz);
}

/// Crea la ventana principal. `oculta`: arranque desde el autoarranque, solo en la bandeja.
pub fn crear_principal(app: &AppHandle, puerto: u16, oculta: bool) -> tauri::Result<()> {
    app.add_capability(capability_notificaciones(puerto))?;
    let url: Url = format!("http://127.0.0.1:{puerto}/")
        .parse()
        .map_err(|e| tauri::Error::Anyhow(anyhow::anyhow!("URL local no válida: {e}")))?;
    WebviewWindowBuilder::new(app, ETIQUETA, WebviewUrl::External(url))
        .title("Chambapp")
        .inner_size(1280.0, 820.0)
        .min_inner_size(900.0, 600.0)
        .visible(!oculta)
        .menu(menus::menu_app(app)?)
        .on_page_load(|webview, carga| {
            if carga.event() == tauri::webview::PageLoadEvent::Finished {
                let app = webview.app_handle();
                app.state::<Estado>()
                    .pagina_cargada
                    .store(true, Ordering::SeqCst);
                tracing::info!("página cargada: {}", carga.url());
                actualizar_emisor(app);
            }
        })
        .build()?;
    Ok(())
}

/// Muestra y enfoca la ventana principal (o la de elección de puerto durante el arranque).
pub fn traer_al_frente(app: &AppHandle) {
    for etiqueta in [ETIQUETA, puerto::ETIQUETA] {
        if let Some(ventana) = app.get_webview_window(etiqueta) {
            let _ = ventana.unminimize();
            let _ = ventana.show();
            let _ = ventana.set_focus();
            return;
        }
    }
}

/// Eventos de ventana: cerrar = ocultar a la bandeja si existe; si no, salir.
pub fn al_evento(ventana: &Window, evento: &WindowEvent) {
    let app = ventana.app_handle();
    match (ventana.label(), evento) {
        (ETIQUETA, WindowEvent::CloseRequested { api, .. }) => {
            if app.state::<Estado>().bandeja.load(Ordering::SeqCst) {
                api.prevent_close();
                let _ = ventana.hide();
            } else {
                // Linux sin bandeja (p. ej. WSLg): cerrar = salir.
                app.exit(0);
            }
        }
        (ETIQUETA, WindowEvent::Destroyed) => {
            app.state::<Estado>()
                .pagina_cargada
                .store(false, Ordering::SeqCst);
            actualizar_emisor(app);
        }
        (puerto::ETIQUETA, WindowEvent::CloseRequested { .. }) => {
            puerto::cancelar(&app.state::<Estado>());
        }
        _ => {}
    }
}

/// Eventos del bucle principal: no salir cuando se cierra la última ventana (la app vive en la
/// bandeja y durante el arranque puede no haber ventanas); las salidas son siempre explícitas.
pub fn al_evento_app(app: &AppHandle, evento: RunEvent) {
    match evento {
        RunEvent::ExitRequested { code, api, .. } if code.is_none() => api.prevent_exit(),
        RunEvent::Exit => {
            let estado = app.state::<Estado>();
            estado.emisor.establecer(false);
            if let Some(tx) = crate::estado::bloquear(&estado.apagado).take() {
                let _ = tx.send(());
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capaz_solo_con_webview_y_permiso() {
        assert!(ventana_capaz(true, true));
        assert!(!ventana_capaz(true, false));
        assert!(!ventana_capaz(false, true));
        assert!(!ventana_capaz(false, false));
    }

    #[test]
    fn la_capability_limita_ventana_origen_y_permisos() {
        let v: serde_json::Value = serde_json::from_str(&capability_notificaciones(47811)).unwrap();
        assert_eq!(v["windows"], serde_json::json!(["main"]));
        assert_eq!(
            v["remote"]["urls"],
            serde_json::json!(["http://127.0.0.1:47811/*"])
        );
        let permisos: Vec<&str> = v["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p.as_str().unwrap())
            .collect();
        assert_eq!(permisos.len(), 3);
        assert!(
            permisos
                .iter()
                .all(|p| p.starts_with("notification:allow-"))
        );
    }
}
