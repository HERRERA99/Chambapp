//! `chambapp-core`: el núcleo de datos de Chambapp escritorio.
//!
//! Contendrá la base SQLite, las migraciones, los repositorios, los validadores y
//! las RPC (PLAN-16, sección "Núcleo"). En el hito 1 solo existe [`datos`], que
//! garantiza un único proceso dueño de cada directorio de datos.

pub mod datos;
