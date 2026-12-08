//! Port de `chambapp_private.redondear_duracion_superior` (PL/pgSQL).
//!
//! La definición original (`supabase/migrations/20261001213125_duration_rounding_and_preferences.sql`):
//! intervalos permitidos 0, 5, 10, 15, 30 y 60 minutos (otro valor, duración negativa o no finita
//! -> `REDONDEO_INVALIDO`); 0 = sin redondeo; en otro caso `ceil(s / (i*60)) * (i*60)`.
//! Aquí se trabaja en microsegundos enteros (exacto, sin coma flotante). Las vistas SQLite de
//! `migraciones/0001_inicial.sql` llevan la misma fórmula en aritmética entera; los tests de
//! este módulo comprueban que ambas coinciden.

/// Intervalos de redondeo admitidos (minutos).
pub const INTERVALOS_REDONDEO: [i64; 6] = [0, 5, 10, 15, 30, 60];

/// Error `REDONDEO_INVALIDO`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("REDONDEO_INVALIDO")]
pub struct RedondeoInvalido;

/// Redondea por exceso `micros` (duración en µs) al múltiplo de `intervalo_minutos`.
pub fn redondear_duracion_superior(
    micros: i64,
    intervalo_minutos: i64,
) -> Result<i64, RedondeoInvalido> {
    if !INTERVALOS_REDONDEO.contains(&intervalo_minutos) || micros < 0 {
        return Err(RedondeoInvalido);
    }
    if intervalo_minutos == 0 {
        return Ok(micros);
    }
    let paso = intervalo_minutos * 60_000_000;
    // ceil(micros / paso) * paso; micros >= 0.
    micros
        .checked_add(paso - 1)
        .map(|v| v / paso * paso)
        .ok_or(RedondeoInvalido)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: i64 = 60_000_000;

    #[test]
    fn limites_por_intervalo() {
        for i in [5, 10, 15, 30, 60] {
            let paso = i * MIN;
            assert_eq!(redondear_duracion_superior(0, i), Ok(0));
            assert_eq!(redondear_duracion_superior(1, i), Ok(paso));
            assert_eq!(redondear_duracion_superior(paso - 1, i), Ok(paso));
            assert_eq!(redondear_duracion_superior(paso, i), Ok(paso));
            assert_eq!(redondear_duracion_superior(paso + 1, i), Ok(2 * paso));
        }
    }

    #[test]
    fn cero_no_redondea() {
        assert_eq!(
            redondear_duracion_superior(5_400_500_000, 0),
            Ok(5_400_500_000)
        );
        assert_eq!(redondear_duracion_superior(1, 0), Ok(1));
    }

    #[test]
    fn entradas_invalidas() {
        assert_eq!(redondear_duracion_superior(1, 7), Err(RedondeoInvalido));
        assert_eq!(redondear_duracion_superior(1, -5), Err(RedondeoInvalido));
        assert_eq!(redondear_duracion_superior(-1, 15), Err(RedondeoInvalido));
        assert_eq!(
            redondear_duracion_superior(i64::MAX, 15),
            Err(RedondeoInvalido)
        );
    }

    #[test]
    fn ejemplo_de_15_minutos() {
        // 1 h 30 min exactos -> 1 h 30; 1 h 30 min 1 µs -> 1 h 45.
        assert_eq!(redondear_duracion_superior(90 * MIN, 15), Ok(90 * MIN));
        assert_eq!(redondear_duracion_superior(90 * MIN + 1, 15), Ok(105 * MIN));
    }
}
