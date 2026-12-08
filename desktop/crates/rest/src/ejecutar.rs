//! Ejecución de una consulta analizada sobre una tabla o vista y serialización a JSON.
//!
//! * El SQL se construye solo con nombres del catálogo (nunca con texto del cliente) y valores
//!   enlazados como parámetros.
//! * `order` lleva siempre el orden de nulos de Postgres explícito: `asc` -> `NULLS LAST`,
//!   `desc` -> `NULLS FIRST` (SQLite lo hace al revés). El texto se ordena con la colación
//!   [`chambapp_core::colacion`].
//! * Salida con el formato de PostgREST: timestamps `2026-12-08T09:15:00.123456+00:00`,
//!   `bool` como `true/false`, `numeric` de duración en segundos, `jsonb` como JSON.

use chambapp_core::BaseDatos;
use chambapp_core::catalogo::{Columna, Relacion, Tipo};
use chambapp_core::colacion::NOMBRE_COLACION;
use chambapp_core::tiempo::{
    formatear_timestamptz, micros_a_numero, normalizar_fecha, normalizar_uuid, numero_a_micros,
    parsear_timestamptz,
};
use rusqlite::params_from_iter;
use rusqlite::types::{Value as Sql, ValueRef};

use crate::consulta::{Condicion, Consulta, MAX_FILAS, Operador, Seleccion};
use crate::error::ErrorRest;
use crate::respuesta::{ACCEPT_OBJETO, CONTENT_TYPE_JSON, CONTENT_TYPE_OBJETO, Respuesta};

fn columna_de<'a>(rel: &'a Relacion, nombre: &str) -> Result<&'a Columna, ErrorRest> {
    rel.columna(nombre)
        .ok_or_else(|| ErrorRest::columna_inexistente(rel.nombre, nombre))
}

/// Valor de filtro convertido al tipo de la columna (errores como los de Postgres).
fn valor_sql(col: &Columna, texto: &str) -> Result<Sql, ErrorRest> {
    let malo = |code, tipo| ErrorRest::sintaxis_tipo(code, tipo, texto);
    Ok(match col.tipo {
        Tipo::Uuid => Sql::Text(normalizar_uuid(texto).ok_or_else(|| malo("22P02", "uuid"))?),
        Tipo::Texto => Sql::Text(texto.to_owned()),
        Tipo::Fecha => Sql::Text(normalizar_fecha(texto).ok_or_else(|| malo("22007", "date"))?),
        Tipo::Ts => Sql::Integer(
            parsear_timestamptz(texto).ok_or_else(|| malo("22007", "timestamp with time zone"))?,
        ),
        Tipo::Entero => Sql::Integer(
            texto
                .trim()
                .parse::<i64>()
                .map_err(|_| malo("22P02", "integer"))?,
        ),
        Tipo::Bool => Sql::Integer(match texto {
            "true" | "t" | "1" => 1,
            "false" | "f" | "0" => 0,
            _ => return Err(malo("22P02", "boolean")),
        }),
        Tipo::Num => Sql::Integer(numero_a_micros(texto).ok_or_else(|| malo("22P02", "numeric"))?),
        Tipo::Json | Tipo::ArrUuid => {
            return Err(ErrorRest::gramatica(
                format!("column {} cannot be filtered", col.nombre),
                "filters on json and array columns are outside the supported grammar",
            ));
        }
    })
}

fn sql_condicion(
    rel: &Relacion,
    c: &Condicion,
    valores: &mut Vec<Sql>,
) -> Result<String, ErrorRest> {
    let col = columna_de(rel, &c.columna)?;
    let nombre = format!("\"{}\"", col.nombre);
    Ok(match &c.operador {
        Operador::EsNulo => format!("{nombre} IS NULL"),
        Operador::Eq(v) => {
            valores.push(valor_sql(col, v)?);
            format!("{nombre} = ?")
        }
        Operador::Gte(v) => {
            valores.push(valor_sql(col, v)?);
            format!("{nombre} >= ?")
        }
        Operador::Lt(v) => {
            valores.push(valor_sql(col, v)?);
            format!("{nombre} < ?")
        }
        Operador::En(lista) => {
            if lista.is_empty() {
                return Ok("0".to_owned());
            }
            for v in lista {
                valores.push(valor_sql(col, v)?);
            }
            format!("{nombre} IN ({})", vec!["?"; lista.len()].join(", "))
        }
    })
}

/// Escribe una celda como JSON.
fn escribir_celda(salida: &mut String, tipo: Tipo, valor: ValueRef<'_>) {
    let texto = |s: &str, salida: &mut String| {
        salida.push_str(&serde_json::to_string(s).unwrap_or_else(|_| "null".into()));
    };
    match (tipo, valor) {
        (_, ValueRef::Null | ValueRef::Blob(_)) => salida.push_str("null"),
        (Tipo::Bool, ValueRef::Integer(n)) => {
            salida.push_str(if n == 0 { "false" } else { "true" });
        }
        (Tipo::Ts, ValueRef::Integer(n)) => match formatear_timestamptz(n) {
            Some(t) => texto(&t, salida),
            None => salida.push_str("null"),
        },
        (Tipo::Num, ValueRef::Integer(n)) => salida.push_str(&micros_a_numero(n)),
        (_, ValueRef::Integer(n)) => salida.push_str(&n.to_string()),
        (_, ValueRef::Real(x)) => salida.push_str(&x.to_string()),
        (Tipo::Json, ValueRef::Text(t)) => {
            let t = String::from_utf8_lossy(t);
            match serde_json::from_str::<serde_json::Value>(&t) {
                Ok(v) => salida.push_str(&v.to_string()),
                Err(_) => texto(&t, salida),
            }
        }
        (Tipo::ArrUuid, ValueRef::Text(t)) => salida.push_str(&String::from_utf8_lossy(t)),
        (_, ValueRef::Text(t)) => texto(&String::from_utf8_lossy(t), salida),
    }
}

/// Ejecuta `consulta` sobre `rel` y devuelve la respuesta de PostgREST.
pub fn ejecutar(
    bd: &BaseDatos,
    rel: &'static Relacion,
    consulta: &Consulta,
    accept: Option<&str>,
) -> Result<Respuesta, ErrorRest> {
    // Columnas de salida.
    let salida: Vec<&Columna> = match &consulta.seleccion {
        Seleccion::Todas => rel.columnas.iter().collect(),
        Seleccion::Columnas(nombres) => nombres
            .iter()
            .map(|n| columna_de(rel, n))
            .collect::<Result<_, _>>()?,
    };
    let mut valores: Vec<Sql> = Vec::new();
    let mut donde: Vec<String> = Vec::new();
    for f in &consulta.filtros {
        donde.push(sql_condicion(rel, f, &mut valores)?);
    }
    if !consulta.or.is_empty() {
        let partes = consulta
            .or
            .iter()
            .map(|c| sql_condicion(rel, c, &mut valores))
            .collect::<Result<Vec<_>, _>>()?;
        donde.push(format!("({})", partes.join(" OR ")));
    }
    let mut orden = Vec::new();
    for t in &consulta.orden {
        let col = columna_de(rel, &t.columna)?;
        let colacion = if col.tipo == Tipo::Texto {
            format!(" COLLATE {NOMBRE_COLACION}")
        } else {
            String::new()
        };
        orden.push(if t.descendente {
            format!("\"{}\"{colacion} DESC NULLS FIRST", col.nombre)
        } else {
            format!("\"{}\"{colacion} ASC NULLS LAST", col.nombre)
        });
    }
    let limite = consulta.limite.map_or(MAX_FILAS, |l| l.min(MAX_FILAS));
    let lista = salida
        .iter()
        .map(|c| format!("\"{}\"", c.nombre))
        .collect::<Vec<_>>()
        .join(", ");
    let mut sql = format!("SELECT {lista} FROM \"{}\"", rel.nombre);
    if !donde.is_empty() {
        sql.push_str(" WHERE ");
        sql.push_str(&donde.join(" AND "));
    }
    if !orden.is_empty() {
        sql.push_str(" ORDER BY ");
        sql.push_str(&orden.join(", "));
    }
    sql.push_str(" LIMIT ? OFFSET ?");
    valores.push(Sql::Integer(i64::try_from(limite).unwrap_or(i64::MAX)));
    valores.push(Sql::Integer(
        i64::try_from(consulta.desplazamiento).unwrap_or(i64::MAX),
    ));

    let filas: Vec<String> = bd.leer::<_, ErrorRest>(|tx| {
        let mut st = tx.prepare(&sql)?;
        let mut rs = st.query(params_from_iter(valores))?;
        let mut filas = Vec::new();
        while let Some(fila) = rs.next()? {
            let mut s = String::from("{");
            for (i, c) in salida.iter().enumerate() {
                if i > 0 {
                    s.push(',');
                }
                s.push_str(&serde_json::to_string(c.nombre).unwrap_or_default());
                s.push(':');
                escribir_celda(&mut s, c.tipo, fila.get_ref(i)?);
            }
            s.push('}');
            filas.push(s);
        }
        Ok(filas)
    })?;

    let n = filas.len();
    let rango = if n == 0 {
        "*/*".to_owned()
    } else {
        format!(
            "{}-{}/*",
            consulta.desplazamiento,
            consulta.desplazamiento + n as u64 - 1
        )
    };
    if accept.is_some_and(|a| a.contains(ACCEPT_OBJETO)) {
        if n != 1 {
            return Err(ErrorRest::cardinalidad(n));
        }
        return Ok(Respuesta {
            estado: 200,
            content_type: CONTENT_TYPE_OBJETO,
            content_range: Some(rango),
            cuerpo: filas.into_iter().next().unwrap_or_default(),
            extra: Vec::new(),
        });
    }
    Ok(Respuesta {
        estado: 200,
        content_type: CONTENT_TYPE_JSON,
        content_range: Some(rango),
        cuerpo: format!("[{}]", filas.join(",")),
        extra: Vec::new(),
    })
}
