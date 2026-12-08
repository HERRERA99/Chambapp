//! `editar_perfil`.

use serde_json::Value;

use crate::marco::Ctx;
use crate::pg::texto_de;
use crate::pg::tiene;
use crate::repo::{Fila, Valor, perfiles};
use crate::rpc::args::{bool_de, int2_de, int8_de};
use crate::rpc::error::ErrorRpc;

/// `editar_perfil`: versión optimista y campos presentes en `p_datos`.
pub fn editar(ctx: &Ctx<'_>, perfil: &Fila, datos: &Value) -> Result<Value, ErrorRpc> {
    if int8_de(datos, "version")? != perfil.entero("version") {
        return Err(ErrorRpc::excepcion("CONFLICTO_VERSION"));
    }
    let mut nueva = perfil.clone();
    if tiene(datos, "nombre") {
        nueva.set("nombre", Valor::texto_opt(texto_de(datos, "nombre")));
    }
    if tiene(datos, "zona_horaria") {
        nueva.set(
            "zona_horaria",
            Valor::texto_opt(texto_de(datos, "zona_horaria")),
        );
    }
    if tiene(datos, "intervalo_redondeo_minutos") {
        nueva.set(
            "intervalo_redondeo_minutos",
            Valor::entero_opt(int2_de(datos, "intervalo_redondeo_minutos")?),
        );
    }
    if tiene(datos, "onboarding_completado") {
        nueva.set(
            "onboarding_completado",
            Valor::entero_opt(bool_de(datos, "onboarding_completado")?.map(i64::from)),
        );
    }
    if tiene(datos, "preferencias") {
        nueva.set(
            "preferencias",
            Valor::Texto(datos["preferencias"].to_string()),
        );
    }
    Ok(perfiles::actualizar(ctx, perfil, nueva)?.a_json())
}
