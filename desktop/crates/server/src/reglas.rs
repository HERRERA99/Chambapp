//! Reglas de acceso y constantes copiadas de `docker/web/default.conf.template`.
//!
//! Son funciones puras para poder probarlas una a una.

/// Puerto de la edición local por defecto (extensión sin configurar).
pub const PUERTO_POR_DEFECTO: u16 = 47800;

/// Identificador fijo de la extensión de Chambapp en Chrome/Edge
/// (el `key` de `extension/manifest.json`).
pub const ID_EXTENSION_CHROME: &str = "bpaahhebkaiaihnkjhgnkojhagpaepoc";

/// Límite del cuerpo de las peticiones (`client_max_body_size 64m`).
pub const LIMITE_CUERPO: usize = 64 * 1024 * 1024;

/// Segundos de caché de `/assets/` (`expires 1y` de nginx: 365 días).
pub const SEGUNDOS_UN_ANIO: u64 = 365 * 24 * 60 * 60;

/// Política de seguridad de contenido. Literal idéntico al de nginx.
pub const CSP: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self'; connect-src 'self' https://nagerholidays.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

/// Cabeceras de seguridad que nginx añade con `always` a toda respuesta.
pub const CABECERAS_SEGURIDAD: [(&str, &str); 6] = [
    ("x-content-type-options", "nosniff"),
    ("x-frame-options", "DENY"),
    ("referrer-policy", "no-referrer"),
    ("cross-origin-opener-policy", "same-origin"),
    ("cross-origin-resource-policy", "same-origin"),
    ("content-security-policy", CSP),
];

/// Cuerpo del 503 de `/mcp` (`@mcp_unavailable`), byte a byte.
pub const MCP_NO_DISPONIBLE: &str = r#"{"jsonrpc":"2.0","error":{"code":-32000,"message":"El servidor MCP de Chambapp local no está en marcha. Actualiza docker-compose.yml y ejecuta docker compose up -d."},"id":null}"#;

/// `map $http_host $chambapp_host_ok`: `127.0.0.1:<puerto>` o `localhost:<puerto>`.
///
/// Sin cabecera `Host` se rechaza. nginx compara las claves exactas del `map`
/// sin distinguir mayúsculas.
#[must_use]
pub fn host_permitido(host: Option<&str>, puerto: u16) -> bool {
    host.is_some_and(|h| {
        h.eq_ignore_ascii_case(&format!("127.0.0.1:{puerto}"))
            || h.eq_ignore_ascii_case(&format!("localhost:{puerto}"))
    })
}

/// `map $http_origin $chambapp_origin_ok` (se aplica en `/rest/v1/`).
///
/// Permitidos: vacío o ausente, la propia app (`http://127.0.0.1:<puerto>` y
/// `http://localhost:<puerto>`), la extensión de Chrome/Edge por su id fijo y
/// cualquier `moz-extension://<uuid de 36 caracteres>` (Firefox).
#[must_use]
pub fn origin_rest_permitido(origin: Option<&str>, puerto: u16) -> bool {
    let Some(origin) = origin else { return true };
    if origin.is_empty() {
        return true;
    }
    // Claves exactas del `map`: sin distinguir mayúsculas (como nginx).
    if origin.eq_ignore_ascii_case(&format!("http://127.0.0.1:{puerto}"))
        || origin.eq_ignore_ascii_case(&format!("http://localhost:{puerto}"))
    {
        return true;
    }
    // Expresiones regulares del `map` (`~`): sí distinguen mayúsculas.
    if origin == format!("chrome-extension://{ID_EXTENSION_CHROME}") {
        return true;
    }
    origin
        .strip_prefix("moz-extension://")
        .is_some_and(|resto| {
            resto.len() == 36
                && resto
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b) || b == b'-')
        })
}

/// `if ($http_origin ~* "^(https?://|[a-z-]*extension://|null$)")` de `/mcp`:
/// `true` si el origen debe rechazarse (403). Sin distinguir mayúsculas.
#[must_use]
pub fn origin_mcp_bloqueado(origin: Option<&str>) -> bool {
    let Some(origin) = origin else { return false };
    let o = origin.to_ascii_lowercase();
    if o.starts_with("http://") || o.starts_with("https://") || o == "null" {
        return true;
    }
    // `[a-z-]*extension://` anclado al principio.
    o.find("extension://")
        .is_some_and(|i| o[..i].bytes().all(|b| b.is_ascii_lowercase() || b == b'-'))
}

/// Normaliza la ruta como nginx: decodifica `%XX`, colapsa `//` y resuelve
/// `.`/`..`. Conserva la barra final (`/rest/v1/` ≠ `/rest/v1`).
///
/// Devuelve `None` si la codificación no es válida (nginx responde 400).
#[must_use]
pub fn normalizar_ruta(ruta: &str) -> Option<String> {
    let bytes = ruta.as_bytes();
    let mut decodificado = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = bytes.get(i + 1..i + 3)?;
            let valor = u8::from_str_radix(std::str::from_utf8(hex).ok()?, 16).ok()?;
            decodificado.push(valor);
            i += 3;
        } else {
            decodificado.push(bytes[i]);
            i += 1;
        }
    }
    if decodificado.contains(&0) {
        return None;
    }
    let texto = String::from_utf8(decodificado).ok()?;
    let mut segmentos: Vec<&str> = Vec::new();
    for s in texto.split('/') {
        match s {
            "" | "." => {}
            ".." => {
                segmentos.pop();
            }
            otro => segmentos.push(otro),
        }
    }
    let barra_final =
        texto.ends_with('/') || texto.ends_with("/.") || texto.ends_with("/..") || texto.is_empty();
    let mut normalizada = String::from("/");
    normalizada.push_str(&segmentos.join("/"));
    if barra_final && !segmentos.is_empty() {
        normalizada.push('/');
    }
    Some(normalizada)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host() {
        assert!(host_permitido(Some("127.0.0.1:47800"), 47800));
        assert!(host_permitido(Some("localhost:47800"), 47800));
        assert!(host_permitido(Some("LocalHost:47800"), 47800));
        assert!(!host_permitido(Some("127.0.0.1"), 47800));
        assert!(!host_permitido(Some("127.0.0.1:47801"), 47800));
        assert!(!host_permitido(Some("evil.com:47800"), 47800));
        assert!(!host_permitido(Some("[::1]:47800"), 47800));
        assert!(!host_permitido(None, 47800));
    }

    #[test]
    fn origin_rest() {
        let p = 47800;
        assert!(origin_rest_permitido(None, p));
        assert!(origin_rest_permitido(Some(""), p));
        assert!(origin_rest_permitido(Some("http://127.0.0.1:47800"), p));
        assert!(origin_rest_permitido(Some("http://localhost:47800"), p));
        assert!(origin_rest_permitido(
            Some("chrome-extension://bpaahhebkaiaihnkjhgnkojhagpaepoc"),
            p
        ));
        assert!(origin_rest_permitido(
            Some("moz-extension://01234567-89ab-cdef-0123-456789abcdef"),
            p
        ));
        assert!(!origin_rest_permitido(Some("https://127.0.0.1:47800"), p));
        assert!(!origin_rest_permitido(Some("http://127.0.0.1:1"), p));
        assert!(!origin_rest_permitido(Some("http://evil.com"), p));
        assert!(!origin_rest_permitido(Some("null"), p));
        assert!(!origin_rest_permitido(
            Some("chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
            p
        ));
        assert!(!origin_rest_permitido(Some("moz-extension://abc"), p));
        assert!(!origin_rest_permitido(
            Some("moz-extension://0123456789abcdef0123456789abcdefXXXX"),
            p
        ));
        assert!(!origin_rest_permitido(
            Some("moz-extension://01234567-89AB-cdef-0123-456789abcdef"),
            p
        ));
    }

    #[test]
    fn origin_mcp() {
        assert!(!origin_mcp_bloqueado(None));
        assert!(!origin_mcp_bloqueado(Some("")));
        assert!(origin_mcp_bloqueado(Some("http://127.0.0.1:47800")));
        assert!(origin_mcp_bloqueado(Some("HTTPS://example.com")));
        assert!(origin_mcp_bloqueado(Some("chrome-extension://abc")));
        assert!(origin_mcp_bloqueado(Some("moz-extension://abc")));
        assert!(origin_mcp_bloqueado(Some("safari-web-extension://abc")));
        assert!(origin_mcp_bloqueado(Some("extension://abc")));
        assert!(origin_mcp_bloqueado(Some("null")));
        assert!(origin_mcp_bloqueado(Some("NULL")));
        assert!(!origin_mcp_bloqueado(Some("vscode-file://x")));
        assert!(!origin_mcp_bloqueado(Some("nullx")));
        assert!(!origin_mcp_bloqueado(Some("x1extension://a")));
    }

    #[test]
    fn rutas() {
        assert_eq!(normalizar_ruta("/").as_deref(), Some("/"));
        assert_eq!(normalizar_ruta("//a//b/").as_deref(), Some("/a/b/"));
        assert_eq!(normalizar_ruta("/a/../b").as_deref(), Some("/b"));
        assert_eq!(normalizar_ruta("/../../etc").as_deref(), Some("/etc"));
        assert_eq!(normalizar_ruta("/a%2Fb").as_deref(), Some("/a/b"));
        assert_eq!(normalizar_ruta("/%2e%2e/x").as_deref(), Some("/x"));
        assert_eq!(normalizar_ruta("/rest/v1/").as_deref(), Some("/rest/v1/"));
        assert_eq!(normalizar_ruta("/rest/v1").as_deref(), Some("/rest/v1"));
        assert_eq!(normalizar_ruta("/%zz"), None);
        assert_eq!(normalizar_ruta("/%00"), None);
        assert_eq!(normalizar_ruta("/%"), None);
    }
}
