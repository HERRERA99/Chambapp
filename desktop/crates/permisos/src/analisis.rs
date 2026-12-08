//! Análisis (seguro y portable) de una DACL en formato SDDL.
//!
//! Formato: `O:<propietario>G:<grupo>D:<flags>(<tipo>;<flags>;<derechos>;;;<sid>)...`.
//! Los alias de dos letras (`SY`, `BA`, `WD`...) y los SID largos se tratan por igual.

/// Resultado del análisis de una DACL.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Informe {
    /// Fideicomisarios ajenos con acceso permitido (vacío = DACL privada).
    pub ajenos: Vec<String>,
    /// La DACL no hereda de su padre (flag `P`).
    pub protegida: bool,
}

impl Informe {
    /// `true` si solo acceden el usuario actual y las entidades de confianza.
    #[must_use]
    pub fn es_privada(&self) -> bool {
        self.ajenos.is_empty()
    }
}

/// SID de `SYSTEM`.
const SID_SYSTEM: &str = "S-1-5-18";
/// SID de los administradores locales.
const SID_ADMINISTRADORES: &str = "S-1-5-32-544";

/// ¿Es `trustee` una entidad aceptada (usuario actual, `SYSTEM`, administradores, dueño)?
fn de_confianza(trustee: &str, sid_usuario: &str) -> bool {
    let t = trustee.trim();
    t.eq_ignore_ascii_case(sid_usuario)
        || [
            "SY",
            "BA",
            "CO",
            "OW",
            SID_SYSTEM,
            SID_ADMINISTRADORES,
            "S-1-3-0",
            "S-1-3-4",
        ]
        .iter()
        .any(|ok| t.eq_ignore_ascii_case(ok))
}

/// Analiza el SDDL de una DACL (con o sin `O:`/`G:`/`S:`) respecto al usuario `sid_usuario`.
///
/// Una DACL ausente o vacía de ACE de acceso `A` no concede nada; una DACL nula
/// (`D:NO_ACCESS_CONTROL`) concede todo a todos. Cualquier ACE que no sea `A` ni `D` (objeto,
/// condicional...) se trata como ajena, por prudencia.
#[must_use]
pub fn analizar(sddl: &str, sid_usuario: &str) -> Informe {
    let Some(inicio) = sddl.find("D:") else {
        return Informe {
            ajenos: vec!["DACL nula (todos)".into()],
            protegida: false,
        };
    };
    let resto = &sddl[inicio + 2..];
    let fin_cabecera = resto.find('(').unwrap_or(resto.len());
    let cabecera = &resto[..fin_cabecera];
    if cabecera.contains("NO_ACCESS_CONTROL") {
        return Informe {
            ajenos: vec!["DACL nula (todos)".into()],
            protegida: false,
        };
    }
    let protegida = cabecera.contains('P');
    // Se corta en la sección SACL (`S:`) si existe.
    let cuerpo = resto[fin_cabecera..].split("S:").next().unwrap_or("");
    let mut ajenos = Vec::new();
    let mut profundidad = 0usize;
    let mut actual = String::new();
    for c in cuerpo.chars() {
        match c {
            '(' => {
                profundidad += 1;
                if profundidad == 1 {
                    actual.clear();
                    continue;
                }
            }
            ')' => {
                profundidad = profundidad.saturating_sub(1);
                if profundidad == 0 {
                    evaluar_ace(&actual, sid_usuario, &mut ajenos);
                    continue;
                }
            }
            _ => {}
        }
        if profundidad >= 1 {
            actual.push(c);
        }
    }
    Informe { ajenos, protegida }
}

fn evaluar_ace(ace: &str, sid_usuario: &str, ajenos: &mut Vec<String>) {
    let campos: Vec<&str> = ace.split(';').collect();
    let tipo = campos.first().copied().unwrap_or("");
    let trustee = campos.get(5).copied().unwrap_or("");
    match tipo {
        "D" => {} // una denegación nunca amplía el acceso
        "A" => {
            if !de_confianza(trustee, sid_usuario) {
                ajenos.push(trustee.to_owned());
            }
        }
        _ => ajenos.push(format!("{tipo}:{trustee}")),
    }
}

/// DACL mínima que se escribe al reparar: usuario actual y `SYSTEM`, protegida (sin herencia),
/// con herencia hacia el contenido (`OICI`).
#[must_use]
pub fn sddl_privado(sid_usuario: &str) -> String {
    format!("D:PAI(A;OICI;FA;;;{sid_usuario})(A;OICI;FA;;;SY)")
}

#[cfg(test)]
mod tests {
    use super::*;

    const YO: &str = "S-1-5-21-1-2-3-1001";

    #[test]
    fn perfil_tipico_es_privado() {
        let sddl =
            format!("O:{YO}G:DUD:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;{YO})");
        let i = analizar(&sddl, YO);
        assert!(i.es_privada(), "{i:?}");
        assert!(!i.protegida);
    }

    #[test]
    fn detecta_usuarios_y_todos() {
        for (sddl, ajeno) in [
            ("D:PAI(A;OICI;FA;;;WD)", "WD"),
            ("D:AI(A;OICIID;0x1200a9;;;BU)", "BU"),
            ("D:AI(A;;FA;;;AU)", "AU"),
            ("D:AI(A;;FA;;;S-1-5-21-9-9-9-1002)", "S-1-5-21-9-9-9-1002"),
        ] {
            let i = analizar(sddl, YO);
            assert_eq!(i.ajenos, vec![ajeno.to_owned()], "{sddl}");
        }
    }

    #[test]
    fn dacl_nula_y_ausente_son_inseguras() {
        assert!(!analizar("D:NO_ACCESS_CONTROL", YO).es_privada());
        assert!(!analizar("O:BAG:BA", YO).es_privada());
    }

    #[test]
    fn denegaciones_y_ace_raros() {
        assert!(analizar("D:(D;;FA;;;WD)(A;;FA;;;SY)", YO).es_privada());
        assert!(!analizar("D:(OA;;FA;;;;WD)", YO).es_privada());
        assert!(!analizar("D:(XA;;FA;;;WD;(Member_of{SID(WD)}))", YO).es_privada());
    }

    #[test]
    fn protegida_y_sacl() {
        let i = analizar(&format!("D:PAI(A;OICI;FA;;;{YO})S:AI(AU;SA;FA;;;WD)"), YO);
        assert!(i.es_privada() && i.protegida);
    }

    #[test]
    fn la_dacl_de_reparacion_es_privada_y_protegida() {
        let i = analizar(&sddl_privado(YO), YO);
        assert!(i.es_privada() && i.protegida);
    }
}
