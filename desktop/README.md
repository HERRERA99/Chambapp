# Chambapp escritorio (Rust)

La edición local de Chambapp sin Docker: un único proceso Rust que sirve la web local, la API REST
compatible con PostgREST y el MCP, con los datos en SQLite. Es el trabajo de
[PLAN-16](../docs/planes/PLAN-16.md); este directorio contiene los **hitos 1 a 5** (esqueleto; esquema SQLite, migraciones y
lecturas REST; `chambapp_operar` con el marco de escritura). La especificación de comportamiento es la edición Docker (`docker/`).

## Crates (`crates/`)

| Crate | Contenido hoy | Contenido previsto |
| --- | --- | --- |
| `chambapp-core` | `datos::DirectorioDatos` (directorio privado + cerrojo `chambapp.lock`), esquema SQLite (`migraciones/0001_inicial.sql`), migraciones con instantánea, conexiones (escritor único + lectores), `Reloj`/`GeneradorId` inyectables, catálogo de relaciones, redondeo de duraciones | `marco`, `repo`, `validar`, `rpc` (hito 3); notas, bóveda, copias... (hitos 4-6) |
| `chambapp-permisos` | DACL del directorio de datos en Windows (comprobar y reparar); es el único crate con `unsafe` (aislado en `windows_impl.rs`) | — |
| `chambapp-rest` | gramática PostgREST cerrada (§1.4), ejecución sobre las 16 tablas y las 8 vistas, `Content-Range`, `.single()`, errores con el cuerpo de PostgREST, RPC `chambapp_copia_estado` | `chambapp_operar` y los errores de escritura (hito 3); resto de RPC (hitos 4-6) |
| `chambapp-mcp` | vacío documentado | el MCP portado a Rust, servido en `/mcp` |
| `chambapp-server` | `config` (config.toml y directorios), `emisor` (estado «ventana capaz de notificar», D9), axum con **todas** las reglas de `docker/web/default.conf.template` (Host, Origin, cabeceras, CSP, límites, caché, SPA, `/downloads/`); `/rest/v1/*` se sirve desde el núcleo (`Authorization`/`apikey` se ignoran); `/mcp` responde 503 | enrutar `/mcp` |
| `chambapp-servidor-cli` | binario `chambapp-servidor` (clap, `tracing`) | — |

La app Tauri (`app/`, crate `chambapp-desktop`, hito 7) se describe más abajo.

## Compilar y probar

La versión de Rust está fijada en `rust-toolchain.toml` (rustup la instala sola).

```sh
cd desktop
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Las pruebas de `crates/server/tests/reglas_nginx.rs` comprueban una a una las reglas de nginx y leen
cabeceras y el cuerpo del 503 de `/mcp` directamente de la plantilla `default.conf.template`, de modo que
si una cambia sin la otra, fallan.

## Ejecutar el servidor sin ventana

Primero la web (en la raíz del repositorio): `node tools/build-local-web.mjs` genera `dist/` (app +
extensión) y `dist/BUILD-DIGEST.txt` con el SHA256 del árbol.

```sh
cd desktop
cargo run -p chambapp-servidor-cli -- --dist ../dist --datos ./datos-dev
# http://127.0.0.1:47800/
```

- `--puerto <n>`: por defecto el `puerto` de `config.toml` (directorio de configuración de la app) o 47800.
- `--datos <dir>`: directorio de datos; por defecto el de la app en el sistema. Se crea privado (0700 en
  Unix) y solo un proceso puede tenerlo abierto (si no, sale con "Chambapp ya está abierto con estos datos").
- `--dist <dir>`: web ya construida, para desarrollo. Con `--features incrustar` el binario lleva `dist/`
  incrustado (`rust-embed`) y no hace falta.

Escucha **solo** en `127.0.0.1`.

## Escrituras: marco, repositorios y errores (hito 3)

Es la base de los hitos 4-6. **Toda RPC de escritura** se ejecuta con `BaseDatos::escribir_rpc(generacion, |ctx| ...)`
(`core/src/marco.rs`), en este orden: cerrojo de instalación compartido -> reserva del escritor -> `BEGIN IMMEDIATE`
-> lectura y comparación de `X-Chambapp-Generacion` **dentro** de la transacción (409 `PT409 GENERACION_CAMBIADA`)
-> cuerpo de la RPC -> validaciones diferidas (`validar_arbol`, `validar_configuracion`, encoladas por los repositorios
con `ctx.encolar_*`) -> `COMMIT` duradero -> solo entonces se responde.

- **Repositorios** (`core/src/repo/`): `perfiles`, `proyectos`, `tareas`, `configuraciones`, `jornadas`, `partes`,
  `imputaciones_odoo`, `operaciones` (registro del cronómetro). Son la única vía de escritura. Trabajan con `Fila`
  (valores en el orden del catálogo, `a_json()` = `to_jsonb`, `a_registro()` = `Failing row contains (...)`). Cada
  escritura sigue el orden de Postgres: triggers `BEFORE` por nombre (en `partes`, `sincronizar_imputacion_odoo`
  **antes** que `validar_fila`) -> `NOT NULL` -> `CHECK` por orden alfabético (regex de Odoo en Rust) -> EXCLUDE y únicos
  parciales -> `AFTER` -> diferidos. Los CHECK de SQLite son solo una segunda red.
- **Validadores** (`core/src/validar/`): `fila` (`validar_fila`), `arbol`, `configuracion` (+ `validar_dia_nuevo`),
  `odoo_url` (`odoo_url_valida`, `T[0-9]+`), `zona` (`chrono-tz`: zonas IANA, fecha local, lunes ISO).
- **Errores** (`core/src/rpc/error.rs` -> `ErrorRest::de_rpc`): `raise exception` -> 400 `P0001` con el código en
  `message`; `42501` (perfil) -> 401; `23505`/`23503` -> 409; `23514`, `23502`, `23P01` y errores de tipo
  (`22P02`, `22007`, `22008`, `22003`, `22023`) -> 400, con el nombre de la restricción y `details` de Postgres.
  `ErrorRpc::NoImplementada` (501 `CHAMBAPP501`) queda para acciones reconocidas aún sin portar (ahora ninguna).
- **Textos de Postgres**: `core/src/pg.rs` (conversiones `::uuid`, `::integer`, `::boolean`, `::date`,
  `::timestamptz`) y `core/src/jsonb.rs` (texto y orden de claves de `jsonb`, igualdad semántica).
- **Para añadir una RPC**: función en `core/src/rpc/<modulo>.rs` que recibe `&Ctx` y solo escribe vía `repo::*`;
  se enruta desde `chambapp-rest` y se llama con `escribir_rpc`. Pruebas: `crates/rest/tests/operar*.rs` y
  `propiedades.rs`; conformidad: `node tools/conformance/run.mjs --contra rust:./desktop/target/debug/chambapp-servidor.exe --categoria c`
  (binario con `--features fixtures`).

## Fichajes, descansos, calendario e imputaciones (hito 4)

- **`chambapp_operar`**: `fichar_entrada`, `fichar_salida`, `crear_fichaje`, `editar_fichaje` y `eliminar_fichaje`
  (`core/src/rpc/fichajes.rs`, repositorio `repo/fichajes.rs`, `validar::fila::fichaje` = `validar_fichaje`,
  idempotencia en `privado_operaciones_fichajes`). `EXCLUDE fichajes_usuario_id_tstzrange_excl` antes que el único
  parcial `un_fichaje_abierto_por_usuario`: dos fichajes abiertos dan `23P01`, no `23505` (como Postgres).
- **`chambapp_descansos`** (`guardar_descanso`, `eliminar_descanso`; `descansos_sin_solape`),
  **`chambapp_calendario`** (`guardar_ausencia`, `eliminar_ausencia`, `sincronizar_festivos`; trigger
  `ausencias_version`) y **`chambapp_imputaciones`** (`imputar_partes`, `deshacer_imputacion`; reutilizan
  `sincronizar_/limpiar_imputacion_odoo` de `repo::partes`). Las tres se enrutan en `chambapp-rest` con la misma
  firma `(p_accion, p_datos)` que `chambapp_operar`.
- Rarezas conservadas: `chambapp_calendario` no bloquea el perfil y su mensaje `Ausencia no disponible` es literal;
  las violaciones de restricción de `ausencias` salen **sin `details`** (RLS + invoker en Postgres);
  `22008` por mes fuera de rango lleva el `hint` del `datestyle`; los reintentos de descansos solo comparan el
  intervalo (no la nota).

## Bóveda, notas, notas de tarea y credenciales (hito 5)

- **`chambapp_boveda`** (`crear_boveda`, `cambiar_clave`, `restablecer_boveda`; `core/src/rpc/boveda.rs`, repo
  `bovedas`), **`chambapp_notas`** (`guardar_nota`, `eliminar_nota`), **`chambapp_notas_tarea`**
  (`guardar_notas_tarea`; `core/src/rpc/notas.rs`, repo `notas` con `nota_proyectos` y `nota_tareas`) y
  **`chambapp_credenciales`** (`guardar_credencial`, `eliminar_credencial`; repo `credenciales`). Se enrutan en
  `chambapp-rest` con la firma `(p_accion, p_datos)`. El servidor **nunca descifra**: guarda y devuelve el sobre
  `v1.<iv>.<datos>` que cifra la app; solo comprueba el formato (`validar::cifrado`: `^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$`),
  los máximos (bóveda 200 octetos, credencial 262144, nota cifrada 1 400 000, nota en claro 1 000 000), la sal
  (22 caracteres) y las iteraciones (100 000-10 000 000).
- **Triggers** (`validar::enlaces`): `notas_cifrado_obligatorio` es de **solo escritura** (lo ejecutan `repo::notas::insertar/actualizar`;
  las notas en claro ya guardadas conviven con la bóveda y solo se rechazan al volver a escribirlas, y la importación de
  copias del hito 6 no lo aplicará); `enlace_propio` (`ENLACE_AJENO`) en `nota_proyectos`, `nota_tareas` y
  `credenciales`; `actualizar_version_nota` (`repo::notas::version_nota`, también para credenciales). Los `CHECK` con
  regex (`bovedas_sal_check`, `bovedas_clave_envuelta_check`, `notas_contenido_o_cifrado`, `credenciales_cifrado_check`)
  se comprueban en Rust con el nombre de Postgres.
- Rarezas conservadas: en `chambapp_notas`, `chambapp_credenciales` y `chambapp_boveda` el `id`/`generacion` se valida
  **antes** que la acción (acción desconocida + id inválido = `*_DATOS_INVALIDOS`); `p_accion` nulo en `chambapp_boveda` no da
  `ACCION_NO_ADMITIDA`, sigue por `cambiar_clave`; `p_datos ? 'cifrado'` (aunque valga `null`) elige la rama cifrada;
  vínculos ordenados y sin repetidos, ids desconocidos admitidos (proyectos y tareas que viven en el navegador) y
  ajenos o borrados rechazados; un reintento solo devuelve la fila guardada si es idéntico (`NOTA_ID_REUTILIZADO`,
  `CREDENCIAL_ID_REUTILIZADO`; `crear_boveda` idéntica devuelve la bóveda, distinta `BOVEDA_EXISTENTE`);
  `restablecer_boveda` borra credenciales, notas cifradas y bóveda y comprueba `confirmacion` antes que la generación;
  `guardar_notas_tarea` valida la lista (<= 200, `texto` 1-4000 caracteres) **después** de la acción y **antes** de buscar la tarea.
- Pruebas: `crates/rest/tests/boveda_notas.rs` (50 pruebas por acción y por código de error); conformidad c04, d03 y d04.

## Esquema, migraciones y datos (hito 2)

**Esquema.** `crates/core/migraciones/0001_inicial.sql` crea, en tablas `STRICT`, las 16 tablas del
§5 (las privadas con prefijo `privado_`), `instalacion` y las 8 vistas. Tipos: instantes como entero en
microsegundos UTC, fechas `YYYY-MM-DD` en texto, booleanos 0/1, JSON en texto, uuid en minúsculas.
Tiene PK/UNIQUE/FK, CHECK simples, índices y los dos únicos parciales `un_fichaje_abierto_por_usuario` y
`un_cronometro_por_usuario`. Lo que SQLite no expresa (regex, EXCLUDE, triggers) queda como
`TODO(hito 3/4/5)` en el propio SQL.

**Migraciones** (`rusqlite_migration`, `user_version`). Antes de migrar una base existente se hace una
instantánea coherente con la API de backup (`<db>.v<a>-a-v<b>-<µs>.bak`, se conserva), se ejecuta
`PRAGMA integrity_check` y se cuentan las filas por tabla; la migración es transaccional y si falla la base
queda intacta. Una base de versión superior a la conocida se rechaza.

**Conexiones.** Un único escritor tras un `Mutex` (WAL, `foreign_keys=ON`, `synchronous=FULL`,
`busy_timeout`), lectores de solo lectura y un `RwLock` de instalación (compartido para leer/escribir,
exclusivo para importar). Orden de bloqueo: instalación, escritor, `BEGIN IMMEDIATE`. Una base nueva recibe
la fila de `instalacion` y el perfil por defecto `00000000-0000-4000-8000-000000000001`.

### Gramática REST (`chambapp-rest`)

Cerrada: lo que no está aquí responde 400 `PGRST100`. `select=*` o columnas planas; filtros `eq`, `gte`,
`lt`, `is.null` e `in.(...)` por columna (varios se combinan con AND); un único `or=(col.op.v,...)`;
`order=col[.asc|.desc]` (nulos explícitos como Postgres: `ASC NULLS LAST`, `DESC NULLS FIRST`); `limit` y
`offset` enteros (tope 1000, `Content-Range`). `Accept: application/vnd.pgrst.object+json` devuelve un
objeto (406 `PGRST116` si no hay exactamente una fila). Tabla desconocida: 404 `PGRST205`; RPC desconocida:
404 `PGRST202`. Orden de nulos explícito como en Postgres.

Escrituras: sobre tablas y vistas, 401 `42501` con `WWW-Authenticate: Bearer` (como Docker); sobre
`ausencias`, 405 `PGRST105` (desviación D10 aceptada). Las escrituras reales llegan por RPC (hito 3).

Diferencias conocidas con Docker: `like`, `select` con embebidos y `limit` no numérico dan 400 aquí y 200
allí (gramática cerrada); la pista de similitud de `PGRST205` es `null`; el orden de texto usa la colación
`chambapp_pg`, una aproximación de `en_US.utf8`; las duraciones de las vistas se emiten en segundos sin
ceros finales (`3600`, no `3600.000000`).

### Cargador de fixtures (solo pruebas)

Existe solo con la feature `fixtures`, no en las compilaciones distribuidas:

```sh
cargo build -p chambapp-servidor-cli --features fixtures
chambapp-servidor fixture cargar copia.json --datos <dir>
```

Es **offline**: exige un directorio de datos sin uso, toma el cerrojo exclusivo y falla si está tomado. Flujo:
directorio temporal, cargar, arrancar el servidor, probar, parar y descartar. Formato
`chambapp-servidor-datos` v1; las filas se insertan tal cual en una transacción, se comprueban las claves
foráneas y se rota la generación.

### Permisos del directorio de datos

- **Windows.** Antes de abrir SQLite o crear instantáneas se comprueba la DACL *efectiva* del directorio
  (el de por defecto o el de `--datos`, exista o no). Solo se admite el usuario actual y, si se heredan,
  SYSTEM y Administradores (decisión: son entidades de confianza del sistema que ya pueden leer cualquier
  fichero). Si hay otros accesos se repara (DACL protegida, sin herencia, solo usuario actual + SYSTEM) y, si
  no se puede, el arranque falla con un mensaje claro. Los ficheros de la base heredan la DACL. El código
  `unsafe` de la API Win32 (crate `windows`) está aislado en `crates/permisos/src/windows_impl.rs`; el
  análisis de la DACL (SDDL) es código seguro con pruebas.
- **Unix.** Directorio 0700 y ficheros 0600: base SQLite, `-wal`/`-shm` e instantáneas.

## Seguridad y CI

`deny.toml` configura `cargo deny` (licencias compatibles con AGPL-3.0-or-later, avisos, orígenes solo
crates.io). El CI (`.github/workflows/ci.yml`) ejecuta los jobs `desktop` (Windows y Ubuntu 22.04) y
`desktop-seguridad` (`cargo deny check` y `cargo audit`).

## App de escritorio (hito 7)

`app/` es la app Tauri 2 (`chambapp-desktop`): toma el directorio de datos, arranca en proceso el
servidor (`chambapp-server` con el `dist/` incrustado), abre una ventana a `http://127.0.0.1:<puerto>/`
sin IPC expuesto a la página (solo el permiso de notificación, limitado a ese origen), bandeja,
instancia única, autoarranque opcional y menú Ayuda. Documentación completa, con el diagrama de
arquitectura: [`docs/escritorio/README.md`](../docs/escritorio/README.md).

```sh
node tools/build-local-web.mjs        # raíz: genera dist/ (app + extensión)
cd desktop
# desarrollo (sin incrustar): CHAMBAPP_DIST apunta al dist/
CHAMBAPP_DIST=../dist cargo run -p chambapp-desktop
# build real, con la web dentro del binario
cargo build --release -p chambapp-desktop --features incrustar,custom-protocol
```

- `incrustar` no es una feature por defecto: así `cargo clippy/test --workspace` funcionan en CI sin `dist/`.
- `custom-protocol` es obligatoria en las builds que se distribuyen (`cargo tauri build` la activa).
- La configuración de Tauri está en `app/tauri.conf.json` (identificador `io.github.herrera99.chambapp`,
  versión = la del `package.json` raíz; una prueba lo comprueba y `release-please` la actualiza). Updater
  con clave pública de ejemplo hasta el hito 9. Iconos generados con
  `npx @tauri-apps/cli icon public/brand/favicon.svg -o desktop/app/icons`.
- El job `desktop-build` de CI compila la app con el `dist/` real en Windows y Ubuntu 22.04.
