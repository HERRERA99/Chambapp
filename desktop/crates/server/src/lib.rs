//! `chambapp-server`: el servidor HTTP local de Chambapp escritorio.
//!
//! Sustituye al contenedor `web` de la edición Docker (nginx + `dist/`) y
//! reproduce **cada regla de `docker/web/default.conf.template`**:
//!
//! - `Host` solo `127.0.0.1:<puerto>` o `localhost:<puerto>` (403 si no);
//! - `Origin` por ruta: en `/rest/v1/` vacío, la propia app o la extensión de
//!   Chambapp; en `/mcp` ningún origen web ni de extensión;
//! - las mismas cabeceras de seguridad y la misma CSP literal, sin CORS;
//! - límite de cuerpo de 64 MiB;
//! - caché de `/assets/` de un año; `index.html` y el resto sin caché;
//! - respaldo a `index.html` (SPA) y `/downloads/` con sus tipos propios.
//!
//! Escucha **solo** en `127.0.0.1` ([`enlazar`] y [`servir`] lo imponen). En este
//! hito `/rest/v1/*` y `/mcp` responden 503: el núcleo y el MCP llegan después.
//!
//! Los estáticos salen de [`estaticos::Estaticos`]: una carpeta en desarrollo
//! ([`estaticos::DirEstaticos`]) o `dist/` incrustado con la feature `incrustar`.

mod app;
pub mod config;
pub mod emisor;
pub mod estaticos;
pub mod reglas;

pub use app::{ConfigServidor, ErrorServidor, construir_router, enlazar, servir};
pub use emisor::EmisorRecordatorios;
