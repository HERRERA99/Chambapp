//! Diálogos nativos (mensajes y preguntas) esperables desde código asíncrono.

use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tokio::sync::oneshot;

/// Muestra un mensaje y espera a que se cierre.
pub async fn mensaje(app: &AppHandle, titulo: &str, texto: &str, tipo: MessageDialogKind) {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .message(texto)
        .title(titulo)
        .kind(tipo)
        .show(move |_| {
            let _ = tx.send(());
        });
    let _ = rx.await;
}

/// Pregunta con dos botones; `true` si se elige el primero (`si`).
pub async fn preguntar(app: &AppHandle, titulo: &str, texto: &str, si: &str, no: &str) -> bool {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .message(texto)
        .title(titulo)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            si.to_owned(),
            no.to_owned(),
        ))
        .show(move |elegido| {
            let _ = tx.send(elegido);
        });
    rx.await.unwrap_or(false)
}
