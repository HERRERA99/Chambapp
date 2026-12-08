//! Origen de los ficheros estáticos (`dist/` de la web local).

use std::fs;
use std::path::PathBuf;

/// Fuente de ficheros estáticos, indexados por ruta relativa con `/`
/// (por ejemplo `assets/app.js`). Las rutas llegan ya normalizadas.
///
/// `leer` puede bloquear brevemente (lectura de disco en modo desarrollo).
pub trait Estaticos: Send + Sync + 'static {
    /// Contenido del fichero, o `None` si no existe o no es un fichero.
    fn leer(&self, ruta: &str) -> Option<Vec<u8>>;
}

/// Sirve los estáticos desde una carpeta del disco (`--dist` en desarrollo).
#[derive(Debug, Clone)]
pub struct DirEstaticos {
    raiz: PathBuf,
}

impl DirEstaticos {
    /// Crea la fuente sobre `raiz` (normalmente el `dist/` del repositorio).
    #[must_use]
    pub fn new(raiz: impl Into<PathBuf>) -> Self {
        Self { raiz: raiz.into() }
    }
}

impl Estaticos for DirEstaticos {
    fn leer(&self, ruta: &str) -> Option<Vec<u8>> {
        let mut destino = self.raiz.clone();
        for segmento in ruta.split('/') {
            // Defensa en profundidad: la ruta ya viene normalizada (sin `..`).
            if segmento.is_empty()
                || segmento == "."
                || segmento == ".."
                || segmento.contains(['\\', ':'])
            {
                return None;
            }
            destino.push(segmento);
        }
        if ruta.is_empty() || !destino.is_file() {
            return None;
        }
        fs::read(destino).ok()
    }
}

#[cfg(feature = "incrustar")]
mod incrustados {
    use super::Estaticos;

    #[derive(rust_embed::RustEmbed)]
    #[folder = "../../../dist"]
    struct Dist;

    /// `dist/` incrustado en el binario en tiempo de compilación.
    #[derive(Debug, Default, Clone, Copy)]
    pub struct Incrustados;

    impl Estaticos for Incrustados {
        fn leer(&self, ruta: &str) -> Option<Vec<u8>> {
            Dist::get(ruta).map(|f| f.data.into_owned())
        }
    }
}

#[cfg(feature = "incrustar")]
pub use incrustados::Incrustados;
