//! Reloj y generador de identificadores inyectables.
//!
//! Postgres ponía `clock_timestamp()` y `gen_random_uuid()` en los `DEFAULT`; en SQLite los
//! pone el núcleo a través de estos dos rasgos, de modo que las pruebas pueden fijar la hora y
//! los identificadores (y las escrituras de los hitos siguientes son deterministas).

use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use uuid::Uuid;

/// Fuente de tiempo: microsegundos desde la época UTC (el formato de almacenamiento).
pub trait Reloj: Send + Sync {
    /// Instante actual en microsegundos UTC.
    fn ahora_micros(&self) -> i64;
}

/// Reloj del sistema.
#[derive(Debug, Default, Clone, Copy)]
pub struct RelojSistema;

impl Reloj for RelojSistema {
    /// Estrictamente creciente en todo el proceso: como `clock_timestamp()` de Postgres, dos
    /// lecturas nunca devuelven el mismo microsegundo aunque el reloj del sistema sea grueso
    /// (Windows), y así `creado_en` / `actualizado_en` de operaciones seguidas siempre difieren.
    fn ahora_micros(&self) -> i64 {
        static ULTIMO: AtomicI64 = AtomicI64::new(0);
        let real = chrono::Utc::now().timestamp_micros();
        let mut previo = ULTIMO.load(Ordering::SeqCst);
        loop {
            let nuevo = real.max(previo + 1);
            match ULTIMO.compare_exchange(previo, nuevo, Ordering::SeqCst, Ordering::SeqCst) {
                Ok(_) => return nuevo,
                Err(p) => previo = p,
            }
        }
    }
}

/// Reloj controlado a mano, para pruebas.
#[derive(Debug)]
pub struct RelojFijo(AtomicI64);

impl RelojFijo {
    /// Crea un reloj parado en `micros`.
    #[must_use]
    pub fn nuevo(micros: i64) -> Self {
        Self(AtomicI64::new(micros))
    }

    /// Fija la hora.
    pub fn fijar(&self, micros: i64) {
        self.0.store(micros, Ordering::SeqCst);
    }

    /// Avanza la hora.
    pub fn avanzar(&self, micros: i64) {
        self.0.fetch_add(micros, Ordering::SeqCst);
    }
}

impl Reloj for RelojFijo {
    fn ahora_micros(&self) -> i64 {
        self.0.load(Ordering::SeqCst)
    }
}

/// Fuente de identificadores uuid.
pub trait GeneradorId: Send + Sync {
    /// Un identificador nuevo.
    fn nuevo(&self) -> Uuid;
}

/// Uuid v4 aleatorios (`gen_random_uuid()`).
#[derive(Debug, Default, Clone, Copy)]
pub struct GeneradorAleatorio;

impl GeneradorId for GeneradorAleatorio {
    fn nuevo(&self) -> Uuid {
        Uuid::new_v4()
    }
}

/// Identificadores predecibles (`00000000-0000-4000-8000-00000000000N`), para pruebas.
#[derive(Debug)]
pub struct GeneradorSecuencial(AtomicU64);

impl GeneradorSecuencial {
    /// El primer identificador generado lleva el número `desde`.
    #[must_use]
    pub fn desde(desde: u64) -> Self {
        Self(AtomicU64::new(desde))
    }
}

impl GeneradorId for GeneradorSecuencial {
    fn nuevo(&self) -> Uuid {
        let n = self.0.fetch_add(1, Ordering::SeqCst);
        Uuid::from_u128(0x0000_0000_0000_4000_8000_0000_0000_0000 | u128::from(n))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reloj_fijo_se_controla() {
        let r = RelojFijo::nuevo(10);
        assert_eq!(r.ahora_micros(), 10);
        r.avanzar(5);
        assert_eq!(r.ahora_micros(), 15);
        r.fijar(1);
        assert_eq!(r.ahora_micros(), 1);
    }

    #[test]
    fn generador_secuencial_es_determinista() {
        let g = GeneradorSecuencial::desde(2);
        assert_eq!(
            g.nuevo().to_string(),
            "00000000-0000-4000-8000-000000000002"
        );
        assert_eq!(
            g.nuevo().to_string(),
            "00000000-0000-4000-8000-000000000003"
        );
    }

    #[test]
    fn reloj_sistema_avanza() {
        assert!(RelojSistema.ahora_micros() > 1_700_000_000_000_000);
    }
}
