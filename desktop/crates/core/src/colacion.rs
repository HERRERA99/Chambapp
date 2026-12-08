//! Colación de texto aproximada a la de Postgres (`en_US.utf8`) para `ORDER BY`.
//!
//! La imagen Docker de Postgres ordena el texto con la colación de la localización del sistema
//! (sin distinguir mayúsculas ni acentos en el primer nivel); SQLite compara por bytes. Esta
//! colación reproduce lo que importa para los listados (nombres de proyectos y tareas):
//! compara sin mayúsculas ni acentos y, solo si empatan, desempata por acento y luego pone la
//! minúscula antes que la mayúscula (como glibc). No pretende ser ICU completo.

use std::cmp::Ordering;

/// Nombre con el que se registra en cada conexión.
pub const NOMBRE_COLACION: &str = "chambapp_pg";

fn base(c: char) -> char {
    match c {
        'á' | 'à' | 'ä' | 'â' | 'ã' | 'å' => 'a',
        'é' | 'è' | 'ë' | 'ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
        'ú' | 'ù' | 'ü' | 'û' => 'u',
        'ñ' => 'n',
        'ç' => 'c',
        otro => otro,
    }
}

fn minuscula(c: char) -> char {
    c.to_lowercase().next().unwrap_or(c)
}

/// Compara dos textos con la colación aproximada.
#[must_use]
pub fn comparar(a: &str, b: &str) -> Ordering {
    let primario = |s: &str| s.chars().map(|c| base(minuscula(c))).collect::<Vec<_>>();
    primario(a)
        .cmp(&primario(b))
        // Secundario: acentos (sin acento antes).
        .then_with(|| {
            let sec = |s: &str| s.chars().map(minuscula).collect::<Vec<_>>();
            sec(a).cmp(&sec(b))
        })
        // Terciario: minúscula antes que mayúscula.
        .then_with(|| b.cmp(a))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignora_mayusculas_y_acentos_en_el_primer_nivel() {
        let mut v = vec!["beta", "Alfa", "álamo", "Zeta", "alfa", "Beta"];
        v.sort_by(|a, b| comparar(a, b));
        assert_eq!(v, ["álamo", "alfa", "Alfa", "beta", "Beta", "Zeta"]);
    }
}
