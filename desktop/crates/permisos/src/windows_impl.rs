//! Llamadas Win32 (DACL del directorio de datos). Único `unsafe` del workspace.

use std::ffi::c_void;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;

use windows::Win32::Foundation::{CloseHandle, HANDLE, HLOCAL, LocalFree, WIN32_ERROR};
use windows::Win32::Security::Authorization::{
    ConvertSecurityDescriptorToStringSecurityDescriptorW, ConvertSidToStringSidW,
    ConvertStringSecurityDescriptorToSecurityDescriptorW, GetNamedSecurityInfoW, SDDL_REVISION_1,
    SE_FILE_OBJECT, SetNamedSecurityInfoW,
};
use windows::Win32::Security::{
    ACL, DACL_SECURITY_INFORMATION, GetSecurityDescriptorDacl, GetTokenInformation,
    OWNER_SECURITY_INFORMATION, PROTECTED_DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR,
    TOKEN_QUERY, TOKEN_USER, TokenUser, UNPROTECTED_DACL_SECURITY_INFORMATION,
};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
use windows::core::{PCWSTR, PWSTR};

use crate::analisis::{analizar, sddl_privado};
use crate::{ErrorPermisos, Resultado};

fn ancho(texto: &std::ffi::OsStr) -> Vec<u16> {
    texto.encode_wide().chain(std::iter::once(0)).collect()
}

fn lectura(ruta: &Path, motivo: impl std::fmt::Display) -> ErrorPermisos {
    ErrorPermisos::Lectura {
        ruta: ruta.to_path_buf(),
        motivo: motivo.to_string(),
    }
}

/// Libera memoria reservada por Win32 con `LocalAlloc` al salir del ámbito.
struct Local(*mut c_void);
impl Drop for Local {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: el puntero lo devolvió Win32 (LocalAlloc) y solo se libera aquí, una vez.
            unsafe {
                LocalFree(Some(HLOCAL(self.0)));
            }
        }
    }
}

fn pwstr_a_string(p: PWSTR) -> String {
    // SAFETY: `p` es una cadena UTF-16 terminada en nul devuelta por Win32 y aún viva.
    unsafe { p.to_string().unwrap_or_default() }
}

/// SID (texto) del usuario del token del proceso.
pub fn sid_usuario_actual() -> Result<String, ErrorPermisos> {
    let falla = |e: &dyn std::fmt::Display| ErrorPermisos::Lectura {
        ruta: Path::new("<usuario actual>").to_path_buf(),
        motivo: e.to_string(),
    };
    // SAFETY: llamadas Win32 con búferes propios y de tamaño comprobado; el manejador se cierra.
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).map_err(|e| falla(&e))?;
        let resultado = (|| {
            let mut necesario = 0u32;
            let _ = GetTokenInformation(token, TokenUser, None, 0, &mut necesario);
            if necesario == 0 {
                return Err("GetTokenInformation no devolvió el tamaño".to_owned());
            }
            // Se reserva alineado a 8 bytes (TOKEN_USER contiene punteros).
            let mut buffer = vec![0u64; (necesario as usize).div_ceil(8)];
            GetTokenInformation(
                token,
                TokenUser,
                Some(buffer.as_mut_ptr().cast::<c_void>()),
                necesario,
                &mut necesario,
            )
            .map_err(|e| e.to_string())?;
            let usuario = &*(buffer.as_ptr().cast::<TOKEN_USER>());
            let mut texto = PWSTR::null();
            ConvertSidToStringSidW(usuario.User.Sid, &mut texto).map_err(|e| e.to_string())?;
            let _libera = Local(texto.0.cast::<c_void>());
            Ok(pwstr_a_string(texto))
        })();
        let _ = CloseHandle(token);
        resultado.map_err(|m| falla(&m))
    }
}

/// SDDL (`O:` + `D:`) de la DACL efectiva del directorio.
pub fn leer_sddl(directorio: &Path) -> Result<String, ErrorPermisos> {
    let ruta = ancho(directorio.as_os_str());
    // SAFETY: `ruta` es nul-terminada; el descriptor devuelto se libera con `Local`.
    unsafe {
        let mut descriptor = PSECURITY_DESCRIPTOR::default();
        let codigo: WIN32_ERROR = GetNamedSecurityInfoW(
            PCWSTR(ruta.as_ptr()),
            SE_FILE_OBJECT,
            OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
            None,
            None,
            None,
            None,
            &mut descriptor,
        );
        if codigo.0 != 0 {
            return Err(lectura(
                directorio,
                format!("GetNamedSecurityInfo error {}", codigo.0),
            ));
        }
        let _libera = Local(descriptor.0);
        let mut texto = PWSTR::null();
        ConvertSecurityDescriptorToStringSecurityDescriptorW(
            descriptor,
            SDDL_REVISION_1,
            OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
            &mut texto,
            None,
        )
        .map_err(|e| lectura(directorio, e))?;
        let _libera_texto = Local(texto.0.cast::<c_void>());
        Ok(pwstr_a_string(texto))
    }
}

/// Fija la DACL del directorio a partir de SDDL (con propagación a los hijos que heredan).
pub fn fijar_sddl(directorio: &Path, sddl: &str, protegida: bool) -> Result<(), ErrorPermisos> {
    let ruta = ancho(directorio.as_os_str());
    let sddl_ancho = ancho(std::ffi::OsStr::new(sddl));
    // SAFETY: cadenas nul-terminadas vivas durante la llamada; descriptor liberado con `Local`.
    unsafe {
        let mut descriptor = PSECURITY_DESCRIPTOR::default();
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            PCWSTR(sddl_ancho.as_ptr()),
            SDDL_REVISION_1,
            &mut descriptor,
            None,
        )
        .map_err(|e| lectura(directorio, e))?;
        let _libera = Local(descriptor.0);
        let mut presente = windows::core::BOOL::default();
        let mut por_defecto = windows::core::BOOL::default();
        let mut dacl: *mut ACL = std::ptr::null_mut();
        GetSecurityDescriptorDacl(descriptor, &mut presente, &mut dacl, &mut por_defecto)
            .map_err(|e| lectura(directorio, e))?;
        let marca = if protegida {
            PROTECTED_DACL_SECURITY_INFORMATION
        } else {
            UNPROTECTED_DACL_SECURITY_INFORMATION
        };
        let codigo: WIN32_ERROR = SetNamedSecurityInfoW(
            PCWSTR(ruta.as_ptr()),
            SE_FILE_OBJECT,
            DACL_SECURITY_INFORMATION | marca,
            None,
            None,
            Some(dacl.cast_const()),
            None,
        );
        if codigo.0 != 0 {
            return Err(lectura(
                directorio,
                format!("SetNamedSecurityInfo error {}", codigo.0),
            ));
        }
    }
    Ok(())
}

/// Comprueba la DACL y la repara si concede acceso de más.
pub fn asegurar(directorio: &Path) -> Result<Resultado, ErrorPermisos> {
    let sid = sid_usuario_actual()?;
    let sddl = leer_sddl(directorio)?;
    let informe = analizar(&sddl, &sid);
    // El propietario también cuenta: si es otra persona no podemos garantizar nada.
    let propietario_ok = propietario(&sddl).is_none_or(|p| {
        let p = p.to_ascii_uppercase();
        p == sid.to_ascii_uppercase()
            || matches!(p.as_str(), "BA" | "SY" | "S-1-5-32-544" | "S-1-5-18")
    });
    if informe.es_privada() && propietario_ok {
        return Ok(Resultado::YaEraPrivado);
    }
    let detalle = if informe.es_privada() {
        "el propietario del directorio es otro usuario".to_owned()
    } else {
        informe.ajenos.join(", ")
    };
    let insegura = |motivo: String| ErrorPermisos::Insegura {
        ruta: directorio.to_path_buf(),
        detalle: detalle.clone(),
        motivo,
    };
    fijar_sddl(directorio, &sddl_privado(&sid), true).map_err(|e| insegura(e.to_string()))?;
    // Se vuelve a comprobar: lo que cuenta es la DACL efectiva resultante.
    let despues = analizar(&leer_sddl(directorio)?, &sid);
    if !despues.es_privada() || !propietario_ok {
        return Err(insegura(if propietario_ok {
            format!(
                "tras corregirla sigue habiendo acceso para: {}",
                despues.ajenos.join(", ")
            )
        } else {
            "el propietario sigue siendo otro usuario".to_owned()
        }));
    }
    Ok(Resultado::Reparado)
}

/// Propietario (`O:...`) de un SDDL.
fn propietario(sddl: &str) -> Option<&str> {
    let inicio = sddl.strip_prefix("O:")?;
    // El propietario es un alias (`BA`) o un SID (`S-1-...`): termina en `G:` o `D:`.
    let fin = inicio
        .find("G:")
        .or_else(|| inicio.find("D:"))
        .unwrap_or(inicio.len());
    Some(&inicio[..fin])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_propietario_se_extrae_del_sddl() {
        assert_eq!(propietario("O:BAG:SYD:P(A;;FA;;;SY)"), Some("BA"));
        assert_eq!(
            propietario("O:S-1-5-21-1-2-3-1001G:DUD:AI"),
            Some("S-1-5-21-1-2-3-1001")
        );
        assert_eq!(propietario("D:AI"), None);
    }

    #[test]
    fn sid_del_usuario_con_forma_de_sid() {
        let sid = sid_usuario_actual().unwrap();
        assert!(
            sid.starts_with("S-1-5-21-") || sid.starts_with("S-1-5-"),
            "{sid}"
        );
    }

    /// `%TEMP%` puede traer entradas heredadas de más (grupos de sandbox, paquetes de
    /// aplicaciones): se repara y la segunda comprobación ya no tiene nada que corregir.
    #[test]
    fn un_directorio_nuevo_queda_privado_y_es_idempotente() {
        let tmp = tempfile::tempdir().unwrap();
        let sid = sid_usuario_actual().unwrap();
        let primera = asegurar(tmp.path()).unwrap();
        assert!(matches!(
            primera,
            Resultado::YaEraPrivado | Resultado::Reparado
        ));
        let informe = analizar(&leer_sddl(tmp.path()).unwrap(), &sid);
        assert!(informe.es_privada(), "{informe:?}");
        assert_eq!(asegurar(tmp.path()).unwrap(), Resultado::YaEraPrivado);
    }

    #[test]
    fn una_dacl_abierta_se_repara_y_se_propaga_al_contenido() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("datos");
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(dir.join("chambapp.db"), b"x").unwrap();
        let sid = sid_usuario_actual().unwrap();
        // Todos (WD) y Users (BU) con control total, DACL protegida.
        fijar_sddl(
            &dir,
            &format!("D:PAI(A;OICI;FA;;;WD)(A;OICI;FA;;;BU)(A;OICI;FA;;;{sid})"),
            true,
        )
        .unwrap();
        assert!(!analizar(&leer_sddl(&dir).unwrap(), &sid).es_privada());
        assert_eq!(asegurar(&dir).unwrap(), Resultado::Reparado);
        let despues = analizar(&leer_sddl(&dir).unwrap(), &sid);
        assert!(despues.es_privada() && despues.protegida, "{despues:?}");
        // El fichero existente hereda la DACL nueva.
        let hijo = analizar(&leer_sddl(&dir.join("chambapp.db")).unwrap(), &sid);
        assert!(hijo.es_privada(), "{hijo:?}");
        // Idempotente.
        assert_eq!(asegurar(&dir).unwrap(), Resultado::YaEraPrivado);
        // Un fichero nuevo también nace privado.
        std::fs::write(dir.join("nuevo"), b"y").unwrap();
        assert!(analizar(&leer_sddl(&dir.join("nuevo")).unwrap(), &sid).es_privada());
    }
}
