//! Formatos que el SQL comprueba con expresiones regulares sobre texto que el servidor **nunca
//! descifra**: el sobre `v1.<iv>.<datos>` de notas, credenciales y bóveda, la sal y los uuid
//! de `p_datos` (`chambapp_private.es_sobre` / `es_uuid`).
//!
//! Los `CHECK` de Postgres y las funciones usan los mismos patrones; aquí están a mano porque
//! SQLite no trae `REGEXP`. Todo es ASCII, así que `octet_length` = `len()` cuando el patrón se
//! cumple.

use serde_json::Value;

fn base64url(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

/// `texto ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'`.
#[must_use]
pub fn sobre_valido(texto: &str) -> bool {
    let b = texto.as_bytes();
    if b.len() < 2 + 1 + 16 + 1 + 22 || &b[..3] != b"v1." || b[19] != b'.' {
        return false;
    }
    b[3..19].iter().all(|c| base64url(*c)) && b[20..].iter().all(|c| base64url(*c))
}

/// `chambapp_private.es_sobre(valor, maximo)`: cadena JSON con formato de sobre y como mucho
/// `maximo` octetos. Nunca `NULL`: un valor ausente es inválido.
#[must_use]
pub fn es_sobre(valor: Option<&Value>, maximo: usize) -> bool {
    valor
        .and_then(Value::as_str)
        .is_some_and(|t| sobre_valido(t) && t.len() <= maximo)
}

/// `texto ~ '^[A-Za-z0-9_-]{22}$'` (la sal de la bóveda).
#[must_use]
pub fn sal_valida(texto: &str) -> bool {
    texto.len() == 22 && texto.bytes().all(base64url)
}

/// `texto ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`.
#[must_use]
pub fn uuid_valido(texto: &str) -> bool {
    let b = texto.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => *c == b'-',
            _ => c.is_ascii_hexdigit(),
        })
}

/// `chambapp_private.es_uuid(valor)`: cadena JSON con forma de uuid. Nunca `NULL`.
#[must_use]
pub fn es_uuid(valor: Option<&Value>) -> bool {
    valor.and_then(Value::as_str).is_some_and(uuid_valido)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sobre() {
        let ok = format!("v1.{}.{}", "A".repeat(16), "B".repeat(22));
        assert!(sobre_valido(&ok));
        assert!(es_sobre(Some(&json!(ok)), ok.len()));
        assert!(!es_sobre(Some(&json!(ok)), ok.len() - 1));
        assert!(!es_sobre(Some(&json!(5)), 100));
        assert!(!es_sobre(None, 100));
        for malo in [
            "",
            "v1",
            "v2.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB",
            "v1.AAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB",
            "v1.AAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB",
            "v1.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBB",
            "v1.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBB=",
            "v1.AAAAAAAAAAAAAAA+.BBBBBBBBBBBBBBBBBBBBBB",
            "v1.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB\n",
            "v1.ÁAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB",
        ] {
            assert!(!sobre_valido(malo), "{malo:?}");
        }
        assert!(sobre_valido(
            "v1.A_-AAAAAAAAAAAAA.B-_BBBBBBBBBBBBBBBBBBBBBBBBBB"
        ));
    }

    #[test]
    fn sal_y_uuid() {
        assert!(sal_valida("AAAAAAAAAAAAAAAAAAAAAA"));
        assert!(!sal_valida("AAAAAAAAAAAAAAAAAAAAA"));
        assert!(!sal_valida("AAAAAAAAAAAAAAAAAAAAAAA"));
        assert!(!sal_valida("AAAAAAAAAAAAAAAAAAAAA="));
        assert!(uuid_valido("0B000000-0000-4000-8000-00000000000a"));
        assert!(!uuid_valido("0b000000-0000-4000-8000-00000000000g"));
        assert!(!uuid_valido("{0b000000-0000-4000-8000-000000000001}"));
        assert!(!uuid_valido("0b00000000004000800000000000000001"));
        assert!(!es_uuid(Some(&json!(null))));
        assert!(!es_uuid(None));
    }
}
