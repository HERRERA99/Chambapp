//! Elección de otro puerto cuando el configurado está ocupado.
//!
//! La ventana (`ui/puerto.html`, local, con su propia capability) habla con tres comandos de la
//! app. La ventana principal, que carga la URL externa, **no** tiene acceso a ellos.

use std::net::{Ipv4Addr, TcpListener};

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::oneshot;

use crate::estado::{Estado, PeticionPuerto, bloquear};

/// Etiqueta de la ventana de elección de puerto.
pub const ETIQUETA: &str = "puerto";
/// Puerto más bajo que se admite (los inferiores requieren privilegios en Unix).
const PUERTO_MINIMO: u16 = 1024;

/// Datos que muestra la ventana.
#[derive(Serialize)]
pub struct DatosPuerto {
    actual: u16,
    motivo: String,
    sugerido: u16,
}

/// `true` si se puede abrir `127.0.0.1:<puerto>`.
fn esta_libre(puerto: u16) -> bool {
    TcpListener::bind((Ipv4Addr::LOCALHOST, puerto)).is_ok()
}

/// Primer puerto libre por encima de `actual` (o 48800 si no hay ninguno cerca).
pub fn sugerir(actual: u16) -> u16 {
    (1..=100u16)
        .filter_map(|d| actual.checked_add(d))
        .find(|p| esta_libre(*p))
        .unwrap_or(48800)
}

/// Comprobación del puerto elegido; el error se muestra tal cual en la ventana.
fn validar(puerto: u16) -> Result<(), String> {
    if puerto < PUERTO_MINIMO {
        return Err(format!("Elige un puerto entre {PUERTO_MINIMO} y 65535."));
    }
    if !esta_libre(puerto) {
        return Err(format!("El puerto {puerto} tampoco está disponible."));
    }
    Ok(())
}

/// Abre la ventana y espera la respuesta. `None` si se cancela o se cierra la ventana.
pub async fn pedir(app: &AppHandle, actual: u16, motivo: &str) -> Option<u16> {
    let (tx, rx) = oneshot::channel();
    *bloquear(&app.state::<Estado>().peticion_puerto) = Some(PeticionPuerto {
        actual,
        motivo: motivo.to_owned(),
        sugerido: sugerir(actual),
        respuesta: tx,
    });
    let ventana = WebviewWindowBuilder::new(app, ETIQUETA, WebviewUrl::App("puerto.html".into()))
        .title("Chambapp: elegir puerto")
        .inner_size(520.0, 440.0)
        .resizable(false)
        .center()
        .build();
    if let Err(e) = ventana {
        tracing::error!("no se puede abrir la ventana de puerto: {e}");
        return None;
    }
    let elegido = rx.await.ok().flatten();
    if let Some(v) = app.get_webview_window(ETIQUETA) {
        let _ = v.destroy();
    }
    elegido
}

/// Cancela la petición pendiente (botón «Salir» o cierre de la ventana).
pub fn cancelar(estado: &Estado) {
    if let Some(p) = bloquear(&estado.peticion_puerto).take() {
        let _ = p.respuesta.send(None);
    }
}

#[tauri::command]
pub fn datos_puerto(estado: State<'_, Estado>) -> Option<DatosPuerto> {
    bloquear(&estado.peticion_puerto)
        .as_ref()
        .map(|p| DatosPuerto {
            actual: p.actual,
            motivo: p.motivo.clone(),
            sugerido: p.sugerido,
        })
}

#[tauri::command]
pub fn elegir_puerto(estado: State<'_, Estado>, puerto: u16) -> Result<(), String> {
    validar(puerto)?;
    match bloquear(&estado.peticion_puerto).take() {
        Some(p) => {
            let _ = p.respuesta.send(Some(puerto));
            Ok(())
        }
        None => Err("No hay ninguna petición pendiente.".to_owned()),
    }
}

#[tauri::command]
pub fn cancelar_puerto(estado: State<'_, Estado>) {
    cancelar(&estado);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validar_rechaza_reservados_y_ocupados() {
        assert!(validar(80).is_err());
        let ocupado = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let p = ocupado.local_addr().unwrap().port();
        assert!(validar(p).is_err());
        // No se comprueba que el puerto vuelva a estar libre tras soltarlo: otro test en
        // paralelo puede tomar ese puerto efímero y la prueba fallaría de forma intermitente.
        drop(ocupado);
    }

    #[test]
    fn sugerir_salta_los_ocupados() {
        let a = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let p = a.local_addr().unwrap().port();
        if p < 65000 {
            let s = sugerir(p);
            assert!(s > p && esta_libre(s));
        }
    }
}
