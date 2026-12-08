//! Validadores de los "triggers" y funciones de comprobación del anexo §8.
//!
//! * [`fila`]: `validar_fila` (BEFORE INSERT/UPDATE de perfiles, proyectos, tareas, jornadas y
//!   partes) y `validar_fichaje` (fichajes).
//! * [`arbol`]: `validar_arbol` (diferido, antes del commit).
//! * [`configuracion`]: `validar_configuracion` (diferido) y `validar_dia_nuevo`.
//! * [`odoo_url`]: `odoo_url_valida` y el formato `tareas_odoo_id_formato`.
//! * [`cifrado`]: formatos del sobre cifrado, la sal y los uuid de `p_datos` (regex del SQL).
//! * [`enlaces`]: `notas_cifrado_obligatorio` y `enlace_propio` (notas y credenciales).
//! * [`zona`]: zonas horarias (`pg_timezone_names`), fechas locales y lunes ISO con `chrono-tz`.

pub mod arbol;
pub mod cifrado;
pub mod configuracion;
pub mod enlaces;
pub mod fila;
pub mod odoo_url;
pub mod zona;
