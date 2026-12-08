//! RPC públicas: una función por RPC de PostgREST, con la firma `p_accion` / `p_datos` -> JSON.
//!
//! Hito 5: [`boveda`], [`notas`] (con `notas_tarea`) y [`credenciales`].
//!
//! Hito 3: [`operar`] (`chambapp_operar`) con las acciones de `chambapp_private.operar_legacy` y
//! `crear_tarea` / `editar_tarea` de `chambapp_private.operar`. Los submódulos siguen la
//! estructura del plan: `perfil`, `proyectos`, `tareas`, `semana`, `partes` y `cronometro`
//! (más `eliminar`, las tres bajas con cascada).

pub mod args;
pub mod boveda;
pub mod calendario;
pub mod credenciales;
mod cronometro;
pub mod descansos;
mod eliminar;
pub mod error;
mod fichajes;
pub mod imputaciones;
pub mod notas;
pub mod operar;
mod partes;
mod perfil;
mod proyectos;
mod semana;
mod tareas;

pub use error::ErrorRpc;
