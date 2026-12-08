//! Permisos del directorio de datos: solo el usuario actual.
//!
//! * **Unix**: lo resuelve `chambapp-core` con modo `0700` (directorio) y `0600` (ficheros).
//!   Aquí [`asegurar_directorio`] no hace nada.
//! * **Windows**: se comprueba la DACL **efectiva** del directorio y, si concede acceso a
//!   alguien más, se **repara** (DACL protegida, sin herencia, solo usuario actual y `SYSTEM`);
//!   si no se puede reparar, el arranque falla con un mensaje claro ([`ErrorPermisos`]).
//!
//! # Decisión sobre `SYSTEM` y administradores
//!
//! Se **aceptan** en una DACL ya existente `SYSTEM`, los administradores locales y las entradas
//! `CREATOR OWNER`/`OWNER RIGHTS`, porque el perfil del usuario (`%APPDATA%`) las trae heredadas
//! y quitarlas rompería copias de seguridad del sistema y herramientas de administración sin
//! mejorar la protección frente a otros usuarios estándar (un administrador puede tomar posesión
//! de todos modos). Cualquier otra entrada de acceso (`Users`, `Everyone`, `Authenticated Users`,
//! otro usuario, grupos...) hace que la DACL se considere insegura. Al **reparar** se escribe una
//! DACL mínima: usuario actual y `SYSTEM`, con herencia hacia el contenido (la base SQLite, sus
//! `-wal`/`-shm` y las instantáneas la heredan).
//!
//! El análisis de la DACL trabaja sobre el texto SDDL y es código seguro y portable
//! ([`analisis`]); solo las llamadas a Win32 tienen `unsafe` (módulo `windows_impl`).

pub mod analisis;
#[cfg(windows)]
// Llamadas Win32 sin equivalente seguro; módulo mínimo y probado. `borrow_as_ptr`: las API de
// `windows` piden `*mut` y la coerción implícita desde `&mut` es la forma idiomática allí.
#[allow(unsafe_code, clippy::borrow_as_ptr)]
mod windows_impl;

use std::path::{Path, PathBuf};

/// Errores al asegurar los permisos.
#[derive(Debug, thiserror::Error)]
pub enum ErrorPermisos {
    /// No se pudo leer o interpretar la DACL.
    #[error("no se pueden comprobar los permisos de {}: {motivo}", .ruta.display())]
    Lectura {
        /// Directorio.
        ruta: PathBuf,
        /// Motivo.
        motivo: String,
    },
    /// La DACL permite acceso a otros y no se pudo reparar.
    #[error(
        "el directorio de datos {} es accesible por otros usuarios ({detalle}) y no se pudo corregir: {motivo}. Elige un directorio dentro de tu perfil o arregla sus permisos",
        .ruta.display()
    )]
    Insegura {
        /// Directorio.
        ruta: PathBuf,
        /// Quién tiene acceso de más.
        detalle: String,
        /// Por qué falló la reparación.
        motivo: String,
    },
}

/// Qué ha hecho [`asegurar_directorio`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Resultado {
    /// Ya era privado (o la plataforma lo resuelve de otro modo).
    YaEraPrivado,
    /// Tenía acceso de más y se ha reparado.
    Reparado,
}

/// Comprueba (y repara si hace falta) que solo el usuario actual accede a `directorio`, que
/// debe existir. En Unix no hace nada.
pub fn asegurar_directorio(directorio: &Path) -> Result<Resultado, ErrorPermisos> {
    #[cfg(windows)]
    {
        windows_impl::asegurar(directorio)
    }
    #[cfg(not(windows))]
    {
        let _ = directorio;
        Ok(Resultado::YaEraPrivado)
    }
}

/// SDDL de la DACL efectiva del directorio (solo Windows; para diagnóstico y pruebas).
#[cfg(windows)]
pub fn leer_sddl(directorio: &Path) -> Result<String, ErrorPermisos> {
    windows_impl::leer_sddl(directorio)
}

/// Fija una DACL a partir de SDDL (solo Windows; **solo para pruebas**).
#[cfg(windows)]
#[doc(hidden)]
pub fn fijar_sddl_para_pruebas(
    directorio: &Path,
    sddl: &str,
    protegida: bool,
) -> Result<(), ErrorPermisos> {
    windows_impl::fijar_sddl(directorio, sddl, protegida)
}

/// SID (texto) del usuario actual (solo Windows).
#[cfg(windows)]
pub fn sid_usuario_actual() -> Result<String, ErrorPermisos> {
    windows_impl::sid_usuario_actual()
}
