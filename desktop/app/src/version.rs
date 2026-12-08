//! «Ayuda → Versión»: versión de la app y estado del `dist/` incrustado.
//!
//! `node tools/build-local-web.mjs` escribe `BUILD-DIGEST.txt` (SHA256 del árbol) y la extensión
//! empaquetada deja `downloads/extension.json` con `firefoxSigned`. Un `dist/` es **firmado** si
//! la copia de Firefox que lleva está firmada por Mozilla; en desarrollo puede no estarlo.

use chambapp_server::estaticos::Estaticos;

/// Lo que se sabe del `dist/` que sirve la app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InfoWeb {
    /// `tree-sha256` de `BUILD-DIGEST.txt`.
    pub digest: Option<String>,
    /// `firefoxSigned` de `downloads/extension.json`.
    pub firmado: Option<bool>,
}

/// Lee `BUILD-DIGEST.txt` y `downloads/extension.json` de la fuente de estáticos.
#[must_use]
pub fn leer_info_web(estaticos: &dyn Estaticos) -> InfoWeb {
    let digest = estaticos.leer("BUILD-DIGEST.txt").and_then(|b| {
        String::from_utf8_lossy(&b)
            .lines()
            .find_map(|l| l.strip_prefix("tree-sha256:").map(|d| d.trim().to_owned()))
    });
    let firmado = estaticos
        .leer("downloads/extension.json")
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|v| v.get("firefoxSigned").and_then(serde_json::Value::as_bool));
    InfoWeb { digest, firmado }
}

/// Texto del diálogo de versión.
#[must_use]
pub fn texto_version(
    version: &str,
    web: &InfoWeb,
    puerto: u16,
    datos: &str,
    registros: &str,
) -> String {
    let digest = web.digest.as_deref().unwrap_or("no disponible");
    let firma = match web.firmado {
        Some(true) => "firmado (la extensión de Firefox incluida está firmada por Mozilla)",
        Some(false) => {
            "SIN FIRMAR (compilación de desarrollo: Firefox solo aceptaría la extensión como complemento temporal)"
        }
        None => "desconocido (este dist/ no trae downloads/extension.json)",
    };
    format!(
        "Chambapp escritorio {version}\n\n\
         Web incrustada: {firma}\n\
         Digest del dist/ (SHA256): {digest}\n\n\
         Dirección local: http://127.0.0.1:{puerto}/\n\
         Datos: {datos}\n\
         Registros: {registros}"
    )
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    struct Falsa(HashMap<&'static str, &'static str>);
    impl Estaticos for Falsa {
        fn leer(&self, ruta: &str) -> Option<Vec<u8>> {
            self.0.get(ruta).map(|t| t.as_bytes().to_vec())
        }
    }

    #[test]
    fn lee_digest_y_firma() {
        let f = Falsa(HashMap::from([
            (
                "BUILD-DIGEST.txt",
                "# Digest\n# ficheros: 2\ntree-sha256: abc123\n\nh  a\n",
            ),
            (
                "downloads/extension.json",
                r#"{"version":"1","firefoxSigned":true}"#,
            ),
        ]));
        let info = leer_info_web(&f);
        assert_eq!(info.digest.as_deref(), Some("abc123"));
        assert_eq!(info.firmado, Some(true));
        assert!(texto_version("0.1.0", &info, 47800, "D", "R").contains("firmado (la extensión"));
    }

    #[test]
    fn sin_ficheros_es_desconocido() {
        let info = leer_info_web(&Falsa(HashMap::new()));
        assert_eq!(info.digest, None);
        assert_eq!(info.firmado, None);
        let t = texto_version("0.1.0", &info, 47801, "D", "R");
        assert!(t.contains("no disponible") && t.contains("desconocido") && t.contains("47801"));
    }

    #[test]
    fn sin_firmar() {
        let f = Falsa(HashMap::from([(
            "downloads/extension.json",
            r#"{"firefoxSigned":false}"#,
        )]));
        let info = leer_info_web(&f);
        assert_eq!(info.firmado, Some(false));
        assert!(texto_version("0.1.0", &info, 1, "D", "R").contains("SIN FIRMAR"));
    }
}
