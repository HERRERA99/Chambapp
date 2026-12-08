//! `chambapp-core`: el núcleo de datos de Chambapp escritorio.
//!
//! Contiene la base SQLite, las migraciones y (en hitos siguientes) los repositorios, los
//! validadores y las RPC (PLAN-16, sección "Núcleo"). Hasta ahora:
//!
//! * [`datos`]: directorio de datos privado con cerrojo de propietario único.
//! * [`migrar`] y `migraciones/0001_inicial.sql`: esquema SQLite y migraciones con instantánea.
//! * [`conexion`]: escritor único, lectores, `RwLock` de instalación, reloj e ids inyectables
//!   ([`reloj`]).
//! * [`instalacion`]: instalación y perfil por defecto de una base nueva.
//! * [`catalogo`]: relaciones y tipos expuestos por REST.
//! * [`tiempo`], [`redondeo`], [`colacion`]: formatos de Postgres, redondeo y orden de texto.

pub mod catalogo;
pub mod colacion;
pub mod conexion;
pub mod datos;
pub mod error;
#[cfg(feature = "fixtures")]
pub mod fixture;
pub mod instalacion;
pub mod migrar;
pub mod redondeo;
pub mod reloj;
pub mod tiempo;

pub use conexion::BaseDatos;
pub use error::ErrorBase;
