//! Propiedades: solapes de partes (EXCLUDE) frente a un modelo simple.
#![allow(
    missing_docs,
    clippy::many_single_char_names,
    clippy::unreadable_literal,
    clippy::needless_pass_by_value
)]

mod comun;

use comun::*;
use proptest::prelude::*;
use serde_json::json;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(24))]

    /// Un parte se acepta si y solo si su intervalo `[ini, fin)` no solapa con ninguno aceptado.
    #[test]
    fn solapes_como_el_modelo(intervalos in proptest::collection::vec((0i64..200, 1i64..30), 1..12)) {
        let b = banco();
        con(&b, json!({
            "proyectos": [proyecto(1, "A", json!({}))],
            "tareas": [tarea(10, 1, "T", json!({}))],
        }));
        let base = 1_780_000_000i64; // 2026-05-28, anterior al reloj fijo
        let mut aceptados: Vec<(i64, i64)> = Vec::new();
        for (ini, dur) in intervalos {
            let (i, f) = (base + ini * 60, base + (ini + dur) * 60);
            let esperado = aceptados.iter().all(|&(a, c)| f <= a || c <= i);
            let ts = |s: i64| chrono_iso(s);
            let r = operar(&b, "crear_parte", json!({"tarea_id": uuid(10), "inicio_en": ts(i), "fin_en": ts(f)}));
            if esperado {
                prop_assert_eq!(r.estado, 200, "{}", r.json);
                aceptados.push((i, f));
            } else {
                prop_assert_eq!(r.estado, 400);
                prop_assert_eq!(&r.json["code"], "23P01");
            }
        }
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(24))]

    /// Un fichaje (`crear_fichaje`) se acepta si y solo si no solapa con ninguno aceptado.
    #[test]
    fn solapes_de_fichajes_como_el_modelo(intervalos in proptest::collection::vec((0i64..200, 1i64..30), 1..12)) {
        let b = banco();
        con(&b, json!({}));
        let base = 1_780_000_000i64;
        let mut aceptados: Vec<(i64, i64)> = Vec::new();
        for (n, (ini, dur)) in intervalos.into_iter().enumerate() {
            let (i, f) = (base + ini * 60, base + (ini + dur) * 60);
            let esperado = aceptados.iter().all(|&(a, c)| f <= a || c <= i);
            let r = operar(&b, "crear_fichaje", json!({
                "id": uuid(100 + n as u64), "inicio_en": chrono_iso(i), "fin_en": chrono_iso(f)}));
            if esperado {
                prop_assert_eq!(r.estado, 200, "{}", r.json);
                aceptados.push((i, f));
            } else {
                prop_assert_eq!(r.estado, 400);
                prop_assert_eq!(&r.json["code"], "23P01");
            }
        }
    }

    /// Un descanso se acepta si y solo si no solapa con ninguno aceptado (`DESCANSOS_SOLAPADOS`).
    #[test]
    fn solapes_de_descansos_como_el_modelo(intervalos in proptest::collection::vec((0i64..200, 1i64..30), 1..12)) {
        let b = banco();
        con(&b, json!({}));
        let base = 1_780_000_000i64;
        let mut aceptados: Vec<(i64, i64)> = Vec::new();
        for (n, (ini, dur)) in intervalos.into_iter().enumerate() {
            let (i, f) = (base + ini * 60, base + (ini + dur) * 60);
            let esperado = aceptados.iter().all(|&(a, c)| f <= a || c <= i);
            let r = descansos(&b, "guardar_descanso", json!({
                "id": uuid(100 + n as u64), "inicio_en": chrono_iso(i), "fin_en": chrono_iso(f)}));
            if esperado {
                prop_assert_eq!(r.estado, 200, "{}", r.json);
                aceptados.push((i, f));
            } else {
                prop_assert_eq!(r.estado, 400);
                prop_assert_eq!(&r.json["message"], "DESCANSOS_SOLAPADOS");
            }
        }
    }
}

fn chrono_iso(segundos: i64) -> String {
    let dias = segundos.div_euclid(86_400);
    let resto = segundos.rem_euclid(86_400);
    // Días desde 1970-01-01 a fecha civil (algoritmo de Hinnant).
    let z = dias + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        resto / 3600,
        resto % 3600 / 60,
        resto % 60
    )
}
