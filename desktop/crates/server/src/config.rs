//! Lectura de `config.toml` (`puerto = 47800`) y directorios de la app.

use std::fs;
use std::io;
use std::path::Path;

use anyhow::{Context, Result};
use directories::ProjectDirs;
use serde::Deserialize;

/// Nombre del fichero de configuración dentro del directorio de configuración.
pub const NOMBRE_CONFIG: &str = "config.toml";

#[derive(Debug, Deserialize)]
struct Config {
    puerto: Option<u16>,
}

/// Directorios estándar de la app (`None` si el sistema no tiene directorio personal).
#[must_use]
pub fn directorios_app() -> Option<ProjectDirs> {
    ProjectDirs::from("", "", "Chambapp")
}

/// Puerto de `config.toml` en `dir_config`, si el fichero existe y lo define.
pub fn puerto_configurado(dir_config: Option<&Path>) -> Result<Option<u16>> {
    let Some(dir) = dir_config else {
        return Ok(None);
    };
    let ruta = dir.join(NOMBRE_CONFIG);
    let texto = match fs::read_to_string(&ruta) {
        Ok(t) => t,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e).with_context(|| format!("no se puede leer {}", ruta.display())),
    };
    let config: Config = toml::from_str(&texto)
        .with_context(|| format!("{} no es un TOML válido", ruta.display()))?;
    Ok(config.puerto)
}

/// Guarda `puerto` en `config.toml` (lo crea si hace falta) conservando las demás claves.
/// Lo usa la app cuando la persona elige otro puerto porque el configurado estaba ocupado.
pub fn guardar_puerto(dir_config: &Path, puerto: u16) -> Result<()> {
    fs::create_dir_all(dir_config)
        .with_context(|| format!("no se puede crear {}", dir_config.display()))?;
    let ruta = dir_config.join(NOMBRE_CONFIG);
    let mut tabla: toml::Table = match fs::read_to_string(&ruta) {
        Ok(t) => toml::from_str(&t)
            .with_context(|| format!("{} no es un TOML válido", ruta.display()))?,
        Err(e) if e.kind() == io::ErrorKind::NotFound => toml::Table::new(),
        Err(e) => return Err(e).with_context(|| format!("no se puede leer {}", ruta.display())),
    };
    tabla.insert("puerto".to_owned(), toml::Value::Integer(i64::from(puerto)));
    fs::write(&ruta, toml::to_string(&tabla)?)
        .with_context(|| format!("no se puede escribir {}", ruta.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sin_fichero_no_hay_puerto() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(puerto_configurado(Some(tmp.path())).unwrap(), None);
        assert_eq!(puerto_configurado(None).unwrap(), None);
    }

    #[test]
    fn lee_el_puerto() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join(NOMBRE_CONFIG), "puerto = 48123\n").unwrap();
        assert_eq!(puerto_configurado(Some(tmp.path())).unwrap(), Some(48123));
    }

    #[test]
    fn config_sin_puerto_y_config_invalida() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join(NOMBRE_CONFIG), "otra = 1\n").unwrap();
        assert_eq!(puerto_configurado(Some(tmp.path())).unwrap(), None);
        fs::write(tmp.path().join(NOMBRE_CONFIG), "puerto = \"x\"\n").unwrap();
        assert!(puerto_configurado(Some(tmp.path())).is_err());
    }

    #[test]
    fn guardar_puerto_crea_y_conserva_otras_claves() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("nuevo");
        guardar_puerto(&dir, 48000).unwrap();
        assert_eq!(puerto_configurado(Some(&dir)).unwrap(), Some(48000));
        fs::write(
            dir.join(NOMBRE_CONFIG),
            "otra = \"x\"
puerto = 1
",
        )
        .unwrap();
        guardar_puerto(&dir, 48001).unwrap();
        assert_eq!(puerto_configurado(Some(&dir)).unwrap(), Some(48001));
        assert!(
            fs::read_to_string(dir.join(NOMBRE_CONFIG))
                .unwrap()
                .contains("otra = \"x\"")
        );
    }
}
