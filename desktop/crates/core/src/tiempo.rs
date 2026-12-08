//! Conversión entre los formatos de Postgres/PostgREST y los de almacenamiento (anexo §4).

use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};

/// `timestamptz` en microsegundos UTC -> `2026-12-08T09:15:00.123456+00:00`.
///
/// La fracción no lleva ceros a la derecha y desaparece si es 0 (como PostgREST con zona de
/// sesión UTC). `None` si el instante no es representable (años fuera de 0001-9999).
#[must_use]
pub fn formatear_timestamptz(micros: i64) -> Option<String> {
    let dt = DateTime::<Utc>::from_timestamp_micros(micros)?;
    if !(1..=9999).contains(&dt.format("%Y").to_string().parse::<i32>().ok()?) {
        return None;
    }
    let base = dt.format("%Y-%m-%dT%H:%M:%S").to_string();
    let fraccion = micros.rem_euclid(1_000_000);
    if fraccion == 0 {
        return Some(format!("{base}+00:00"));
    }
    let digitos = format!("{fraccion:06}");
    Some(format!("{base}.{}+00:00", digitos.trim_end_matches('0')))
}

/// Interpreta un `timestamptz` de texto (RFC 3339 y variantes de Postgres) y lo devuelve en
/// microsegundos UTC. Sin zona explícita se toma UTC (zona de sesión de PostgREST).
#[must_use]
pub fn parsear_timestamptz(texto: &str) -> Option<i64> {
    let t = texto.trim();
    if t.len() < 10 || !t.is_char_boundary(10) {
        return None;
    }
    let mut norm = t.replacen(' ', "T", 1);
    // `+02` -> `+02:00`; `+0200` -> `+02:00`.
    if let Some(pos) = norm.rfind(['+', '-']).filter(|&p| p > 10) {
        let (cuerpo, zona) = norm.split_at(pos);
        let zona_norm = match zona.len() {
            3 => format!("{zona}:00"),
            5 if !zona.contains(':') => format!("{}:{}", &zona[..3], &zona[3..]),
            _ => zona.to_owned(),
        };
        norm = format!("{cuerpo}{zona_norm}");
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(&norm) {
        return micros_redondeados(&dt.with_timezone(&Utc));
    }
    if let Ok(n) = NaiveDateTime::parse_from_str(&norm, "%Y-%m-%dT%H:%M:%S%.f") {
        return micros_redondeados(&n.and_utc());
    }
    let n = NaiveDate::parse_from_str(&norm, "%Y-%m-%d").ok()?;
    Some(n.and_hms_opt(0, 0, 0)?.and_utc().timestamp_micros())
}

fn micros_redondeados(dt: &DateTime<Utc>) -> Option<i64> {
    let nanos = i64::from(dt.timestamp_subsec_nanos());
    let extra = i64::from(nanos % 1000 >= 500);
    dt.timestamp()
        .checked_mul(1_000_000)?
        .checked_add(nanos / 1000 + extra)
}

/// Normaliza una fecha `AAAA-MM-DD` (devuelve `None` si no es una fecha real).
#[must_use]
pub fn normalizar_fecha(texto: &str) -> Option<String> {
    let f = NaiveDate::parse_from_str(texto.trim(), "%Y-%m-%d").ok()?;
    Some(f.format("%Y-%m-%d").to_string())
}

/// Normaliza un uuid a minúsculas con guiones.
#[must_use]
pub fn normalizar_uuid(texto: &str) -> Option<String> {
    uuid::Uuid::parse_str(texto.trim())
        .ok()
        .map(|u| u.hyphenated().to_string())
}

/// Microsegundos (`numeric` de duración) -> número JSON en segundos, sin ceros finales
/// (`5400500000` -> `5400.5`; `3600000000` -> `3600`).
#[must_use]
pub fn micros_a_numero(micros: i64) -> String {
    let signo = if micros < 0 { "-" } else { "" };
    let abs = micros.unsigned_abs();
    let (entero, fraccion) = (abs / 1_000_000, abs % 1_000_000);
    if fraccion == 0 {
        return format!("{signo}{entero}");
    }
    let f = format!("{fraccion:06}");
    format!("{signo}{entero}.{}", f.trim_end_matches('0'))
}

/// Número decimal en segundos (`3600`, `0.5`, `-12.250`) -> microsegundos. `None` si no es un
/// `numeric` válido o tiene más de 6 decimales significativos.
#[must_use]
pub fn numero_a_micros(texto: &str) -> Option<i64> {
    let t = texto.trim();
    let (neg, resto) = t.strip_prefix('-').map_or((false, t), |r| (true, r));
    let resto = resto.strip_prefix('+').unwrap_or(resto);
    let (ent, frac) = resto.split_once('.').unwrap_or((resto, ""));
    if (ent.is_empty() && frac.is_empty())
        || !ent.bytes().all(|b| b.is_ascii_digit())
        || !frac.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let frac = frac.trim_end_matches('0');
    if frac.len() > 6 {
        return None;
    }
    let ent: i64 = if ent.is_empty() { 0 } else { ent.parse().ok()? };
    let frac_micros: i64 = if frac.is_empty() {
        0
    } else {
        format!("{frac:0<6}").parse().ok()?
    };
    let v = ent.checked_mul(1_000_000)?.checked_add(frac_micros)?;
    Some(if neg { -v } else { v })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formatea_sin_ceros_finales_y_sin_fraccion_si_es_cero() {
        let base = parsear_timestamptz("2026-12-08T09:15:00+00:00").unwrap();
        assert_eq!(
            formatear_timestamptz(base).unwrap(),
            "2026-12-08T09:15:00+00:00"
        );
        assert_eq!(
            formatear_timestamptz(base + 123_456).unwrap(),
            "2026-12-08T09:15:00.123456+00:00"
        );
        assert_eq!(
            formatear_timestamptz(base + 500_000).unwrap(),
            "2026-12-08T09:15:00.5+00:00"
        );
        assert_eq!(
            formatear_timestamptz(base + 1).unwrap(),
            "2026-12-08T09:15:00.000001+00:00"
        );
        assert_eq!(
            formatear_timestamptz(base + 120_000).unwrap(),
            "2026-12-08T09:15:00.12+00:00"
        );
    }

    #[test]
    fn instantes_anteriores_a_la_epoca() {
        assert_eq!(
            formatear_timestamptz(-1).unwrap(),
            "1969-12-31T23:59:59.999999+00:00"
        );
    }

    #[test]
    fn parsea_variantes() {
        let esperado = parsear_timestamptz("2026-06-01T08:00:00+00:00").unwrap();
        assert_eq!(
            parsear_timestamptz("2026-06-01T10:00:00+02:00"),
            Some(esperado)
        );
        assert_eq!(
            parsear_timestamptz("2026-06-01T10:00:00+02"),
            Some(esperado)
        );
        assert_eq!(
            parsear_timestamptz("2026-06-01T10:00:00+0200"),
            Some(esperado)
        );
        assert_eq!(parsear_timestamptz("2026-06-01 08:00:00Z"), Some(esperado));
        assert_eq!(parsear_timestamptz("2026-06-01T08:00:00"), Some(esperado));
        assert_eq!(
            parsear_timestamptz("2026-06-01T08:00:00.000+00:00"),
            Some(esperado)
        );
        assert_eq!(
            parsear_timestamptz("2026-06-01T08:00:00.5+00:00"),
            Some(esperado + 500_000)
        );
        assert_eq!(
            parsear_timestamptz("2026-06-01"),
            Some(esperado - 8 * 3_600_000_000)
        );
        assert_eq!(parsear_timestamptz("ayer"), None);
        assert_eq!(parsear_timestamptz("é"), None);
    }

    #[test]
    fn fechas_y_uuids() {
        assert_eq!(normalizar_fecha("2026-02-30"), None);
        assert_eq!(
            normalizar_fecha("2026-02-28").as_deref(),
            Some("2026-02-28")
        );
        assert_eq!(
            normalizar_uuid("A0000000-0000-4000-8000-000000000001").as_deref(),
            Some("a0000000-0000-4000-8000-000000000001")
        );
        assert_eq!(normalizar_uuid("no-es-un-uuid"), None);
    }

    #[test]
    fn numeric_de_duracion() {
        assert_eq!(micros_a_numero(3_600_000_000), "3600");
        assert_eq!(micros_a_numero(5_400_500_000), "5400.5");
        assert_eq!(micros_a_numero(-900_000_000), "-900");
        assert_eq!(micros_a_numero(-1), "-0.000001");
        assert_eq!(numero_a_micros("3600"), Some(3_600_000_000));
        assert_eq!(numero_a_micros("0.5"), Some(500_000));
        assert_eq!(numero_a_micros("-12.250"), Some(-12_250_000));
        assert_eq!(numero_a_micros("1.0000001"), None);
        assert_eq!(numero_a_micros("x"), None);
        assert_eq!(numero_a_micros(""), None);
    }
}
