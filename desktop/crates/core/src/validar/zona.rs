//! Zonas horarias y calendario con `chrono-tz` (anexo §4: `at time zone`, `isodow`).

use chrono::{DateTime, Datelike, Duration, NaiveDate, Utc};
use chrono_tz::Tz;

/// `name in pg_timezone_names`: nombre IANA exacto (distingue mayúsculas, como Postgres).
#[must_use]
pub fn zona_valida(nombre: &str) -> bool {
    nombre.parse::<Tz>().is_ok()
}

/// `(instante at time zone zona)::date` como `AAAA-MM-DD`. `None` si la zona o el instante no
/// son válidos.
#[must_use]
pub fn fecha_local(micros: i64, zona: &str) -> Option<String> {
    let tz: Tz = zona.parse().ok()?;
    let utc = DateTime::<Utc>::from_timestamp_micros(micros)?;
    Some(
        utc.with_timezone(&tz)
            .date_naive()
            .format("%Y-%m-%d")
            .to_string(),
    )
}

/// `extract(isodow from fecha)`: lunes = 1 ... domingo = 7.
#[must_use]
pub fn dia_iso(fecha: &str) -> Option<i64> {
    let f = NaiveDate::parse_from_str(fecha, "%Y-%m-%d").ok()?;
    Some(i64::from(f.weekday().number_from_monday()))
}

/// `fecha + dias` (puede ser negativo).
#[must_use]
pub fn sumar_dias(fecha: &str, dias: i64) -> Option<String> {
    let f = NaiveDate::parse_from_str(fecha, "%Y-%m-%d").ok()?;
    let r = f.checked_add_signed(Duration::days(dias))?;
    Some(r.format("%Y-%m-%d").to_string())
}

/// Lunes de la semana ISO de `fecha` (`fecha - (isodow - 1)`).
#[must_use]
pub fn lunes_de(fecha: &str) -> Option<String> {
    sumar_dias(fecha, -(dia_iso(fecha)? - 1))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tiempo::parsear_timestamptz;

    #[test]
    fn zonas() {
        assert!(zona_valida("Europe/Madrid"));
        assert!(zona_valida("UTC"));
        assert!(!zona_valida("europe/madrid"));
        assert!(!zona_valida("Marte/Olimpo"));
        assert!(!zona_valida(""));
    }

    #[test]
    fn fecha_local_cruza_medianoche_y_verano() {
        // 2026-06-01T22:30Z es ya 2 de junio en Madrid (UTC+2) y aún 1 de junio en Nueva York.
        let m = parsear_timestamptz("2026-06-01T22:30:00Z").unwrap();
        assert_eq!(fecha_local(m, "Europe/Madrid").unwrap(), "2026-06-02");
        assert_eq!(fecha_local(m, "America/New_York").unwrap(), "2026-06-01");
        assert_eq!(fecha_local(m, "UTC").unwrap(), "2026-06-01");
        // Invierno: 23:30Z son las 00:30 del día siguiente en Madrid (UTC+1).
        let w = parsear_timestamptz("2026-01-10T23:30:00Z").unwrap();
        assert_eq!(fecha_local(w, "Europe/Madrid").unwrap(), "2026-01-11");
        assert_eq!(fecha_local(w, "No/Existe"), None);
    }

    #[test]
    fn calendario_iso() {
        assert_eq!(dia_iso("2026-06-01"), Some(1));
        assert_eq!(dia_iso("2026-06-07"), Some(7));
        assert_eq!(lunes_de("2026-06-03").as_deref(), Some("2026-06-01"));
        assert_eq!(lunes_de("2026-06-01").as_deref(), Some("2026-06-01"));
        assert_eq!(lunes_de("2026-06-07").as_deref(), Some("2026-06-01"));
        assert_eq!(sumar_dias("2026-06-30", 1).as_deref(), Some("2026-07-01"));
        assert_eq!(sumar_dias("2026-01-01", -1).as_deref(), Some("2025-12-31"));
    }
}
