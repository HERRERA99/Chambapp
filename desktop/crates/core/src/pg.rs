//! Conversiones de texto a tipo y formatos de texto de Postgres que las RPC reproducen.
//!
//! `p_datos ->> 'k'` devuelve texto (o `NULL`); después el SQL lo convierte con `::uuid`,
//! `::integer`, `::boolean`... y esas conversiones fallan con SQLSTATE y mensajes propios que
//! los clientes ven tal cual (anexo §3 y capturas de conformidad).

use serde_json::Value;

use crate::jsonb;
use crate::rpc::error::ErrorRpc;
use crate::tiempo::{formatear_timestamptz, parsear_timestamptz};

/// `p_datos ->> clave`: texto del valor, `None` si falta o es `null` JSON.
#[must_use]
pub fn texto_de(datos: &Value, clave: &str) -> Option<String> {
    datos.get(clave).and_then(texto_valor)
}

/// `->>` sobre un valor ya extraído (los escalares como texto, objetos y arrays como `jsonb`).
#[must_use]
pub fn texto_valor(v: &Value) -> Option<String> {
    match v {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        Value::Bool(b) => Some(b.to_string()),
        Value::Number(n) => Some(n.to_string()),
        otro => Some(jsonb::texto(otro)),
    }
}

/// `p_datos ? clave`.
#[must_use]
pub fn tiene(datos: &Value, clave: &str) -> bool {
    datos.get(clave).is_some()
}

fn tipo(code: &'static str, mensaje: String) -> ErrorRpc {
    ErrorRpc::Tipo {
        code,
        mensaje,
        pista: None,
    }
}

/// Error `22008` de una fecha: Postgres añade el `hint` del `datestyle` solo cuando se desborda
/// el mes (`DTERR_MD_FIELD_OVERFLOW`), no el día.
fn fuera_de_rango(texto: &str) -> ErrorRpc {
    let t = texto.trim();
    let mes_fuera = t
        .get(5..7)
        .and_then(|m| m.parse::<u32>().ok())
        .is_some_and(|m| !(1..=12).contains(&m));
    ErrorRpc::Tipo {
        code: "22008",
        mensaje: format!("date/time field value out of range: \"{texto}\""),
        pista: mes_fuera.then_some("Perhaps you need a different \"datestyle\" setting."),
    }
}

fn sintaxis(tipo_pg: &str, texto: &str) -> ErrorRpc {
    tipo(
        "22P02",
        format!("invalid input syntax for type {tipo_pg}: \"{texto}\""),
    )
}

/// `texto::uuid` (22P02). Devuelve el uuid en minúsculas con guiones.
pub fn a_uuid(texto: &str) -> Result<String, ErrorRpc> {
    let t = texto.trim();
    let sin_llaves = t
        .strip_prefix('{')
        .and_then(|r| r.strip_suffix('}'))
        .unwrap_or(t);
    let hex: String = sin_llaves.chars().filter(|c| *c != '-').collect();
    if hex.len() != 32
        || !hex.bytes().all(|b| b.is_ascii_hexdigit())
        || sin_llaves.starts_with('-')
        || sin_llaves.ends_with('-')
        || sin_llaves.contains("--")
    {
        return Err(sintaxis("uuid", texto));
    }
    let h = hex.to_ascii_lowercase();
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &h[0..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..32]
    ))
}

/// `texto::<entero>` con el rango del tipo (`22P02` sintaxis, `22003` fuera de rango).
fn entero(texto: &str, nombre: &str, min: i128, max: i128) -> Result<i64, ErrorRpc> {
    let t = texto.trim_matches(|c: char| c.is_ascii_whitespace());
    let (negativo, digitos) = match t.as_bytes().first() {
        Some(b'-') => (true, &t[1..]),
        Some(b'+') => (false, &t[1..]),
        _ => (false, t),
    };
    if digitos.is_empty() || !digitos.bytes().all(|b| b.is_ascii_digit()) {
        return Err(sintaxis(nombre, texto));
    }
    let magnitud: i128 = digitos.trim_start_matches('0').parse::<i128>().unwrap_or(
        if digitos.trim_start_matches('0').is_empty() {
            0
        } else {
            i128::MAX
        },
    );
    let valor = if negativo { -magnitud } else { magnitud };
    if valor < min || valor > max {
        return Err(tipo(
            "22003",
            format!("value \"{texto}\" is out of range for type {nombre}"),
        ));
    }
    i64::try_from(valor).map_err(|_| sintaxis(nombre, texto))
}

/// `texto::integer`.
pub fn a_int4(texto: &str) -> Result<i64, ErrorRpc> {
    entero(texto, "integer", i128::from(i32::MIN), i128::from(i32::MAX))
}

/// `texto::smallint`.
pub fn a_int2(texto: &str) -> Result<i64, ErrorRpc> {
    entero(
        texto,
        "smallint",
        i128::from(i16::MIN),
        i128::from(i16::MAX),
    )
}

/// `texto::bigint`.
pub fn a_int8(texto: &str) -> Result<i64, ErrorRpc> {
    entero(texto, "bigint", i128::from(i64::MIN), i128::from(i64::MAX))
}

/// `texto::boolean` (`true/false/t/f/yes/no/y/n/on/off/1/0`, sin distinguir mayúsculas ni
/// prefijos únicos, como `parse_bool`).
pub fn a_bool(texto: &str) -> Result<bool, ErrorRpc> {
    let t = texto
        .trim_matches(|c: char| c.is_ascii_whitespace())
        .to_ascii_lowercase();
    let es_prefijo = |palabra: &str, minimo: usize| t.len() >= minimo && palabra.starts_with(&t);
    if es_prefijo("true", 1) || es_prefijo("yes", 1) || t == "1" || t == "on" {
        return Ok(true);
    }
    if es_prefijo("false", 1) || es_prefijo("no", 1) || t == "0" || t == "off" || t == "of" {
        return Ok(false);
    }
    Err(sintaxis("boolean", texto))
}

/// `texto::date`: devuelve `AAAA-MM-DD`.
pub fn a_fecha(texto: &str) -> Result<String, ErrorRpc> {
    let t = texto.trim();
    let b = t.as_bytes();
    let forma = b.len() >= 10
        && b[..4].iter().all(u8::is_ascii_digit)
        && b[4] == b'-'
        && b[5..7].iter().all(u8::is_ascii_digit)
        && b[7] == b'-'
        && b[8..10].iter().all(u8::is_ascii_digit)
        && (b.len() == 10 || b[10] == b'T' || b[10] == b' ');
    if !forma {
        return Err(tipo(
            "22007",
            format!("invalid input syntax for type date: \"{texto}\""),
        ));
    }
    let f = &t[..10];
    match chrono::NaiveDate::parse_from_str(f, "%Y-%m-%d") {
        Ok(d) => Ok(d.format("%Y-%m-%d").to_string()),
        Err(_) => Err(fuera_de_rango(texto)),
    }
}

/// `texto::timestamptz` (zona de sesión UTC): microsegundos desde la época.
pub fn a_timestamptz(texto: &str) -> Result<i64, ErrorRpc> {
    if let Some(m) = parsear_timestamptz(texto) {
        return Ok(m);
    }
    let t = texto.trim();
    let forma_fecha = t.len() >= 10
        && t.is_char_boundary(10)
        && t.as_bytes()[..10].iter().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                *c == b'-'
            } else {
                c.is_ascii_digit()
            }
        });
    if forma_fecha && a_fecha(&t[..10]).is_err() {
        return Err(fuera_de_rango(texto));
    }
    Err(tipo(
        "22007",
        format!("invalid input syntax for type timestamp with time zone: \"{texto}\""),
    ))
}

/// Texto de un `timestamptz` como lo escribe Postgres en mensajes (`2026-06-01 08:00:00.5+00`).
#[must_use]
pub fn ts_pg(micros: i64) -> String {
    match formatear_timestamptz(micros) {
        Some(iso) => {
            let sin_zona = iso.strip_suffix("+00:00").unwrap_or(&iso);
            format!("{}+00", sin_zona.replacen('T', " ", 1))
        }
        None => "infinity".to_owned(),
    }
}

/// Recorta un valor como `ExecBuildSlotValueDescription` (64 bytes y `...`).
#[must_use]
pub fn recortar_valor(v: &str) -> String {
    const MAX: usize = 64;
    if v.len() <= MAX {
        return v.to_owned();
    }
    let mut fin = MAX;
    while !v.is_char_boundary(fin) {
        fin -= 1;
    }
    format!("{}...", &v[..fin])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uuid_acepta_variantes_y_rechaza_basura() {
        assert_eq!(
            a_uuid("A0000000-0000-4000-8000-000000000001").unwrap(),
            "a0000000-0000-4000-8000-000000000001"
        );
        assert_eq!(
            a_uuid("a0000000000040008000000000000001").unwrap(),
            "a0000000-0000-4000-8000-000000000001"
        );
        let e = a_uuid("no-uuid").unwrap_err();
        assert_eq!(e.code(), "22P02");
        assert_eq!(
            e.mensaje(),
            "invalid input syntax for type uuid: \"no-uuid\""
        );
    }

    #[test]
    fn enteros_y_rangos() {
        assert_eq!(a_int4(" 42 ").unwrap(), 42);
        assert_eq!(a_int4("-7").unwrap(), -7);
        assert_eq!(a_int4("+0").unwrap(), 0);
        let e = a_int4("99999999999").unwrap_err();
        assert_eq!(e.code(), "22003");
        assert_eq!(
            e.mensaje(),
            "value \"99999999999\" is out of range for type integer"
        );
        assert_eq!(a_int4("5.5").unwrap_err().code(), "22P02");
        assert_eq!(a_int4("").unwrap_err().code(), "22P02");
        assert_eq!(
            a_int2("70000").unwrap_err().mensaje(),
            "value \"70000\" is out of range for type smallint"
        );
        assert_eq!(a_int8("9223372036854775807").unwrap(), i64::MAX);
        assert_eq!(a_int8("9223372036854775808").unwrap_err().code(), "22003");
        assert_eq!(
            a_int8("99999999999999999999999999999999999999999")
                .unwrap_err()
                .code(),
            "22003"
        );
    }

    #[test]
    fn booleanos() {
        for t in ["true", "T", "yes", "y", "on", "1", " TRUE "] {
            assert!(a_bool(t).unwrap(), "{t}");
        }
        for t in ["false", "f", "no", "n", "off", "0"] {
            assert!(!a_bool(t).unwrap(), "{t}");
        }
        assert_eq!(
            a_bool("quizá").unwrap_err().mensaje(),
            "invalid input syntax for type boolean: \"quizá\""
        );
        assert!(a_bool("").is_err());
        assert!(a_bool("2").is_err());
    }

    #[test]
    fn fechas_y_marcas() {
        assert_eq!(a_fecha("2026-01-05").unwrap(), "2026-01-05");
        assert_eq!(a_fecha("2026-01-05T10:00:00Z").unwrap(), "2026-01-05");
        assert_eq!(a_fecha("ayer").unwrap_err().code(), "22007");
        assert_eq!(a_fecha("2026-02-30").unwrap_err().code(), "22008");
        assert_eq!(
            a_timestamptz("ayer").unwrap_err().mensaje(),
            "invalid input syntax for type timestamp with time zone: \"ayer\""
        );
        assert_eq!(
            a_timestamptz("2026-02-30T10:00:00Z").unwrap_err().code(),
            "22008"
        );
        assert_eq!(
            ts_pg(a_timestamptz("2026-06-01T08:00:00.5Z").unwrap()),
            "2026-06-01 08:00:00.5+00"
        );
        assert_eq!(
            ts_pg(a_timestamptz("2026-06-01T08:00:00Z").unwrap()),
            "2026-06-01 08:00:00+00"
        );
    }

    #[test]
    fn texto_de_json() {
        let d = serde_json::json!({"a": "x", "b": 5, "c": true, "d": null, "e": {"k": [1]}});
        assert_eq!(texto_de(&d, "a").as_deref(), Some("x"));
        assert_eq!(texto_de(&d, "b").as_deref(), Some("5"));
        assert_eq!(texto_de(&d, "c").as_deref(), Some("true"));
        assert_eq!(texto_de(&d, "d"), None);
        assert_eq!(texto_de(&d, "z"), None);
        assert_eq!(texto_de(&d, "e").as_deref(), Some("{\"k\": [1]}"));
        assert!(tiene(&d, "d"));
        assert!(!tiene(&d, "z"));
    }

    #[test]
    fn recorte_de_valores() {
        assert_eq!(recortar_valor("abc"), "abc");
        assert_eq!(
            recortar_valor(&"x".repeat(70)),
            format!("{}...", "x".repeat(64))
        );
    }
}
