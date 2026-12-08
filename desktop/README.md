# Chambapp escritorio (Rust)

La edición local de Chambapp sin Docker: un único proceso Rust que sirve la web local, la API REST
compatible con PostgREST y el MCP, con los datos en SQLite. Es el trabajo de
[PLAN-16](../docs/planes/PLAN-16.md); este directorio contiene el **hito 1** (esqueleto, sin lógica de
datos todavía). La especificación de comportamiento es la edición Docker (`docker/`).

## Crates (`crates/`)

| Crate | Contenido hoy | Contenido previsto |
| --- | --- | --- |
| `chambapp-core` | `datos::DirectorioDatos`: directorio de datos privado (solo propietario) con cerrojo exclusivo `chambapp.lock` (`fs4`) | SQLite, migraciones, repositorios, RPC |
| `chambapp-rest` | vacío documentado | gramática PostgREST mínima y contrato de errores |
| `chambapp-mcp` | vacío documentado | el MCP portado a Rust, servido en `/mcp` |
| `chambapp-server` | axum con **todas** las reglas de `docker/web/default.conf.template` (Host, Origin, cabeceras, CSP, límites, caché, SPA, `/downloads/`); `/rest/v1/*` y `/mcp` responden 503 | enrutar a core/rest/mcp |
| `chambapp-servidor-cli` | binario `chambapp-servidor` (clap, `tracing`) | — |

La app Tauri (`app/`) llega en la fase 2.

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

## Seguridad y CI

`deny.toml` configura `cargo deny` (licencias compatibles con AGPL-3.0-or-later, avisos, orígenes solo
crates.io). El CI (`.github/workflows/ci.yml`) ejecuta los jobs `desktop` (Windows y Ubuntu 22.04) y
`desktop-seguridad` (`cargo deny check` y `cargo audit`).
