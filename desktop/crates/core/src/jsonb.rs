//! Texto y comparación de `jsonb` como los hace Postgres.
//!
//! * Salida (`jsonb_out`): `{"a": 1, "bb": [1, 2]}`; las claves de un objeto se ordenan por
//!   longitud y después por bytes (así las guarda `jsonb`).
//! * Igualdad (`jsonb = jsonb`): semántica; el orden de las claves no importa y los números se
//!   comparan por valor (`1` = `1.0`).

use serde_json::Value;

/// Texto de `v` con el formato de `jsonb_out`.
#[must_use]
pub fn texto(v: &Value) -> String {
    let mut s = String::new();
    escribir(v, &mut s);
    s
}

fn escribir(v: &Value, s: &mut String) {
    match v {
        Value::Null => s.push_str("null"),
        Value::Bool(b) => s.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => s.push_str(&n.to_string()),
        Value::String(t) => cadena(t, s),
        Value::Array(a) => {
            s.push('[');
            for (i, x) in a.iter().enumerate() {
                if i > 0 {
                    s.push_str(", ");
                }
                escribir(x, s);
            }
            s.push(']');
        }
        Value::Object(o) => {
            let mut claves: Vec<&String> = o.keys().collect();
            claves.sort_by(|a, b| {
                a.len()
                    .cmp(&b.len())
                    .then_with(|| a.as_bytes().cmp(b.as_bytes()))
            });
            s.push('{');
            for (i, k) in claves.into_iter().enumerate() {
                if i > 0 {
                    s.push_str(", ");
                }
                cadena(k, s);
                s.push_str(": ");
                if let Some(x) = o.get(k) {
                    escribir(x, s);
                }
            }
            s.push('}');
        }
    }
}

fn cadena(t: &str, s: &mut String) {
    s.push('"');
    for c in t.chars() {
        match c {
            '"' => s.push_str("\\\""),
            '\\' => s.push_str("\\\\"),
            '\n' => s.push_str("\\n"),
            '\r' => s.push_str("\\r"),
            '\t' => s.push_str("\\t"),
            '\u{8}' => s.push_str("\\b"),
            '\u{c}' => s.push_str("\\f"),
            c if (c as u32) < 0x20 => {
                use std::fmt::Write;
                let _ = write!(s, "\\u{:04x}", c as u32);
            }
            c => s.push(c),
        }
    }
    s.push('"');
}

/// Igualdad de `jsonb`.
#[must_use]
pub fn igual(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => {
            if let (Some(i), Some(j)) = (x.as_i64(), y.as_i64()) {
                i == j
            } else if let (Some(i), Some(j)) = (x.as_u64(), y.as_u64()) {
                i == j
            } else {
                x.as_f64() == y.as_f64()
            }
        }
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(p, q)| igual(p, q))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| igual(v, w)))
        }
        _ => a == b,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn claves_por_longitud_y_espacios_de_postgres() {
        let v = json!({"bb": [1, 2], "a": "x\"y", "ccc": {}, "b": null});
        assert_eq!(
            texto(&v),
            r#"{"a": "x\"y", "b": null, "bb": [1, 2], "ccc": {}}"#
        );
    }

    #[test]
    fn igualdad_semantica() {
        assert!(igual(
            &json!({"a": 1, "b": [1.0]}),
            &json!({"b": [1], "a": 1.0})
        ));
        assert!(!igual(&json!({"a": 1}), &json!({"a": 2})));
        assert!(!igual(&json!({"a": 1}), &json!({"a": 1, "b": 1})));
        assert!(!igual(&json!([1]), &json!({"0": 1})));
    }
}
