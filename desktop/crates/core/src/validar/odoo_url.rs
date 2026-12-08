//! `chambapp_private.odoo_url_valida` y los formatos `tareas_odoo_id_formato` /
//! `tareas_odoo_url_formato` (CHECK con regex que SQLite no expresa).

use std::net::{Ipv4Addr, Ipv6Addr};

/// `odoo_id ~ '^T[0-9]+$'` con longitud máxima 64 (el `NULL` lo decide quien llama).
#[must_use]
pub fn odoo_id_valido(id: &str) -> bool {
    id.len() <= 64
        && id.len() >= 2
        && id.starts_with('T')
        && id[1..].bytes().all(|b| b.is_ascii_digit())
}

fn sin_esquema(url: &str) -> Option<&str> {
    let b = url.as_bytes();
    let empieza = |p: &str| b.len() >= p.len() && b[..p.len()].eq_ignore_ascii_case(p.as_bytes());
    if empieza("https://") {
        Some(&url[8..])
    } else if empieza("http://") {
        Some(&url[7..])
    } else {
        None
    }
}

fn puerto_valido(p: &str) -> bool {
    !p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit()) && {
        p.parse::<u32>().is_ok_and(|n| n <= 65535)
    }
}

fn ultima_etiqueta_numerica(host: &str) -> bool {
    let h = host.trim_end_matches('.');
    let ultima = h.rsplit('.').next().unwrap_or(h);
    if ultima.is_empty() {
        return false;
    }
    ultima.bytes().all(|b| b.is_ascii_digit())
        || (ultima.len() > 2
            && ultima.as_bytes()[0] == b'0'
            && matches!(ultima.as_bytes()[1], b'x' | b'X')
            && ultima[2..].bytes().all(|b| b.is_ascii_hexdigit()))
}

fn es_ipv4_decimal(host: &str) -> bool {
    let partes: Vec<&str> = host.split('.').collect();
    partes.len() == 4
        && partes
            .iter()
            .all(|p| (1..=3).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_digit()))
}

fn etiqueta_con_cero_inicial(host: &str) -> bool {
    host.split('.').any(|e| {
        let b = e.as_bytes();
        b.len() >= 2 && b[0] == b'0' && b[1].is_ascii_digit()
    })
}

/// `odoo_url_valida(p_url)`.
#[must_use]
pub fn odoo_url_valida(url: &str) -> bool {
    if url.chars().count() > 2048
        || url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '\\')
    {
        return false;
    }
    let Some(resto) = sin_esquema(url) else {
        return false;
    };
    let autoridad = &resto[..resto.find(['/', '?', '#']).unwrap_or(resto.len())];
    if autoridad.is_empty() || autoridad.contains('@') {
        return false;
    }
    let puerto: Option<&str>;
    if let Some(interior) = autoridad.strip_prefix('[') {
        let Some(cierre) = interior.find(']') else {
            return false;
        };
        let (host, cola) = (&interior[..cierre], &interior[cierre + 1..]);
        if host.is_empty()
            || !host
                .bytes()
                .all(|b| b.is_ascii_hexdigit() || b == b':' || b == b'.')
        {
            return false;
        }
        puerto = match cola {
            "" => None,
            c if c.starts_with(':') && puerto_valido(&c[1..]) => Some(&c[1..]),
            _ => return false,
        };
        if host.parse::<Ipv6Addr>().is_err() {
            return false;
        }
    } else {
        let (host, p) = match autoridad.split_once(':') {
            Some((h, p)) => (h, Some(p)),
            None => (autoridad, None),
        };
        if host.is_empty()
            || !host
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
        {
            return false;
        }
        if let Some(p) = p
            && (!(1..=5).contains(&p.len()) || !p.bytes().all(|b| b.is_ascii_digit()))
        {
            return false;
        }
        puerto = p.filter(|p| !p.is_empty());
        if ultima_etiqueta_numerica(host)
            && (!es_ipv4_decimal(host)
                || etiqueta_con_cero_inicial(host)
                || host.parse::<Ipv4Addr>().is_err())
        {
            return false;
        }
    }
    puerto.is_none_or(|p| p.parse::<u32>().is_ok_and(|n| n <= 65535))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn id_de_odoo() {
        assert!(odoo_id_valido("T1"));
        assert!(odoo_id_valido("T100"));
        assert!(!odoo_id_valido("T"));
        assert!(!odoo_id_valido("t1"));
        assert!(!odoo_id_valido("x1"));
        assert!(!odoo_id_valido("T1a"));
        assert!(odoo_id_valido(&format!("T{}", "9".repeat(63))));
        assert!(!odoo_id_valido(&format!("T{}", "9".repeat(64))));
    }

    #[test]
    fn urls_validas() {
        for u in [
            "https://odoo.example.com/web#id=100",
            "http://localhost:8069/web",
            "HTTPS://Odoo.Example.com",
            "https://odoo.example.com:65535/x",
            "https://192.168.1.10/web",
            "https://[::1]:8069/web",
            "https://[2001:db8::1]/",
            "https://a_b-c.example.com?x=1",
            "https://mi.odoo.com/odoo/project/1/tasks/2",
            "https://.:80",
        ] {
            assert!(odoo_url_valida(u), "{u}");
        }
    }

    #[test]
    fn urls_invalidas() {
        for u in [
            "javascript:alert(1)",
            "ftp://odoo.example.com",
            "https://",
            "https:///x",
            "https://user@odoo.example.com",
            "https://user:pw@odoo.example.com",
            "https://odoo example.com",
            "https://odoo.example.com\\x",
            "https://odoo.example.com/\tx",
            "https://odoo.example.com:99999/x",
            "https://odoo.example.com:/x",
            "https://odoo.example.com:70000",
            "https://[::1",
            "https://[1.2.3.4]/",
            "https://[zz::1]/",
            "https://1.2.3/",
            "https://999.1.1.1/",
            "https://01.2.3.4/",
            "https://0x7f.0.0.1/",
            "https://127.1/",
            "https://a.b.0x1f/",
            "https://exa^mple.com",
            "",
            "odoo.example.com",
        ] {
            assert!(!odoo_url_valida(u), "{u}");
        }
        assert!(!odoo_url_valida(&format!(
            "https://e.com/{}",
            "a".repeat(2048)
        )));
        assert!(odoo_url_valida(&format!(
            "https://e.com/{}",
            "a".repeat(2000)
        )));
    }
}
