# Conformidad HTTP (PLAN-16, hito 0b)

Captura el contrato HTTP real de la edición Docker (nginx + PostgREST v13.0.7 + MCP) para comparar después el
servidor Rust contra él. Los estados, cabeceras y cuerpos de `capturas/` salen del servidor real; nada se supone.

## Uso

```
npm run conformance -- --contra docker                  # compara con capturas/ (exit 1 si hay diferencias)
npm run conformance -- --contra docker --grabar         # regraba capturas/ con lo que responde Docker
npm run conformance -- --contra url=http://127.0.0.1:47891   # un servidor ya en marcha
npm run conformance -- --contra rust:./target/release/chambapp-servidor   # el ejecutor gestiona el proceso
npm run conformance:cobertura                           # regenera cobertura.md; exit 1 si hay huecos
```

Opciones: `--escenario <texto>`, `--categoria <a-f>`, `--listar`, `--verbose`, `--bajar` (con `docker`, tira la
pila al terminar; por defecto la deja arriba), `--cargador docker-import|cli:<ruta>`, `--datos <dir>`,
`--dist <dir>` y `--sin comandos,importar,sql`.

`--contra docker` usa la pila de `tools/e2e/stack.mjs` (puerto 47890, volumen propio) y la levanta si no
responde. Nunca toca el puerto 47800 ni el volumen de la instalación real (el ejecutor se niega a usar 47800).
**Cada escenario machaca los datos de esa pila**: no lo ejecutes a la vez que Playwright (`npm run e2e`).

## Estado limpio

Antes de cada escenario se carga la copia vacía de referencia (un perfil con valores fijos), de modo que cada
escenario es independiente y el orden no importa. Los identificadores sembrados son fijos
(`a0000000-0000-4000-8000-<12 hex>`). Lo que el servidor genera (ids, marcas de tiempo) es aleatorio, de ahí la
normalización. Los escenarios que cambian cosas fuera de la copia (usuarios extra por SQL) las deshacen en
`finalizar`, que se ejecuta en un `finally`.

## Semillas y API pública

- **Semilla**: dato declarativo (filas por tabla, en el formato `chambapp-servidor-datos` v1). Los escenarios
  de lectura (incluidos los de más de 1000 filas) dependen solo de semillas, nunca de comandos RPC.
- **API pública**: lo que se prueba. La importación pública tiene sus propios escenarios (categoría e).
- Cargadores de semillas:
  - `docker-import` (por defecto, también con `url=`): `chambapp_copia_importar`.
  - `cli:<ruta>`: `<ruta> fixture cargar <semilla.json> --datos <dir>`. Solo funciona con el servidor **parado**
    (el directorio de datos tiene bloqueo exclusivo), así que no sirve con `url=`.
- `--contra rust:<binario>` ejecuta por escenario: directorio temporal, `fixture cargar <semilla.json> --datos

<dir>`, arranque de `<binario> --datos <dir> --puerto <libre> --dist <dist>`, peticiones, parada del servidor y
  borrado del directorio. Los escenarios con `requiere: ['sql']` (fixtures por SQL) solo se ejecutan contra Docker;
  `--sin comandos,importar,sql` omite los que necesiten una capacidad que el servidor aún no tiene.
- `--contra url=…` sirve para un servidor ya en marcha: las semillas se cargan por la importación pública.

## Normalización (`lib/normalizar.mjs`)

- UUID generados: `<uuid:N>` por orden de primera aparición. Marcas de tiempo generadas: `<ts:N>`, una por valor
  distinto; el mismo valor crudo da la misma marca, también dentro de una petición. Dos relojes del servidor que
  coincidan al microsegundo compartirían marca (riesgo aceptado, comentado en el código).
- Las marcas que escribe el propio escenario (semillas, cuerpos) se conservan literales. Las peticiones de "eco"
  (`eco: true`) no registran sus valores como escritos por el escenario.
- Las marcas generadas en respuestas se validan con el formato de PostgREST
  (`2026-12-08T09:15:00.123456+00:00`); los instantes en texto PG dentro de mensajes de error son `<ts-pg>`.
- Puerto: `:<puerto>`. Se comparan los JSON ya interpretados, con claves ordenadas al grabar.
- Se registran el estado HTTP y las cabeceras relevantes (content-type, content-range, cabeceras de seguridad y
  CSP, etc.). Cuerpos de petición de más de 20 KB y escenarios largos se resumen.
- En los ciclos exportar → importar → exportar cada backend comprueba por sí mismo que las marcas de las filas
  son idénticas antes y después (`comprobar`).

## Escenarios (`escenarios/*.mjs`)

| Categoría | Contenido                                                                  |
| --------- | -------------------------------------------------------------------------- |
| a         | consultas REST de la app, la extensión y el MCP; cardinalidad; paginación  |
| b         | reglas de nginx: Host, Origin, cabeceras, estáticos, SPA                   |
| c         | las 37 `CommandAction` vía `rpcForAction` y la generación (409)            |
| d         | códigos de error (operar, imputaciones, notas, bóveda, SQL, traspasos D10) |
| e         | copias: exportar/importar, rechazos `COPIA_INVALIDA`, carreras, D10        |
| f         | MCP: `tools/list` y una llamada por herramienta                            |

Para añadir uno: crea `escenarios/<cat><nn>-<nombre>.mjs` con `export default { nombre, categoria, descripcion,
semilla?, preparar?, peticiones, comprobar?, finalizar?, mascaras?, requiere? }` (`nombre` = nombre del fichero).
`semilla` es un objeto o `({copia, filas, uuid, USUARIO}) => copia`. `peticiones` es un array (o `(ctx) => array`)
de especificaciones (`ctx.get`, `ctx.accion`, `ctx.rpc`, `ctx.mcpHerramienta`, …), funciones
`(ctx, crudos) => spec` o `{paso: async (ctx, crudos) => …}`. Cada especificación admite `id`, `origen`, `host`,
`generacion`, `captura` (`estado`, `resumen` o `completa`), `sinOrden`, `canon`, `mascaras`, etc. (ver
`run.mjs`). Después: `npm run conformance -- --contra docker --grabar --escenario <nombre>`, revisa la captura y
ejecuta `npm run conformance:cobertura`.

## Cobertura (`cobertura.mjs`, `inventario.mjs`)

`inventario.mjs` lista las consultas (§1.1–§1.3), las acciones (leídas de `CommandAction`), las herramientas MCP
(leídas de `tools/mcp/tools.ts`) y los códigos de error con su clasificación: **HTTP**, **fixture** (necesita SQL)
o **inalcanzable** (con razón escrita). `cobertura.mjs` lo cruza con `capturas/`, escribe `cobertura.md` y sale con
1 si algo no tiene escenario ni clasificación, o si el inventario del plan menciona un código sin clasificar.
