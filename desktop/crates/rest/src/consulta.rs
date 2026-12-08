//! Analizador de la gramática PostgREST mínima (anexo §1.4 del plan).
//!
//! Lista **cerrada**, derivada de lo que realmente piden la app, la extensión y el MCP:
//!
//! | Parámetro | Forma admitida |
//! | --- | --- |
//! | `select` | `*` o columnas separadas por coma (espacios opcionales). Sin relaciones embebidas, alias ni casts |
//! | `<col>` | `eq.<v>`, `gte.<v>`, `lt.<v>`, `is.null`, `in.(<v>,<v>...)`; varios sobre la misma columna se combinan con AND |
//! | `or` | una sola vez, `(<col>.<op>.<v>,<col>.<op>.<v>...)` con los mismos operadores |
//! | `order` | `<col>[.asc\|.desc]` separados por coma (sin `nullsfirst`/`nullslast`) |
//! | `limit`, `offset` | enteros no negativos (tope global de 1000 filas) |
//!
//! Cualquier otra cosa devuelve `PGRST100` (400). Este módulo solo analiza la sintaxis; el
//! catálogo (columnas, tipos) se aplica en [`crate::ejecutar`].

use crate::error::ErrorRest;

/// Tope global de filas por petición (`PGRST_DB_MAX_ROWS`).
pub const MAX_FILAS: u64 = 1000;

/// Columnas pedidas.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Seleccion {
    /// `*`
    Todas,
    /// Lista explícita.
    Columnas(Vec<String>),
}

/// Operador de filtro.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Operador {
    /// `eq.<v>`
    Eq(String),
    /// `gte.<v>`
    Gte(String),
    /// `lt.<v>`
    Lt(String),
    /// `is.null`
    EsNulo,
    /// `in.(…)`
    En(Vec<String>),
}

/// Condición sobre una columna.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Condicion {
    /// Columna.
    pub columna: String,
    /// Operador y valor.
    pub operador: Operador,
}

/// Término de `order`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TerminoOrden {
    /// Columna.
    pub columna: String,
    /// `true` si es `.desc`.
    pub descendente: bool,
}

/// Consulta analizada.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Consulta {
    /// `select`.
    pub seleccion: Seleccion,
    /// Filtros por columna (AND).
    pub filtros: Vec<Condicion>,
    /// Condiciones del `or` (OR entre ellas, AND con el resto).
    pub or: Vec<Condicion>,
    /// Orden.
    pub orden: Vec<TerminoOrden>,
    /// `limit` pedido.
    pub limite: Option<u64>,
    /// `offset`.
    pub desplazamiento: u64,
}

/// Decodifica `%XX` y `+` (espacio) de un componente de la query.
#[must_use]
pub fn decodificar(texto: &str) -> String {
    let b = texto.as_bytes();
    let mut salida = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'+' => salida.push(b' '),
            b'%' if i + 2 < b.len() && hex(b[i + 1]).is_some() && hex(b[i + 2]).is_some() => {
                salida.push(hex(b[i + 1]).unwrap_or(0) * 16 + hex(b[i + 2]).unwrap_or(0));
                i += 2;
            }
            otro => salida.push(otro),
        }
        i += 1;
    }
    String::from_utf8_lossy(&salida).into_owned()
}

fn hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Pares `(clave, valor)` decodificados de una query (`a=b&c=d`).
#[must_use]
pub fn pares(query: &str) -> Vec<(String, String)> {
    query
        .split('&')
        .filter(|p| !p.is_empty())
        .map(|p| match p.split_once('=') {
            Some((k, v)) => (decodificar(k), decodificar(v)),
            None => (decodificar(p), String::new()),
        })
        .collect()
}

fn es_identificador(s: &str) -> bool {
    let mut c = s.chars();
    matches!(c.next(), Some(p) if p.is_ascii_alphabetic() || p == '_')
        && c.all(|x| x.is_ascii_alphanumeric() || x == '_')
}

fn fuera(que: &str, valor: &str, esperado: &str) -> ErrorRest {
    let inesperado = valor
        .chars()
        .next()
        .map_or_else(|| "end of input".into(), |c| format!("\"{c}\""));
    ErrorRest::gramatica(
        format!("\"failed to parse {que} ({valor})\" (line 1, column 1)"),
        format!("unexpected {inesperado} expecting {esperado}"),
    )
}

/// Operador y valor de `op.valor` (para filtros y `or`).
fn operador(texto: &str, que: &str, original: &str) -> Result<Operador, ErrorRest> {
    let (op, resto) = texto.split_once('.').unwrap_or((texto, ""));
    match op {
        "eq" => Ok(Operador::Eq(resto.to_owned())),
        "gte" => Ok(Operador::Gte(resto.to_owned())),
        "lt" => Ok(Operador::Lt(resto.to_owned())),
        "is" if resto == "null" => Ok(Operador::EsNulo),
        "in" => {
            let interior = resto
                .strip_prefix('(')
                .and_then(|r| r.strip_suffix(')'))
                .ok_or_else(|| fuera(que, original, "a parenthesised list after \"in.\""))?;
            if interior.is_empty() {
                return Ok(Operador::En(Vec::new()));
            }
            Ok(Operador::En(
                interior.split(',').map(valor_de_lista).collect(),
            ))
        }
        _ => Err(fuera(
            que,
            original,
            "\"eq\", \"gte\", \"lt\", \"is.null\" or \"in\"",
        )),
    }
}

fn valor_de_lista(v: &str) -> String {
    let v = v.trim();
    v.strip_prefix('"')
        .and_then(|x| x.strip_suffix('"'))
        .unwrap_or(v)
        .to_owned()
}

fn condicion_or(texto: &str, completo: &str) -> Result<Condicion, ErrorRest> {
    let (col, resto) = texto.split_once('.').ok_or_else(|| {
        fuera(
            "logic tree",
            completo,
            "a condition `column.operator.value`",
        )
    })?;
    if !es_identificador(col) {
        return Err(fuera("logic tree", completo, "a column name"));
    }
    Ok(Condicion {
        columna: col.to_owned(),
        operador: operador(resto, "logic tree", completo)?,
    })
}

fn analizar_select(valor: &str) -> Result<Seleccion, ErrorRest> {
    let v = valor.trim();
    if v.is_empty() || v == "*" {
        return Ok(Seleccion::Todas);
    }
    let mut cols = Vec::new();
    for c in v.split(',') {
        let c = c.trim();
        if !es_identificador(c) {
            return Err(ErrorRest::gramatica(
                format!("\"failed to parse select parameter ({valor})\" (line 1, column 1)"),
                format!(
                    "unexpected \"{}\" expecting a column name",
                    c.chars().next().unwrap_or(' ')
                ),
            ));
        }
        cols.push(c.to_owned());
    }
    Ok(Seleccion::Columnas(cols))
}

fn analizar_orden(valor: &str) -> Result<Vec<TerminoOrden>, ErrorRest> {
    let mut terminos = Vec::new();
    let mut posicion = 0usize;
    for termino in valor.split(',') {
        let mut partes = termino.splitn(2, '.');
        let columna = partes.next().unwrap_or("").trim();
        if !es_identificador(columna) {
            return Err(ErrorRest::gramatica(
                format!(
                    "\"failed to parse order ({valor})\" (line 1, column {})",
                    posicion + 1
                ),
                "unexpected a character expecting a column name".to_owned(),
            ));
        }
        let descendente = match partes.next() {
            None | Some("asc") => false,
            Some("desc") => true,
            Some(otro) => {
                let col = posicion + columna.len() + 2;
                let c = otro
                    .chars()
                    .next()
                    .map_or_else(|| "end of input".to_owned(), |c| format!("\"{c}\""));
                return Err(ErrorRest::gramatica(
                    format!("\"failed to parse order ({valor})\" (line 1, column {col})"),
                    format!(
                        "unexpected {c} expecting \"asc\", \"desc\", \"nullsfirst\" or \"nullslast\""
                    ),
                ));
            }
        };
        posicion += termino.len() + 1;
        terminos.push(TerminoOrden {
            columna: columna.to_owned(),
            descendente,
        });
    }
    Ok(terminos)
}

fn entero_no_negativo(que: &str, valor: &str) -> Result<u64, ErrorRest> {
    if valor.is_empty() || !valor.bytes().all(|b| b.is_ascii_digit()) {
        return Err(ErrorRest::gramatica(
            format!("\"failed to parse {que} ({valor})\" (line 1, column 1)"),
            "expected a non-negative integer".to_owned(),
        ));
    }
    Ok(valor.parse().unwrap_or(u64::MAX))
}

/// Analiza la query de una petición `GET` a una tabla o vista.
pub fn analizar(query: &str) -> Result<Consulta, ErrorRest> {
    let mut c = Consulta {
        seleccion: Seleccion::Todas,
        filtros: Vec::new(),
        or: Vec::new(),
        orden: Vec::new(),
        limite: None,
        desplazamiento: 0,
    };
    let mut visto_or = false;
    for (clave, valor) in pares(query) {
        match clave.as_str() {
            "select" => c.seleccion = analizar_select(&valor)?,
            "order" => c.orden = analizar_orden(&valor)?,
            "limit" => c.limite = Some(entero_no_negativo("limit", &valor)?),
            "offset" => c.desplazamiento = entero_no_negativo("offset", &valor)?,
            "or" => {
                if visto_or {
                    return Err(fuera("logic tree", &valor, "a single `or` parameter"));
                }
                visto_or = true;
                let interior = valor
                    .strip_prefix('(')
                    .and_then(|r| r.strip_suffix(')'))
                    .ok_or_else(|| fuera("logic tree", &valor, "\"(\""))?;
                for parte in interior.split(',') {
                    c.or.push(condicion_or(parte.trim(), &valor)?);
                }
            }
            _ => {
                if !es_identificador(&clave) {
                    return Err(fuera(
                        "filter",
                        &format!("{clave}={valor}"),
                        "a column name",
                    ));
                }
                c.filtros.push(Condicion {
                    columna: clave,
                    operador: operador(&valor, "filter", &valor)?,
                });
            }
        }
    }
    Ok(c)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(q: &str) -> Consulta {
        analizar(q).unwrap_or_else(|e| panic!("{q}: {e}"))
    }
    fn mal(q: &str) -> ErrorRest {
        let e = analizar(q).expect_err(q);
        assert_eq!((e.estado, e.code), (400, "PGRST100"), "{q}");
        e
    }

    #[test]
    fn select_y_espacios() {
        assert_eq!(ok("select=*").seleccion, Seleccion::Todas);
        assert_eq!(ok("").seleccion, Seleccion::Todas);
        assert_eq!(
            ok("select=id%2C+titulo+%2Cestado").seleccion,
            Seleccion::Columnas(vec!["id".into(), "titulo".into(), "estado".into()])
        );
        mal("select=*,proyectos(*)");
        mal("select=id,*");
        mal("select=a:id");
        mal("select=id::text");
        mal("select=a->b");
    }

    #[test]
    fn filtros_de_la_gramatica() {
        let c = ok(
            "usuario_id=eq.abc&inicio_en=gte.2026-06-01T09%3A00%3A00%2B00%3A00&inicio_en=lt.2026-06-02&eliminado_en=is.null&id=in.(a,b,%22c%22)",
        );
        assert_eq!(c.filtros.len(), 5);
        assert_eq!(
            c.filtros[1].operador,
            Operador::Gte("2026-06-01T09:00:00+00:00".into())
        );
        assert_eq!(
            c.filtros[4].operador,
            Operador::En(vec!["a".into(), "b".into(), "c".into()])
        );
        assert_eq!(ok("id=in.()").filtros[0].operador, Operador::En(vec![]));
        mal("nombre=like.*A*");
        mal("nombre=neq.x");
        mal("nombre=is.true");
        mal("nombre=not.eq.x");
        mal("id=in.a,b");
        mal("id=gt.1");
    }

    #[test]
    fn or_unico() {
        let c = ok("or=(fin_en.is.null,fin_en.gte.2026-06-02T00%3A00%3A00%2B00%3A00)");
        assert_eq!(c.or.len(), 2);
        assert_eq!(c.or[0].operador, Operador::EsNulo);
        mal("or=(a.eq.1)&or=(b.eq.2)");
        mal("or=a.eq.1");
        mal("or=(and(a.eq.1,b.eq.2))");
        mal("or=(a.like.x)");
    }

    #[test]
    fn orden() {
        let c = ok("order=creado_en.desc,id");
        assert_eq!(
            c.orden,
            vec![
                TerminoOrden {
                    columna: "creado_en".into(),
                    descendente: true
                },
                TerminoOrden {
                    columna: "id".into(),
                    descendente: false
                },
            ]
        );
        let e = mal("order=nombre.sideways");
        assert_eq!(
            e.message,
            "\"failed to parse order (nombre.sideways)\" (line 1, column 8)"
        );
        assert_eq!(
            e.details.as_deref(),
            Some("unexpected \"s\" expecting \"asc\", \"desc\", \"nullsfirst\" or \"nullslast\"")
        );
        mal("order=nombre.asc.nullslast");
        mal("order=nombre.nullsfirst");
    }

    #[test]
    fn limit_y_offset() {
        let c = ok("limit=500&offset=1000");
        assert_eq!((c.limite, c.desplazamiento), (Some(500), 1000));
        mal("limit=abc");
        mal("limit=-1");
        mal("offset=1.5");
        assert_eq!(ok("limit=99999999999999999999999").limite, Some(u64::MAX));
    }

    #[test]
    fn decodificacion() {
        assert_eq!(decodificar("a%2Bb+c%zz%"), "a+b c%zz%");
        assert_eq!(decodificar("%C3%B1"), "ñ");
    }
}
