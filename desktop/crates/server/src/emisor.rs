//! Estado «hay una ventana de escritorio capaz de notificar» (D9 de PLAN-16).
//!
//! Mientras una ventana de la app pueda mostrar notificaciones (webview viva, también
//! minimizada en la bandeja, y permiso de notificaciones concedido en el lado nativo), la
//! **ventana es la emisora de recordatorios**. El servidor lo anuncia a la extensión del
//! navegador con la cabecera `X-Chambapp-Emisor-Recordatorios: escritorio` en **todas** las
//! respuestas a peticiones cuyo `Origin` sea de una extensión (`chrome-extension://…` o
//! `moz-extension://…`); la extensión la guarda con caducidad y deja de emitir ella. Sin
//! ventana capaz (app cerrada a la bandeja sin webview, o `chambapp-servidor`), la cabecera
//! no se envía y emite la extensión.
//!
//! El estado es compartido y se inyecta: la app nativa lo actualiza, el servidor lo lee.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

/// Nombre de la cabecera de respuesta.
pub const CABECERA_EMISOR: &str = "x-chambapp-emisor-recordatorios";
/// Valor cuando emite la ventana de escritorio.
pub const VALOR_EMISOR_ESCRITORIO: &str = "escritorio";

/// Indicador compartido «ventana capaz de notificar». Clonar comparte el estado.
#[derive(Debug, Clone, Default)]
pub struct EmisorRecordatorios(Arc<AtomicBool>);

impl EmisorRecordatorios {
    /// Estado inicial: sin ventana capaz.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Fija si hay una ventana capaz de notificar.
    pub fn establecer(&self, capaz: bool) {
        self.0.store(capaz, Ordering::SeqCst);
    }

    /// `true` si la ventana de escritorio es la emisora de recordatorios.
    #[must_use]
    pub fn activo(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

/// `true` si el `Origin` es el de una extensión de navegador.
#[must_use]
pub fn origen_de_extension(origin: Option<&str>) -> bool {
    origin
        .is_some_and(|o| o.starts_with("chrome-extension://") || o.starts_with("moz-extension://"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clonar_comparte_el_estado() {
        let a = EmisorRecordatorios::new();
        let b = a.clone();
        assert!(!a.activo());
        b.establecer(true);
        assert!(a.activo());
        a.establecer(false);
        assert!(!b.activo());
    }

    #[test]
    fn solo_los_origenes_de_extension_cuentan() {
        assert!(origen_de_extension(Some("chrome-extension://abc")));
        assert!(origen_de_extension(Some("moz-extension://uuid")));
        assert!(!origen_de_extension(Some("http://127.0.0.1:47800")));
        assert!(!origen_de_extension(Some("null")));
        assert!(!origen_de_extension(None));
    }
}
