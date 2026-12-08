//! Marco de escritura (PLAN-16, "Núcleo"): la base de todas las escrituras de los hitos 3 a 6.
//!
//! Orden, idéntico al de Docker (cerrojo -> lectura de generación -> escritura):
//!
//! 1. cerrojo de instalación **compartido** (`RwLock`; las restauraciones lo toman exclusivo);
//! 2. reserva del escritor único (`Mutex`);
//! 3. `BEGIN IMMEDIATE`;
//! 4. lectura y comparación de la generación (`X-Chambapp-Generacion`) **dentro** de la
//!    transacción -> `PT409 GENERACION_CAMBIADA` (409);
//! 5. cuerpo de la RPC (repositorios);
//! 6. validaciones diferidas (`validar_arbol`, `validar_configuracion`);
//! 7. `COMMIT` duradero (`synchronous=FULL`);
//! 8. solo entonces el llamante recibe el resultado: ninguna respuesta sale antes del commit.
//!
//! Si cualquier paso falla la transacción se deshace entera.

use std::cell::RefCell;
use std::collections::BTreeSet;

use rusqlite::{OptionalExtension, Transaction};

use crate::conexion::BaseDatos;
use crate::instalacion::USUARIO_LOCAL;
use crate::reloj::{GeneradorId, Reloj};
use crate::rpc::error::ErrorRpc;
use crate::validar;

/// Contexto de una escritura: la transacción abierta, el reloj, los ids y lo que queda para
/// validar justo antes del commit.
pub struct Ctx<'a> {
    /// Transacción de escritura (`BEGIN IMMEDIATE`).
    pub tx: &'a Transaction<'a>,
    reloj: &'a dyn Reloj,
    ids: &'a dyn GeneradorId,
    /// Usuario fijo de la edición local (`auth.uid()`).
    pub usuario: &'static str,
    pendientes_arbol: RefCell<BTreeSet<String>>,
    pendientes_configuracion: RefCell<BTreeSet<String>>,
}

impl<'a> Ctx<'a> {
    /// Contexto sobre una transacción ya abierta (también lo usan las pruebas de repositorios).
    #[must_use]
    pub fn nuevo(tx: &'a Transaction<'a>, reloj: &'a dyn Reloj, ids: &'a dyn GeneradorId) -> Self {
        Self {
            tx,
            reloj,
            ids,
            usuario: USUARIO_LOCAL,
            pendientes_arbol: RefCell::new(BTreeSet::new()),
            pendientes_configuracion: RefCell::new(BTreeSet::new()),
        }
    }

    /// `clock_timestamp()` en microsegundos UTC.
    #[must_use]
    pub fn ahora(&self) -> i64 {
        self.reloj.ahora_micros()
    }

    /// `gen_random_uuid()`.
    #[must_use]
    pub fn id_nuevo(&self) -> String {
        self.ids.nuevo().hyphenated().to_string()
    }

    /// Encola `validar_arbol` (trigger diferido de proyectos, tareas y partes) para `usuario`.
    pub fn encolar_arbol(&self, usuario: &str) {
        self.pendientes_arbol
            .borrow_mut()
            .insert(usuario.to_owned());
    }

    /// Encola `validar_configuracion` (trigger diferido) para una configuración semanal.
    pub fn encolar_configuracion(&self, configuracion_id: &str) {
        self.pendientes_configuracion
            .borrow_mut()
            .insert(configuracion_id.to_owned());
    }

    /// Ejecuta las validaciones diferidas (justo antes del `COMMIT`).
    pub fn validar_diferidas(&self) -> Result<(), ErrorRpc> {
        let configuraciones = std::mem::take(&mut *self.pendientes_configuracion.borrow_mut());
        for c in &configuraciones {
            validar::configuracion::validar(self, c)?;
        }
        let usuarios = std::mem::take(&mut *self.pendientes_arbol.borrow_mut());
        for u in &usuarios {
            validar::arbol::validar(self, u)?;
        }
        Ok(())
    }
}

impl BaseDatos {
    /// Marco de escritura de las RPC. `generacion` es el valor de `X-Chambapp-Generacion`
    /// (`None` si la cabecera no vino: se rechaza igual que una distinta).
    pub fn escribir_rpc<T>(
        &self,
        generacion: Option<&str>,
        f: impl FnOnce(&Ctx<'_>) -> Result<T, ErrorRpc>,
    ) -> Result<T, ErrorRpc> {
        self.escribir::<T, ErrorRpc>(|tx| {
            let vigente: Option<String> = tx
                .query_row("SELECT generacion_datos FROM instalacion", [], |f| f.get(0))
                .optional()?;
            if generacion.is_none() || generacion != vigente.as_deref() {
                return Err(ErrorRpc::GeneracionCambiada);
            }
            let ctx = Ctx::nuevo(tx, self.reloj().as_ref(), self.ids().as_ref());
            let valor = f(&ctx)?;
            ctx.validar_diferidas()?;
            Ok(valor)
        })
    }
}
