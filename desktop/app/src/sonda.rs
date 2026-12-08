//! Sonda del puerto ocupado: ¿quien lo usa es otra instalación de Chambapp?
//!
//! Cuando `127.0.0.1:<puerto>` no se puede abrir, se prueba `POST
//! /rest/v1/rpc/chambapp_copia_estado` (la RPC que también usa la extensión). Si responde 200 con
//! `instalacion` y `generacion`, es otra edición de Chambapp (probablemente la de Docker) y el
//! diálogo lo explica; si no, es un programa cualquiera y se ofrece elegir otro puerto.
//!
//! Se habla HTTP/1.1 a mano por un socket: es una sola petición local y evita una dependencia.

use std::io;
use std::net::Ipv4Addr;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

/// Tiempo máximo de toda la sonda: un puerto ocupado por algo que no responde no bloquea el arranque.
const ESPERA: Duration = Duration::from_secs(2);
/// Tope de lectura de la respuesta.
const MAX_RESPUESTA: u64 = 64 * 1024;

/// `true` si en `127.0.0.1:<puerto>` responde otra instalación de Chambapp.
pub async fn es_otra_instalacion(puerto: u16) -> bool {
    matches!(
        tokio::time::timeout(ESPERA, sondear(puerto)).await,
        Ok(Ok(true))
    )
}

async fn sondear(puerto: u16) -> io::Result<bool> {
    let mut socket = TcpStream::connect((Ipv4Addr::LOCALHOST, puerto)).await?;
    let peticion = format!(
        "POST /rest/v1/rpc/chambapp_copia_estado HTTP/1.1\r\nHost: 127.0.0.1:{puerto}\r\n\
         Content-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{{}}"
    );
    socket.write_all(peticion.as_bytes()).await?;
    let mut crudo = Vec::new();
    socket.take(MAX_RESPUESTA).read_to_end(&mut crudo).await?;
    Ok(es_estado_de_chambapp(&crudo))
}

/// Respuesta HTTP completa → ¿es la de `chambapp_copia_estado`?
fn es_estado_de_chambapp(crudo: &[u8]) -> bool {
    let texto = String::from_utf8_lossy(crudo);
    let Some((cabecera, cuerpo)) = texto.split_once("\r\n\r\n") else {
        return false;
    };
    let primera = cabecera.lines().next().unwrap_or_default();
    if primera.split_whitespace().nth(1) != Some("200") {
        return false;
    }
    // Con `Transfer-Encoding: chunked` el cuerpo trae longitudes alrededor: se busca el objeto JSON.
    let (Some(ini), Some(fin)) = (cuerpo.find('{'), cuerpo.rfind('}')) else {
        return false;
    };
    serde_json::from_str::<serde_json::Value>(&cuerpo[ini..=fin]).is_ok_and(|v| {
        v.get("instalacion")
            .is_some_and(serde_json::Value::is_string)
            && v.get("generacion")
                .is_some_and(serde_json::Value::is_string)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    /// Servidor de una sola respuesta con el texto dado.
    async fn servidor_falso(respuesta: &'static str) -> u16 {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let puerto = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let (mut s, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 1024];
            let _ = s.read(&mut buf).await;
            s.write_all(respuesta.as_bytes()).await.unwrap();
        });
        puerto
    }

    #[tokio::test]
    async fn reconoce_la_respuesta_de_chambapp() {
        let cuerpo = r#"{"instalacion":"a","generacion":"b"}"#;
        let resp = Box::leak(
            format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{cuerpo}",
                cuerpo.len()
            )
            .into_boxed_str(),
        );
        let puerto = servidor_falso(resp).await;
        assert!(es_otra_instalacion(puerto).await);
    }

    #[tokio::test]
    async fn un_servidor_cualquiera_no_cuenta() {
        let puerto = servidor_falso("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n").await;
        assert!(!es_otra_instalacion(puerto).await);
        let puerto =
            servidor_falso("HTTP/1.1 200 OK\r\nContent-Length: 15\r\n\r\n{\"hola\":\"mundo\"}")
                .await;
        assert!(!es_otra_instalacion(puerto).await);
    }

    #[tokio::test]
    async fn sin_nadie_escuchando_no_cuenta() {
        let puerto = {
            let l = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            l.local_addr().unwrap().port()
        };
        assert!(!es_otra_instalacion(puerto).await);
    }

    #[test]
    fn acepta_cuerpo_con_trozos() {
        let crudo = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n25\r\n{\"instalacion\":\"a\",\"generacion\":\"b\"}\r\n0\r\n\r\n";
        assert!(es_estado_de_chambapp(crudo));
    }
}
