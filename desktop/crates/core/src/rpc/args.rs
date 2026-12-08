//! Lectura de `p_datos` con la semántica de `->>` y de los `::tipo` de Postgres.

use serde_json::Value;

use crate::pg::{a_bool, a_fecha, a_int2, a_int4, a_int8, a_timestamptz, a_uuid, texto_de};
use crate::rpc::error::ErrorRpc;
use crate::tiempo::formatear_timestamptz;

/// `(p_datos ->> k)::uuid`.
pub fn uuid_de(d: &Value, k: &str) -> Result<Option<String>, ErrorRpc> {
    texto_de(d, k).as_deref().map(a_uuid).transpose()
}

/// `(p_datos ->> k)::integer`.
pub fn int4_de(d: &Value, k: &str) -> Result<Option<i64>, ErrorRpc> {
    texto_de(d, k).as_deref().map(a_int4).transpose()
}

/// `(p_datos ->> k)::smallint`.
pub fn int2_de(d: &Value, k: &str) -> Result<Option<i64>, ErrorRpc> {
    texto_de(d, k).as_deref().map(a_int2).transpose()
}

/// `(p_datos ->> k)::bigint`.
pub fn int8_de(d: &Value, k: &str) -> Result<Option<i64>, ErrorRpc> {
    texto_de(d, k).as_deref().map(a_int8).transpose()
}

/// `(p_datos ->> k)::boolean`.
pub fn bool_de(d: &Value, k: &str) -> Result<Option<bool>, ErrorRpc> {
    texto_de(d, k).as_deref().map(a_bool).transpose()
}

/// `(p_datos ->> k)::date`.
pub fn fecha_de(d: &Value, k: &str) -> Result<Option<String>, ErrorRpc> {
    texto_de(d, k).as_deref().map(a_fecha).transpose()
}

/// `(p_datos ->> k)::timestamptz`.
pub fn ts_de(d: &Value, k: &str) -> Result<Option<i64>, ErrorRpc> {
    texto_de(d, k).as_deref().map(a_timestamptz).transpose()
}

/// `chambapp_private.instante_fichaje(texto)`: exige zona explícita
/// (`ZONA_HORARIA_REQUERIDA`) y convierte a `timestamptz`; `NULL` -> `NULL`.
pub fn instante_fichaje(texto: Option<&str>) -> Result<Option<i64>, ErrorRpc> {
    let Some(t) = texto else { return Ok(None) };
    if !forma_instante(t) {
        return Err(ErrorRpc::excepcion("ZONA_HORARIA_REQUERIDA"));
    }
    // Sin segundos (`T08:00+02:00`) se completan para el analizador común.
    let b = t.as_bytes();
    let normalizado = if b.len() > 16 && b[16] != b':' {
        format!("{}:00{}", &t[..16], &t[16..])
    } else {
        t.to_owned()
    };
    a_timestamptz(&normalizado).map(Some)
}

/// `^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]+)?)?([Zz]|[+-][0-9]{2}:[0-9]{2})$`.
fn forma_instante(t: &str) -> bool {
    let b = t.as_bytes();
    let digitos =
        |r: std::ops::Range<usize>| b.get(r).is_some_and(|s| s.iter().all(u8::is_ascii_digit));
    if !(digitos(0..4)
        && b.get(4) == Some(&b'-')
        && digitos(5..7)
        && b.get(7) == Some(&b'-')
        && digitos(8..10)
        && b.get(10) == Some(&b'T')
        && digitos(11..13)
        && b.get(13) == Some(&b':')
        && digitos(14..16))
    {
        return false;
    }
    let mut i = 16;
    if b.get(i) == Some(&b':') {
        if !digitos(i + 1..i + 3) {
            return false;
        }
        i += 3;
        if b.get(i) == Some(&b'.') {
            let ini = i + 1;
            let mut j = ini;
            while b.get(j).is_some_and(u8::is_ascii_digit) {
                j += 1;
            }
            if j == ini {
                return false;
            }
            i = j;
        }
    }
    match b.get(i) {
        Some(b'Z' | b'z') => i + 1 == b.len(),
        Some(b'+' | b'-') => {
            digitos(i + 1..i + 3)
                && b.get(i + 3) == Some(&b':')
                && digitos(i + 4..i + 6)
                && i + 6 == b.len()
        }
        _ => false,
    }
}

/// `to_jsonb(timestamptz)`.
#[must_use]
pub fn ts_json(micros: i64) -> Value {
    formatear_timestamptz(micros).map_or(Value::Null, Value::String)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn instante_exige_zona() {
        assert_eq!(instante_fichaje(None).unwrap(), None);
        for malo in [
            "2026-06-01T08:00:00",
            "2026-06-01 08:00:00Z",
            "2026-06-01T08:00:00+0200",
            "ayer",
            "2026-06-01T08:00:00.Z",
        ] {
            assert!(
                instante_fichaje(Some(malo))
                    .unwrap_err()
                    .es_excepcion("ZONA_HORARIA_REQUERIDA"),
                "{malo}"
            );
        }
        let base = instante_fichaje(Some("2026-06-01T08:00:00Z"))
            .unwrap()
            .unwrap();
        assert_eq!(
            instante_fichaje(Some("2026-06-01T10:00:00+02:00"))
                .unwrap()
                .unwrap(),
            base
        );
        assert_eq!(
            instante_fichaje(Some("2026-06-01T08:00Z"))
                .unwrap()
                .unwrap(),
            base
        );
        assert_eq!(
            instante_fichaje(Some("2026-06-01T10:00+02:00"))
                .unwrap()
                .unwrap(),
            base
        );
        assert_eq!(
            instante_fichaje(Some("2026-06-01T08:00:00.5z"))
                .unwrap()
                .unwrap(),
            base + 500_000
        );
        assert_eq!(
            instante_fichaje(Some("2026-02-30T08:00:00Z"))
                .unwrap_err()
                .code(),
            "22008"
        );
    }

    #[test]
    fn lectura_de_datos() {
        let d = json!({"u": "A0000000-0000-4000-8000-000000000001", "n": 5, "b": true, "f": "2026-06-01", "nulo": null});
        assert_eq!(
            uuid_de(&d, "u").unwrap().unwrap(),
            "a0000000-0000-4000-8000-000000000001"
        );
        assert_eq!(int4_de(&d, "n").unwrap(), Some(5));
        assert_eq!(bool_de(&d, "b").unwrap(), Some(true));
        assert_eq!(fecha_de(&d, "f").unwrap().as_deref(), Some("2026-06-01"));
        assert_eq!(int4_de(&d, "nulo").unwrap(), None);
        assert_eq!(int4_de(&d, "falta").unwrap(), None);
        assert!(uuid_de(&d, "n").is_err());
    }
}
