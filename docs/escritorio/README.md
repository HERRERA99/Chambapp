# Chambapp escritorio

La app de escritorio es **la edición local de Chambapp sin Docker**: el mismo bundle web que sirve
`docker/web`, en la misma dirección (`http://127.0.0.1:47800`), con las mismas comprobaciones de
seguridad y la misma API, pero en **un único ejecutable** (Tauri 2 + Rust) y con los datos en
**SQLite**. Es el trabajo de [PLAN-16](../planes/PLAN-16.md); este documento describe la app
(hito 7). El código está en `desktop/app/`; los crates del servidor y del núcleo en `desktop/crates/`
(ver [`desktop/README.md`](../../desktop/README.md)).

> Estado: el hito 7 aporta la ventana, la bandeja y el arranque. Las escrituras de la API (RPC) y el MCP
> llegan en los hitos 3 a 8, por lo que hoy la app **lee** pero todavía no guarda cambios.

## Arquitectura

```mermaid
flowchart LR
    subgraph Proceso["chambapp-desktop (un solo proceso)"]
        direction TB
        APP["App Tauri<br/>ventana, bandeja,<br/>menús, instancia única"]
        SRV["chambapp-server (axum)<br/>127.0.0.1:puerto<br/>dist/ incrustado"]
        NUC["chambapp-core + chambapp-rest<br/>SQLite (un escritor, lectores WAL)"]
        APP -- "arranca en proceso" --> SRV
        SRV --> NUC
        APP -- "lectura de solo lectura:<br/>tarea en curso" --> NUC
        APP -- "estado compartido:<br/>ventana capaz de notificar" --> SRV
    end
    WV["Ventana (webview)<br/>URL externa http://127.0.0.1:puerto/<br/>sin IPC salvo notificaciones"] -- HTTP --> SRV
    NAV["Navegador + extensión<br/>(Odoo/Hera, recordatorios)"] -- "HTTP, Origin de extensión" --> SRV
    DATOS[("Directorio de datos<br/>chambapp.db + chambapp.lock")] --- NUC
```

- **Un solo dueño de los datos.** Al arrancar se toma el cerrojo exclusivo del directorio de datos
  (`chambapp.lock`). Una segunda ejecución de la app no llega a tocarlos: `tauri-plugin-single-instance`
  enfoca la ventana existente y termina. Si los datos los tiene otro programa (por ejemplo
  `chambapp-servidor`), un diálogo dice "Chambapp ya está abierto" y la app sale.
- **Mismo código que `chambapp-servidor`.** La app reutiliza la librería `chambapp-server` (reglas de nginx,
  `/rest/v1`, estáticos) y el núcleo; el binario `chambapp-servidor` sigue existiendo para CI, pruebas y WSL
  sin interfaz gráfica.
- **`dist/` incrustado.** Con la feature `incrustar` la web local (app + extensión, construida con
  `node tools/build-local-web.mjs`) va dentro del binario. Sin ella, la app (solo desarrollo) usa la
  carpeta de la variable `CHAMBAPP_DIST`.

## Instalación prevista

Los instaladores se producen en el hito 9 (firma y publicación); la configuración está lista en
`desktop/app/tauri.conf.json`.

- **Windows 11**: instalador NSIS (por usuario) y MSI, con WebView2 incluido (`offlineInstaller`, sin
  descargas durante la instalación). Se publicará también en la Microsoft Store. Inicio opcional con el
  sistema desde la bandeja.
- **Linux y WSL**: paquetes `.deb` y `.rpm` que instalan `chambapp-desktop` y también `chambapp-servidor`
  (`/usr/bin`). Dependencia: WebKitGTK 4.1 (en Ubuntu 22.04 o superior: `libwebkit2gtk-4.1-0`). En WSL se
  necesita WSLg para la ventana; sin él, usa `chambapp-servidor` y abre `http://127.0.0.1:47800/` en el
  navegador de Windows (el reenvío de `localhost` de WSL2 lo permite).

Para construir en local (necesita `cargo install tauri-cli --version "^2" --locked` solo para empaquetar):

```sh
node tools/build-local-web.mjs                      # raíz del repo: genera dist/
cd desktop
cargo build --release -p chambapp-servidor-cli --features incrustar   # lo que instalan deb/rpm
cargo tauri build --features incrustar -- --manifest-path app/Cargo.toml   # desde desktop/app
```

Sin empaquetar: `cargo build --release -p chambapp-desktop --features incrustar,custom-protocol`.
El icono sale de `public/brand/favicon.svg` con `npx @tauri-apps/cli icon public/brand/favicon.svg -o desktop/app/icons`.

## Datos y registros

| | Windows | Linux |
| --- | --- | --- |
| Datos (`chambapp.db`, `chambapp.lock`) | `%APPDATA%\Chambapp\data` | `~/.local/share/Chambapp` |
| Configuración (`config.toml`) | `%APPDATA%\Chambapp\config` | `~/.config/Chambapp` |
| Registros (`chambapp.AAAA-MM-DD.log`) | `%LOCALAPPDATA%\io.github.herrera99.chambapp\logs` | `~/.local/share/io.github.herrera99.chambapp/logs` |

- Los registros usan `tracing` con **rotación diaria** y se conservan 14 días; el nivel se cambia con la
  variable `RUST_LOG`.
- `config.toml` admite `puerto = 47800`. Si se elige otro puerto en el diálogo de puerto ocupado, se guarda
  ahí.
- El menú **Ayuda** abre la carpeta de datos y la de registros y muestra la **versión**: versión de la app,
  dirección local, digest SHA256 del `dist/` (`BUILD-DIGEST.txt`) y si está **firmado** (la copia de
  Firefox de la extensión incluida, `downloads/extension.json`, está firmada por Mozilla). Un `dist/` de
  desarrollo puede estar sin firmar.
- El directorio de datos es privado (DACL solo del usuario en Windows, 0700 en Unix).

## Puerto ocupado

El puerto por defecto es **47800** (la extensión lo usa sin configurar). Si no se puede abrir:

1. Si en ese puerto responde `POST /rest/v1/rpc/chambapp_copia_estado`, es **otra instalación de Chambapp**
   (probablemente la edición Docker): un diálogo lo explica y ofrece detenerla o elegir otro puerto.
2. Si no, un diálogo propone otro puerto libre.

Cambiar de puerto **cambia el origen** de la app: se pierden `localStorage` e intenciones pendientes de
la ventana (la base de datos no se toca) y la extensión, que usa 47800, deja de encontrarla hasta que se
configure. Por eso el diálogo lo avisa.

## Ventana, bandeja y menús

- La ventana carga la URL externa `http://127.0.0.1:<puerto>/` y recuerda posición y tamaño
  (`tauri-plugin-window-state`).
- **Bandeja** (D4, solo muestra): "Abrir Chambapp", tarea en curso y tiempo (lectura de solo lectura de
  `partes_detalle` con `fin_en` nulo, cada 30 s), "Abrir en el navegador", "Iniciar con el sistema" (D5,
  apagado por defecto; arranca con `--en-bandeja`, sin mostrar la ventana) y "Salir".
- **Cerrar la ventana**: en Windows se queda en la bandeja; en Linux, si no se puede crear la bandeja
  (WSLg no la tiene), cerrar = salir.
- **Actualizaciones** (Windows): `tauri-plugin-updater` está registrado y configurado en
  `tauri.conf.json` con una clave pública **de ejemplo** (`PLACEHOLDER-…`) y
  `createUpdaterArtifacts: false`. La clave real, la firma y `latest.json` son el hito 9.
- **CSP**: la CSP de `tauri.conf.json` solo afecta a las páginas locales de la app (la ventana de elegir
  puerto). La ventana principal carga una URL externa, así que no le aplica: manda la CSP que envía el
  servidor (`chambapp-server`, idéntica a la de nginx).

## Extensión y "Abrir en el navegador"

La extensión inyecta su puente en las pestañas del navegador; en la webview de Tauri no hay extensiones.
Por eso la ventana no puede enviar a Odoo/Hera. **Abrir en el navegador** (menú de la ventana y de la
bandeja) abre `http://127.0.0.1:<puerto>/` en el navegador predeterminado, donde la extensión sí funciona
(D9). La API sigue siendo la misma para la extensión: conecta a `127.0.0.1:47800` como con Docker.

## Recordatorios (D9)

Un solo emisor de recordatorios, sin perder avisos:

- La webview usa el polyfill de `tauri-plugin-notification`: **todas** las notificaciones pasan por el lado
  nativo. Para ello la ventana principal recibe, en tiempo de ejecución y **limitada a su origen**, una
  capability con solo `notification:allow-notify`, `allow-is-permission-granted` y `allow-request-permission`.
  Cualquier otro comando de Tauri queda inaccesible a la página.
- El lado nativo mantiene el estado **ventana capaz de notificar** = webview viva (también oculta en la
  bandeja) y permiso de notificaciones concedido (en escritorio siempre lo está). Se recalcula al cargar la
  página, al destruir la ventana y cada 30 s.
- Mientras es cierto, el servidor añade `X-Chambapp-Emisor-Recordatorios: escritorio` a **todas** las
  respuestas a peticiones con `Origin` `chrome-extension://…` o `moz-extension://…`, y la extensión deja
  de emitir. Sin ventana capaz (app sin webview, o `chambapp-servidor`), no se envía y emite la extensión.
- Limitación conocida: el lado nativo no sabe si el espacio de trabajo de la página está cargado para la
  generación vigente; basta con que la página haya cargado. La corrección de la extensión (guardar la
  cabecera con caducidad de 2 minutos y consultarla al mostrar) es un cambio compartido aparte.

## Seguridad del puerto local

- El servidor escucha **solo en `127.0.0.1`** y rechaza cualquier `Host` que no sea `127.0.0.1:<puerto>` o
  `localhost:<puerto>` (protección frente a DNS rebinding).
- `/rest/v1/` solo admite `Origin` vacío, la propia app o la extensión de Chambapp; `/mcp` rechaza cualquier
  origen web o de extensión. Sin CORS.
- `Authorization` y `apikey` se descartan: no hay usuarios ni claves; la barrera es que solo el equipo local
  llega al puerto y que el directorio de datos es privado. Cualquier **proceso local del mismo equipo** puede
  hablar con la API (como con Docker): no la expongas con túneles ni reenvíos de puerto.
- La ventana principal no tiene IPC de Tauri salvo el de notificaciones indicado arriba.
