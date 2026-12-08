# PLAN-16 — Chambapp escritorio en Rust: la edición local sin Docker

Coordinación: Claude (planifica y construye). Revisión del plan e inspección final de cada PR: Codex.

Anexo con el inventario completo (API usada por cada cliente, tablas, restricciones, triggers, vistas,
funciones, códigos de error y tipos): [PLAN-16-inventario.md](PLAN-16-inventario.md).

## Objetivo

Una app de escritorio que es **exactamente la edición de `docker/web`**: el mismo bundle web
(`npm run build:local` + descargas de la extensión), servido en la misma dirección
(`http://127.0.0.1:47800`), con las mismas comprobaciones de seguridad y la misma API. Lo único que cambia es
lo que hay detrás: **un único ejecutable en Rust** sustituye a nginx + PostgREST + Postgres (y, según la
decisión D1, al contenedor MCP), con los datos en **SQLite**. Se publica en la **Microsoft Store** y como
paquete **Linux** instalable en **WSL**.

## Decisiones del usuario

1. Rust con **Tauri 2** para la ventana.
2. Datos en **SQLite gestionado desde Rust**.
3. Destinos: **Microsoft Store** y **Linux/WSL**.
4. La versión de escritorio es **la misma que `docker/web`**: mismo bundle, sin cambios de frontend para el
   escritorio, y mismo número de versión que la app.
5. **Todo planificado antes de migrar**: no se porta ninguna función hasta cerrar la Fase 0 (contrato
   capturado, pruebas de concepto superadas y este plan aprobado y revisado).
6. (Objetivo del 2026-12-08) **Paridad funcional completa con Docker**, con especial cuidado en el **MCP para
   VS Code/Copilot** y la **extensión de navegador**. **CI/CD con la seguridad al máximo**, **todo documentado**
   (proyecto open source) y bien organizado.
7. **Una sola rama de desarrollo** (`feat/escritorio-rust`) para todo este trabajo; los hitos son commits en esa
   rama y **una única PR a `main` al final**, cuando todo esté terminado y comprobado.
8. Organización del trabajo: Opus dirige (arquitectura, decisiones, revisión final), Sonnet coordina bloques,
   Haiku hace tareas sencillas, y Codex revisa el plan, inspecciona el código y descarga trabajo.

## Principio rector: Docker es la especificación

- La edición Docker se queda y es la **referencia**. El servidor Rust debe responder **igual** que nginx +
  PostgREST + Postgres a cada petición que hacen la app, la extensión y el MCP.
- "Igual" se comprueba, no se supone: una **suite de conformidad** lanza los mismos escenarios contra Docker y
  contra Rust y compara estado HTTP, cabeceras relevantes y cuerpo JSON.
- El frontend no se toca para el escritorio. Si algo del frontend no encaja (por ejemplo, textos que nombran
  Docker), se decide aparte (D2) y el cambio vale para las dos ediciones.

## Contexto verificado (resumen; detalle en el anexo)

- **Bundle de `docker/web`** (`docker/web/Dockerfile`): `npm run ext:pack:local` (con
  `VITE_EXTENSION_DEFAULT_BACKEND=local`) y después `npm run build:local` con las variables de Supabase vacías.
  El resultado (`dist/`, con `downloads/`) lo sirve nginx.
- **nginx** (`docker/web/default.conf.template`): `Host` debe ser `127.0.0.1:<puerto>` o
  `localhost:<puerto>`; en `/rest/` el `Origin` debe ser vacío, la propia app, la extensión de Chrome (id fijo
  `bpaahhebkaiaihnkjhgnkojhagpaepoc`) o cualquier `moz-extension://<uuid>`; en `/mcp` ningún origen de página ni
  de extensión; vacía `Authorization` y `apikey`; oculta las cabeceras CORS de PostgREST; cabeceras de
  seguridad y CSP; `client_max_body_size 64m`; caché de `/assets/` 1 año y `index.html` sin caché; fallback
  SPA; `/downloads/` con tipos `zip/xpi/json`; `/mcp` → 503 con JSON-RPC si el servicio no está.
- **PostgREST** (`docker/docker-compose.yml`): rol anónimo `authenticated`, sin JWT,
  `db-pre-request = chambapp_local.antes_peticion` (comprobación de la generación de datos), máx. 1000 filas,
  OpenAPI desactivado.
- **Superficie de la API**: por REST **solo lecturas** de 15 tablas/vistas con una gramática pequeña
  (`eq`, `gte`, `lt`, `is.null`, `in.(…)`, un `or`, `order`, `limit/offset`, objeto único). Todas las
  escrituras por 11 RPC (37 acciones de comando más las 3 de copias). Anexo §1–§2.
- **Lógica de datos**: estado final = 22 tablas, 8 vistas, 24 triggers, 48 funciones (~1 500 líneas de
  PL/pgSQL/SQL), 125 restricciones (incluidas 3 `EXCLUDE` de solapes y 2 índices únicos parciales). Anexo §5–§8.
- **Errores**: los clientes buscan un **código dentro de `message`** y deciden reintentos por **estado HTTP**.
  Anexo §3.
- **Pruebas existentes reutilizables**:
  - `e2e/flujos.spec.ts` (10 pruebas Playwright) ya corre contra una URL (`tools/e2e/stack.mjs`, puerto 47890):
    se podrá lanzar **sin cambios** contra el servidor Rust.
  - `tools/mcp/smoke.mjs` corre contra `CHAMBAPP_URL`: ídem.
  - `tools/db-tests/*.mjs` (~97 comprobaciones) prueban el SQL directamente: no sirven contra Rust, pero son
    la lista de casos a convertir en escenarios HTTP.
  - `tests/localEngine.test.ts` y `src/lib/local/engine.ts`: port en TS de `operar`/`imputaciones` con los
    mismos códigos; referencia adicional para el port.
- **MCP local**: `tools/mcp` (Node, ~2 200 líneas, 38 herramientas) habla PostgREST por HTTP; en Docker es su
  propio contenedor publicado en `/mcp`.
- `desktop/` (sin versionar) solo contiene restos de un prototipo Electron (sin código fuente).

## Arquitectura

### Equivalencias Docker → escritorio

| Docker | Escritorio |
| --- | --- |
| `web` (nginx + `dist/`) | `chambapp-server` (axum) con `dist/` **incrustado** en el binario (`rust-embed`) |
| `api` (PostgREST) | `chambapp-rest`: parser de la gramática del anexo §1.4 y serializador de respuestas/errores |
| `db` (Postgres + PL/pgSQL) | `chambapp-core`: SQLite (`rusqlite`, `bundled`) + dominio en Rust |
| `migrate` | migraciones `rusqlite_migration` al arrancar, precedidas de una instantánea consistente (API de copia de SQLite) verificada |
| `mcp` (Node) | `chambapp-mcp`: el MCP portado a Rust (`rmcp`), servido en `/mcp` del mismo proceso (D1) |
| `docker compose up` | `chambapp-desktop` (Tauri): arranca el servidor, abre la ventana, bandeja |
| volumen `chambapp-local-data` | `chambapp.db` en el directorio de datos de la app |
| `.env` (`CHAMBAPP_PORT`) | `config.toml` en el directorio de configuración (`puerto = 47800`) |

### Repositorio

```
desktop/
  Cargo.toml                  workspace; rust-toolchain.toml con versión estable fijada
  crates/
    core/                     esquema, migraciones, repositorios por tabla, validadores, RPC, copias
    rest/                     gramática PostgREST mínima, serialización, contrato de errores
    server/                   axum: Host/Origin, cabeceras, estáticos, /rest/v1, /mcp, límites
    servidor-cli/             binario `chambapp-servidor` sin ventana (CI, e2e, WSL sin WSLg)
  app/                        Tauri 2 (src-tauri): ventana, bandeja, instancia única, autoarranque
tools/
  build-local-web.mjs         construye el `dist/` local (app + extensión) en un solo sitio
  conformance/                escenarios, capturas de referencia y comparador Docker ↔ Rust
```

**Un solo `dist/` para las dos ediciones.** Un script común no basta para garantizar bytes idénticos: la build
de Docker usa variables de nube para la extensión y exige el XPI de Firefox firmado
(`.github/workflows/release.yml`), y `extension/scripts/pack.mjs` produce otro XPI y otro `extension.json` si no
consigue el firmado en una build no estricta. Por eso:

- `tools/build-local-web.mjs` reproduce los dos pasos del Dockerfile con **entornos separados** (extensión con
  sus variables de nube y `CHAMBAPP_REQUIRE_SIGNED`; app con las de Supabase vacías).
- En release, un job construye ese `dist/` **una vez** (con firma de Firefox obligatoria), lo publica como
  artefacto con su digest SHA256 y tanto la imagen `chambapp-local-web` como los instaladores de escritorio lo
  consumen. CI comprueba que el digest incrustado en el binario coincide con el del artefacto y con el de la
  imagen.
- En desarrollo local se permite un `dist/` no firmado, y el binario lo indica en "Ayuda → Versión".

### Núcleo (`chambapp-core`)

- **Capas**: `db` (conexiones, migraciones, pragmas) → `repo::<tabla>` (única vía para escribir en cada tabla;
  aplica los "triggers") → `validar::*` (reglas de fila, árbol, configuración, solapes, enlaces, cifrado) →
  `rpc::*` (una función por RPC pública, misma firma `p_accion`/`p_datos` → JSON) → `vistas::*`.
- **Transacciones**: una por petición, como PostgREST. Validaciones diferidas (`validar_arbol`,
  `validar_configuracion`) se ejecutan al final, antes del `COMMIT`.
- **Dueño único de la base**: un solo proceso (la app o `chambapp-servidor`) abre un directorio de datos.
  Al arrancar toma un cerrojo de fichero exclusivo (`chambapp.lock`, con `fs4`); si está tomado, sale con un
  mensaje claro ("Chambapp ya está abierto con estos datos"). Así no hay dos procesos escribiendo la misma
  SQLite con cerrojos en memoria distintos.
- **Permisos del directorio de datos** (por defecto o `--datos`, exista ya o no), comprobados **antes** de abrir
  SQLite o crear instantáneas: Unix 0700 (ficheros 0600: base, `-wal`, `-shm`, instantáneas, cerrojo); Windows,
  comprobación de la **DACL efectiva** del directorio **y de cada fichero existente** (base, `-wal`, `-shm`,
  instantáneas, cerrojo; Windows permite atravesar un directorio privado hasta un fichero con permisos propios): si
  otro usuario tiene acceso, se repara con una DACL protegida (sin herencia, solo el usuario actual y SYSTEM) o el
  arranque falla con un mensaje claro; los ficheros nuevos heredan esa DACL. Prueba: un fichero preexistente con
  un permiso explícito para otra cuenta local deja de ser legible por ella tras arrancar. La ubicación bajo el perfil
  no basta.
- **Concurrencia dentro del proceso**: un `RwLock` de instalación (compartido para peticiones normales,
  exclusivo para importar copias, como los `advisory locks`), un único escritor SQLite tras `Mutex`, lectores
  en WAL.
- **Generación dentro de la transacción**: cada escritura toma el cerrojo compartido de instalación y la reserva
  de escritor, abre la transacción (`BEGIN IMMEDIATE`) y **solo entonces** lee y compara la generación; la
  importación toma el cerrojo exclusivo antes de leerla. Es el mismo orden que Docker (cerrojo → lectura de
  generación → escritura) y evita que una restauración se cuele entre la comprobación y la escritura. Se portan
  como escenarios los casos de carrera de `tools/db-tests/local-edition.mjs` (escrituras en vuelo durante una
  restauración y dos restauraciones simultáneas).
- **Migraciones recuperables**: antes de migrar se hace una instantánea consistente con la API de copia en
  caliente de SQLite (`rusqlite::backup`, que incluye lo confirmado que siga en el `-wal`), se comprueba con
  `PRAGMA integrity_check` y con el número de filas por tabla, y solo entonces se migra dentro de una
  transacción. Si la migración falla, la base queda intacta y la instantánea se conserva junto a ella.
- **Pragmas**: `journal_mode=WAL`, `foreign_keys=ON`, **`synchronous=FULL`** en la conexión de escritura (con
  `NORMAL` un apagón puede perder un commit ya confirmado, y el cronómetro borra su operación pendiente al
  recibir el OK; Postgres en Docker usa el `synchronous_commit` duradero por defecto), `busy_timeout`. Ninguna
  respuesta de escritura, restauraciones incluidas, se envía antes del commit duradero.
- **Reloj y UUID inyectables** (`Reloj`, `GeneradorId`) para pruebas deterministas.
- **Tipos**: tabla de equivalencias del anexo §4 (µs UTC en `INTEGER`, fechas en `TEXT`, JSON en `TEXT`).
  La salida reproduce el formato de PostgREST.
- **Usuario único**: `00000000-0000-4000-8000-000000000001` y tabla `instalacion` (id, generación) como en el
  shim y la migración local.
- **Inicialización**: base nueva → esquema + instalación + perfil por defecto (lo que hacen el shim y
  `crear_perfil_auth`).

### Servidor (`chambapp-server`)

- Escucha **solo en `127.0.0.1:<puerto>`** (47800 por defecto, así la extensión funciona sin configurar).
- Reproduce **cada regla de nginx** (lista de arriba) como middleware: `Host`, `Origin` por ruta, vaciado de
  `Authorization`/`apikey`, cabeceras de seguridad y CSP idénticas, sin CORS, 64 MiB de cuerpo, caché,
  fallback SPA, `/downloads/` con sus tipos.
- `antes_peticion`: en métodos de escritura exige `X-Chambapp-Generacion` igual a la vigente, salvo las RPC de
  copias → 409 `PT409 GENERACION_CAMBIADA`. El servidor solo extrae la cabecera; la comparación la hace el
  núcleo dentro de la transacción de escritura (ver Núcleo).
- **Alcance de la paridad** (D10): se reproduce todo el tráfico de la app, la extensión y el MCP. Dos
  diferencias con lo que Docker expone se aceptan y se documentan con un escenario de conformidad cada una:
  `chambapp_traspasos` (404 `PGRST202`) y las escrituras REST directas sobre `ausencias` (Postgres las
  permite al rol `authenticated`; ningún cliente las usa; Rust responde 405 `PGRST105`).
- Puerto ocupado al arrancar: si responde `chambapp_copia_estado`, es otra instalación (probablemente Docker) →
  diálogo "Chambapp Docker ya usa el puerto 47800: detenlo o cambia el puerto"; si no, diálogo para elegir
  otro puerto.

### App (`chambapp-desktop`, Tauri 2)

- La ventana carga `http://127.0.0.1:<puerto>/` (URL externa). **Sin IPC de Tauri expuesto a la página**
  (capabilities vacías), salvo lo que decida la prueba S2 para notificaciones.
- Plugins: `single-instance` (segunda ejecución → enfoca la ventana), `autostart` (opcional, D5),
  `window-state`, bandeja (`tray-icon`).
- Bandeja (v1): abrir Chambapp, tarea en curso y tiempo (leído del núcleo), salir. Iniciar/parar desde la
  bandeja queda para D4.
- **La extensión no llega a la ventana de Tauri.** La extensión inyecta su puente (`app-bridge.js`,
  `extension/src/background/settings.ts:139`) en las pestañas del navegador, y la app lo detecta por
  `window.postMessage` (`src/features/extension/ExtensionProvider.tsx`). En la webview de Tauri no hay
  extensiones: la API sigue funcionando para la extensión, pero la ventana mostrará "Instala la extensión" y
  desactivará el envío a Odoo/Hera (`src/features/timesheet/useTimesheetOdoo.tsx:74`). Lo comprueba S6 y lo
  resuelve D9; mientras no se decida otra cosa, el menú de la app y de la bandeja tiene "Abrir en el navegador"
  (abre `http://127.0.0.1:<puerto>/` en el navegador predeterminado, donde el puente sí funciona).
- Cerrar la ventana: en Windows se queda en la bandeja (para que la extensión siga funcionando); en Linux/WSL,
  si no hay bandeja disponible (WSLg no tiene), cerrar = salir.
- Menú "Ayuda": abrir carpeta de datos, abrir carpeta de registros (`tracing` con rotación), versión.
- **Actualizaciones en Windows**: `tauri-plugin-updater` activo en **todas** las builds de Windows, también la
  de la Store. Las apps Win32 (MSI/EXE) de la Store no reciben actualizaciones de la Store: Microsoft entrega el
  instalador nuevo a clientes nuevos, no a los existentes, así que sin updater propio una instalación se quedaría
  en una versión vulnerable. El updater usa su **propia clave** (distinta de la de Authenticode): clave privada en
  un secreto protegido del entorno `release`, clave pública incrustada en la app, firma de los bytes **finales**
  del instalador (después de Authenticode). `latest.json` se publica solo cuando instaladores y firmas ya están
  subidos. En Linux no hay updater (lo actualiza el gestor de paquetes).

## Fases e hitos

Todo se desarrolla en la rama **`feat/escritorio-rust`** (decisión 7). Lo que abajo se llama "PR N" es un
**hito**: uno o varios commits en esa rama, con su verificación en verde antes de pasar al siguiente. La única PR
a `main` se abre al final (Verificación global) y no se mergea sin el visto bueno del usuario. La CI de la rama
corre en cada push. La CI (solo lectura) se activa también con `push` a `feat/escritorio-rust` desde el hito 0b (antes de su job de conformidad); `release.yml`
sigue restringido a commits verificados de `main`. La columna "Rama" de las tablas es solo el nombre corto del hito (se usa como ámbito en
los mensajes de commit, p. ej. `feat(escritorio-operar): …`); no se crean esas ramas.
Tamaño orientativo: S (< 500 líneas), M (500–2 000), L (> 2 000).

### Fase 0 — Preparación (no se migra nada)

| PR | Rama | Tamaño |
| --- | --- | --- |
| 0a Plan y anexo | `docs/plan-16-escritorio` | S |
| 0b Contrato capturado | `test/contrato-edicion-local` | M |

**PR 0a — Este plan y su anexo.** Revisión de Codex antes de mergear.

**PR 0b — Contrato capturado de la edición Docker.** Tiene valor por sí sola: son pruebas de regresión de la
edición Docker.

- `tools/conformance/`: escenarios declarativos (`escenarios/*.mjs`: semilla + lista de peticiones + qué
  comparar), ejecutor HTTP y comparador.
- Normalizador: sustituye UUID y marcas de tiempo generadas por marcadores estables (`<uuid:1>`, `<ts:1>`) y
  compara JSON ya parseado (no bytes).
- `npm run conformance -- --contra docker` levanta la pila de `tools/e2e/stack.mjs` (puerto 47890, volumen
  propio) y guarda las respuestas de referencia en `tools/conformance/capturas/`.
- **Cobertura mínima para cerrar la PR**:
  - cada consulta del anexo §1 (app, extensión y MCP), incluida la paginación y el tope de 1000 filas;
  - cada una de las 37 acciones con un caso feliz;
  - cada código de error del anexo §2 clasificado como **alcanzable por HTTP**, al menos una vez; los
    clasificados como **fixture especial** con su fixture (datos sembrados por SQL en la pila Docker de prueba);
    los **solo nube** quedan fuera, y cada fila de la tabla de §3 (para fijar los estados HTTP reales: 401 o 403
    en `42501`, 409 en solapes…);
  - las lecturas de recordatorios de la extensión (`extension/src/background/reminders.ts:165–178`) van sin orden
    ni paginación y dependen del tope de 1000 filas: fixture por encima del tope que comprueba qué recordatorios
    salen. Corrección compartida: la extensión pasa a leer esas tablas con orden estable y paginación (versión
    nueva del manifiesto y firma en AMO antes de publicarla, regla del PLAN-15);
  - lecturas por encima de una página: más de 500 filas (páginas de la app) y más de 1000 (páginas del MCP y
    tope de PostgREST) con orden estable, comprobando que no faltan ni se repiten filas entre páginas;
  - lecturas vacías y de una fila con `maybeSingle` (200 con array) y con `single` (objeto; 406 si la
    cardinalidad no es 1), según el cable real del anexo §1.4;
  - cabeceras y reglas de nginx: `Host` ajeno → 403, `Origin` de web → 403, `Origin` de extensión → OK,
    `/mcp` con `Origin` → 403, CSP y demás cabeceras;
  - un `23P01` real (solape que llega a la restricción `EXCLUDE`; PostgREST v13.0.7 lo devuelve con **400**), aparte
    de los solapes que detecta la aplicación y de los conflictos de índice único (409);
  - `/mcp`: transporte (cuerpo > 1 MiB, JSON inválido, métodos no POST), `initialize` y `tools/list` completos;
  - formato de marcas de tiempo y numéricos en lecturas y en respuestas de RPC;
  - copias: exportar, importar (combinar no existe en servidor: solo reemplazar), generación cambiada, cada
    motivo de `COPIA_INVALIDA` del anexo §2 (incluidos `tabla desconocida`, `referencia rota` y los errores al
    insertar filas con tipos inválidos), comprobando tras cada rechazo que los datos y la generación no han
    cambiado;
  - restauración con notas en claro y bóveda a la vez: nota en claro → crear bóveda → nota cifrada → exportar
    → importar; ambas sobreviven con sus versiones y fechas;
  - carreras de generación: escrituras en vuelo durante una restauración y dos restauraciones simultáneas
    (casos de `tools/db-tests/local-edition.mjs`);
  - las dos diferencias aceptadas de D10 (`chambapp_traspasos`, escrituras REST sobre `ausencias`), capturadas
    en Docker para dejar constancia de lo que cambia.
- Informe de cobertura generado (`tools/conformance/cobertura.md`): acciones, códigos y consultas cubiertas;
  CI falla si alguno del anexo queda sin escenario.
- Job `conformance-docker` en CI (solo Linux, como `docker`).

**Pruebas de concepto (rama desechable `spike/escritorio`, no se mergea; resultados apuntados en este plan):**

| Id | Qué se prueba | Criterio de éxito |
| --- | --- | --- |
| S1 | Ventana Tauri con la página en `http://127.0.0.1:<puerto>` en WebView2 (Windows 11) y WebKitGTK 4.1 (Ubuntu 24.04 en WSLg), sirviendo el `dist/` real con un axum mínimo | La app carga; `crypto.subtle` disponible (contexto seguro) con PBKDF2/SHA-256 y AES-GCM de `vault.ts`; `localStorage` persiste entre reinicios; CSP sin errores |
| S2 | Recordatorios: `new Notification` (`RemindersProvider.tsx`) en ambas webviews | Se ven notificaciones del sistema; si no, se valida el polyfill de `tauri-plugin-notification` con una capability remota limitada a `http://127.0.0.1:<puerto>` y solo ese permiso |
| S3 | Instalador NSIS/MSI con WebView2 `offlineInstaller` | Pasa el Windows App Certification Kit; abrir un puerto en `127.0.0.1` no dispara el aviso del cortafuegos |
| S4 | Bandeja en Windows y en WSLg | Funciona en Windows; en WSLg se confirma la ausencia y el comportamiento de "cerrar = salir" |
| S5 | Port completo de **una** acción (`crear_proyecto`) por todas las capas: gramática, repo, validadores, RPC, nombre duplicado aceptado (Docker lo permite) y nombre vacío o de más de 200 caracteres rechazado, conformidad contra la captura | Escenarios de `crear_proyecto` idénticos a Docker; se mide el tiempo para reestimar las PR 3–6 |
| S6 | Extensión de Firefox y Chrome (Windows) contra el servidor del spike, que implementa `chambapp_copia_estado` fiel al contrato (`instalacion` y `generacion`), en Windows y desde Windows contra el servidor dentro de WSL (reenvío de `localhost` de WSL2). Además, desde la **ventana de Tauri**: estado de la extensión y una operación de Odoo iniciada por la app | La extensión conecta en ambos casos sin cambiar nada. Para la ventana de Tauri se apunta el resultado real (se espera "no disponible") y se lleva a D9 |

**Salida de la Fase 0 (go/no-go):** hitos 0a y 0b completados en la rama, S1–S6 superadas o con alternativa decidida, decisiones
D1–D10 tomadas y reestimación hecha. Si S1 falla en WebKitGTK (sin `crypto.subtle` en `http://127.0.0.1`), el
plan B es servir la página por el protocolo propio de Tauri y llevar la API por IPC; eso rompería el "mismo
bundle sin cambios" y se volvería a consultar al usuario.

### Fase 1 — Núcleo Rust (sin ventana)

| PR | Rama | Contenido | Tamaño |
| --- | --- | --- | --- |
| 1 | `feat/escritorio-esqueleto` | workspace, `tools/build-local-web.mjs` (y el Dockerfile lo usa), `chambapp-server` con estáticos y todas las reglas de nginx, `chambapp-servidor`, cerrojo de directorio de datos, CI Rust | M |
| 2 | `feat/escritorio-esquema-lecturas` | cargador de fixtures **solo para pruebas**, fuera de la API HTTP y solo con la feature de Cargo `fixtures` (no va en las builds distribuidas): `chambapp-servidor fixture cargar <copia.json> --datos <dir>`, mismo formato que las copias, ciclo **offline** (directorio temporal → cargar → arrancar el servidor contra él → pruebas → parar → descartar; respeta el cerrojo del directorio); en Docker las mismas semillas se cargan con `chambapp_copia_importar`, para que las lecturas de conformidad (incluidas las de más de 1000 filas) no dependan de RPC que llegan después; esquema SQLite inicial, migraciones con instantánea previa y caso de recuperación (datos confirmados solo en el `-wal` + migración forzada a fallar), tabla `instalacion` y `chambapp_copia_estado` (la app lo llama antes de su primera lectura), `chambapp-rest` (gramática completa del anexo §1.4), las 8 vistas, lecturas en conformidad, comprobador de inventario | L |
| 3 | `feat/escritorio-operar` | comprobación de generación en escrituras (dentro de la transacción); `operar_legacy`: perfil, proyectos, tareas, configuración semanal, semana, jornada, partes, cronómetro, consultas de operación; `validar_fila`, `validar_arbol`, `validar_configuracion`, `configuracion_inmutable`, `validar_dia_nuevo`, Odoo (`sincronizar_imputacion_odoo` en **alta y edición** de partes, incluido `crear_parte` con `imputado_en_odoo: true`; `limpiar_imputacion_odoo`), `borrar_credenciales_proyecto`; casos de `tools/db-tests/odoo-status.mjs` | L |
| 4 | `feat/escritorio-fichajes-calendario` | `operar` (fichajes y `validar_fichaje`), `descansos`, `chambapp_calendario`, `imputaciones` | L |
| 5 | `feat/escritorio-boveda-notas` | `boveda`, `notas`, `notas_tarea`, `credenciales`, `enlace_propio`, `notas_cifrado_obligatorio` (solo al escribir), versiones | M |
| 6 | `feat/escritorio-copias` | `copia_exportar/importar`, cerrojo exclusivo de importación, reglas de restauración propias (anexo §8: no son las de escritura; p. ej. notas en claro con bóveda se aceptan y se comprueba la generación de la bóveda), carreras de generación; vaciado de `operaciones_cronometro` y `operaciones_fichajes` dentro de la transacción de restauración | M |

Reglas comunes de la Fase 1:

- Cada PR deja en verde **todos** sus escenarios de conformidad contra Rust, más los de las PR anteriores.
- Pruebas unitarias Rust por validador y por acción (incluidos límites: 24 h de descanso, 1 MB de nota, 100
  vínculos, 1000 partes por imputación, redondeos 0/5/10/15/30/60).
- Pruebas de propiedades (`proptest`) para solapes de intervalos y redondeo frente a una implementación de
  referencia simple.
- `traspasos` (cloud ↔ navegador) **no se porta** y las escrituras REST sobre `ausencias` no se admiten
  (diferencias aceptadas de D10, cada una con su escenario).
- `chambapp_configurar_odoo`, `tokens_mcp` y RPC de tokens no existen en la edición local: igual que en
  Docker.

**Salida de la Fase 1:** conformidad completa en verde contra Rust en Windows y Linux; `e2e/flujos.spec.ts`
en verde contra `chambapp-servidor` (sin tocar las pruebas); `tools/mcp/smoke.mjs` (stdio) en verde contra
`chambapp-servidor`; ida y vuelta de copia Docker → Rust → Docker sin diferencias.

### Fase 2 — App de escritorio

| PR | Rama | Contenido | Tamaño |
| --- | --- | --- | --- |
| 7 | `feat/escritorio-app` | Tauri: ventana a la URL local, instancia única, bandeja, autoarranque (según D5), puerto ocupado, carpeta de datos/registros, notificaciones según S2, cerrar/salir por plataforma | M |

Verificación: humo manual guiado en Windows 11 y en Ubuntu 24.04 (WSLg), con lista en la PR: primer
arranque (onboarding), proyecto, tarea, parte, cronómetro, fichaje, descanso, ausencia, nota cifrada,
credencial, copia, restauración, recordatorio, reinicio con datos intactos; extensión conectada a la API y,
según D9, envío a Odoo desde la app abierta en el navegador ("Abrir en el navegador").

### Fase 3 — MCP en Rust (D1)

| PR | Rama | Contenido | Tamaño |
| --- | --- | --- | --- |
| 8 | `feat/escritorio-mcp` | crate `chambapp-mcp` con `rmcp`: las mismas herramientas, nombres, esquemas de entrada, textos y errores que `tools/mcp/tools.ts` + `insights.ts`; transporte Streamable HTTP sin estado en `/mcp` (mismas reglas de `Origin` que nginx); usa el núcleo en proceso con las mismas reglas que el MCP de Node (rechaza acciones de bóveda); mismo comportamiento de transporte que `tools/mcp/http.ts` (cuerpo máx. 1 MiB, JSON inválido o cuerpo grande → 400 con error JSON-RPC, método distinto de POST → 405 con `Allow: POST`, respuestas JSON sin estado); mismas `instructions` de inicialización y **mismas anotaciones** de cada herramienta (`readOnlyHint`, `destructiveHint`, `openWorldHint`); cada invocación de herramienta fija la **generación de su instantánea** y la usa en todas sus escrituras | L |

Verificación del MCP: `tools/mcp/smoke.mjs --http` contra el escritorio sin cambios (puerta propia del hito 8,
distinta del humo stdio del hito 6); escenarios de conformidad que comparan en Docker y en Rust la respuesta de
`initialize` (incluidas `instructions`) y `tools/list` **completo** (nombres, descripciones, esquemas y
anotaciones), el transporte (límite de 1 MiB, JSON inválido, `GET`/`DELETE` → 405) y cada herramienta ejecutada
con la misma semilla; un caso "restauración entre pasos" de una herramienta con varias escrituras; y un humo
manual en VS Code con Copilot: una herramienta de lectura, una destructiva con su confirmación, y una vista
previa de solape sin confirmar que no cambia los datos.

**Corrección compartida con Docker (P16-20).** El MCP de Node calcula cambios sobre una instantánea y pide la
generación vigente antes de **cada** escritura (`tools/mcp/api.ts:143–168`, `tools/mcp/tools.ts:290–317,
1145–1160`): si una restauración ocurre entre dos escrituras de la misma herramienta, la segunda se aplica sobre
los datos restaurados con un plan antiguo. Se corrige en los dos: la generación se lee junto con la instantánea y
se envía en todas las escrituras de esa invocación (Node) / se fija al empezar la invocación (Rust). Además la
**carga** de la instantánea debe ser coherente: en Node la carga son varias peticiones independientes
(`tools/mcp/api.ts:132–139,183–225`), así que se lee la generación **antes y después** de cargar y, si difiere, se
descarta y se reintenta (máx. 3 veces, luego error); en Rust filas y generación se leen en la misma transacción de
lectura. Escenarios: restauración entre dos escrituras y restauración **durante la carga**; en ambos la
herramienta no escribe nada a partir de un estado mezclado. Va en este hito. Documentación:
`docs/copilot-mcp.md` con la configuración de VS Code para el escritorio.

### Fase 4 — Distribución

| PR | Rama | Contenido | Tamaño |
| --- | --- | --- | --- |
| 9 | `feat/escritorio-windows-store` | bundles NSIS y MSI con `offlineInstaller` y updater firmado; firma Authenticode (D7) de instalador y ejecutables con verificación (`signtool verify /pa`) obligatoria; prueba de actualización desde la versión anterior instalada con datos SQLite existentes; **validación previa a la PR** con claves aisladas de prueba (certificado autofirmado de un solo uso de confianza solo en el runner, clave de updater efímera y feed de actualización local), sin credenciales de producción, que siguen reservadas a `release.yml` en `main`; `docs/escritorio/microsoft-store.md` | M |
| 10 | `feat/escritorio-linux` | `.deb` y `.rpm` en `ubuntu-22.04` que instalan la app (`/usr/bin/chambapp`) **y** `chambapp-servidor` (`/usr/bin/chambapp-servidor`); dependencias declaradas; `docs/escritorio/linux-wsl.md` | S |
| 11 | `feat/escritorio-release` | release-please y `release.yml`: instaladores firmados, SBOM (`cargo cyclonedx`), atestación, `latest.json` del updater; descargas en la landing | M |

Detalles de distribución:

- **Versión**: la misma que la app (paquete `.` de release-please). `desktop/app/tauri.conf.json` y los
  `Cargo.toml` se actualizan con `extra-files`. La versión del esquema SQLite va aparte
  (`PRAGMA user_version`) y el formato de copia sigue siendo `chambapp-servidor-datos` v1.
- **Microsoft Store**: envío como app Win32 (MSI o EXE) con URL de descarga versionada e inmutable (release de
  GitHub); nombre del editor distinto del producto; política de privacidad (la de la landing); capturas;
  clasificación de edad. Validación con el Windows App Certification Kit antes de cada envío. Instalación
  silenciosa: el runbook fija los argumentos que usará Partner Center (NSIS `/S`; MSI `/qn`) y se verifica el
  artefacto exacto a enviar en un Windows limpio (Windows Sandbox o VM) con esos argumentos y **sin red**.
- **Linux/WSL**: compilar en `ubuntu-22.04` (glibc válida para Ubuntu 22.04+ y Debian 12). Dependencias:
  `libwebkit2gtk-4.1-0`, `libgtk-3-0`, y `libayatana-appindicator3-1` como recomendada. Instalación:
  `sudo apt install ./chambapp_<v>_amd64.deb`. Sin AppImage (FUSE no está en WSL por defecto). Documentar
  `WEBKIT_DISABLE_DMABUF_RENDERER=1` (y `WEBKIT_DISABLE_COMPOSITING_MODE=1`) para fallos de render en WSLg, y el
  uso sin ventana con `chambapp-servidor` abriendo `http://127.0.0.1:47800` en el navegador de Windows.
  Verificación del paquete instalado: en una WSL **sin pantalla** (`DISPLAY` y `WAYLAND_DISPLAY` vacíos),
  `chambapp-servidor` arranca y desde Windows se abre la app y la extensión conecta.

## Matriz de pruebas

| Prueba | Contra Docker | Contra Rust | SO en CI | Desde |
| --- | --- | --- | --- | --- |
| Conformidad HTTP (`tools/conformance`) | sí (genera capturas) | sí (compara) | Linux (Docker); Windows + Linux (Rust) | PR 0b / PR 2 |
| Comprobador de inventario | — | sí | Linux | PR 2 |
| Unitarias y de propiedades Rust | — | sí | Windows + Linux | PR 1 |
| `tools/db-tests` (SQL) | sí, sin cambios | — | Windows (como hoy) | ya existe |
| Playwright `e2e/flujos.spec.ts` | sí (como hoy) | sí, con `chambapp-servidor` | Linux | PR 6 |
| `tools/mcp/smoke.mjs` | sí | sí | Linux | PR 6 / PR 8 |
| Ida y vuelta de copias Docker ↔ Rust | sí | sí | Linux | PR 6 |
| Humo manual app | — | sí | Windows 11, Ubuntu 24.04 en WSLg | PR 7, PR 9, PR 10 |
| `chambapp-servidor` instalado desde el paquete, WSL sin pantalla | — | sí | Ubuntu 24.04 en WSL (manual) | PR 10 |
| Instantánea y recuperación de migraciones | — | sí | Windows + Linux | PR 2 |
| Digest del `dist/` igual en imagen y binarios | — | sí | Linux | PR 11 |
| WACK | — | sí | Windows | PR 9 |

## Cómo evitar que Docker y Rust se separen después

- Regla en `CONTRIBUTING.md` y en la plantilla de PR: toda migración que afecte a la edición local (cambio en
  `supabase/migrations` o `docker/db/local`) lleva **en la misma PR** su port en Rust, su migración SQLite y su
  escenario de conformidad.
- El comprobador de inventario falla en CI si aparece una tabla, columna, restricción, trigger, función o
  acción que no está mapeada en el núcleo Rust.
- El job de conformidad es obligatorio en el agregador `ci`.
- La lógica existe en tres sitios (PL/pgSQL, `src/lib/local/engine.ts` y Rust). Se asume conscientemente;
  la conformidad cubre PL/pgSQL ↔ Rust y `tests/localEngine.test.ts` cubre el motor TS.

## Decisiones (tomadas el 2026-12-08 con el objetivo del usuario)

| Id | Pregunta | Decisión |
| --- | --- | --- |
| D1 | MCP en escritorio: portar `tools/mcp` a Rust (`rmcp`, 38 herramientas) o v1 sin MCP (`/mcp` responde el 503 actual; quien lo necesite usa `npm run mcp` por stdio contra el escritorio) | **Port completo a Rust** (`rmcp`) en `/mcp`, dentro del alcance (el usuario lo exige) |
| D2 | Textos del frontend que nombran Docker/`pg_dump` (p. ej. `COPIA_DEMASIADO_GRANDE`, `ServerBackupSettings.tsx`) | Neutros ("la versión local"), cambio común a las dos ediciones; el bundle sigue siendo el mismo |
| D3 | ¿Se mantiene la edición Docker a largo plazo? | Sí: es la referencia de la conformidad |
| D4 | ¿Iniciar/parar el cronómetro desde la bandeja en v1? | No en v1 (la página abierta no se enteraría hasta recargar); solo mostrarlo |
| D5 | Autoarranque con el sistema | Opcional, apagado por defecto, activable desde el menú de la bandeja |
| D6 | Nombre del producto, del editor e identificador (`com.<editor>.chambapp`) | Provisional: producto "Chambapp", identificador `io.github.herrera99.chambapp`; el nombre de editor de la Store queda para el envío (no bloquea el desarrollo) |
| D7 | Firma de código | Firma de confianza obligatoria para publicar: si la firma o su verificación fallan, **no** se publica nada oficial (las builds sin firmar solo quedan como artefactos de CI). Candidatos: Azure Artifact Signing (antes Trusted Signing) si el editor cumple sus requisitos de identidad y región, o un certificado OV de una CA (p. ej. el programa de código abierto de Certum). Se confirma la elegibilidad antes del hito 9 |
| D8 | Restos de Electron en `desktop/` (sin versionar) | Se apartan a `desktop.electron-old/` (sin borrar, ignorado por git) antes del hito 1 |
| D9 | Funciones que dependen de la extensión (envío a Odoo/Hera) no funcionan en la ventana de Tauri porque allí no hay extensiones. Opciones: (a) la ventana sirve para el día a día y "Abrir en el navegador" para esas funciones, sin tocar el frontend; (b) el escritorio no abre ventana propia: solo servidor + bandeja y abre la app en el navegador; (c) llevar el envío a Odoo/Hera al núcleo Rust (cambia el frontend y es trabajo nuevo) | (a): ventana Tauri + "Abrir en el navegador" para lo que necesita la extensión; la extensión funciona igual que con Docker. **Un solo emisor de recordatorios, sin perder avisos**: la ventana de Tauri no puede coordinarse con la extensión (no hay puente). Regla: mientras haya una ventana de escritorio **capaz de notificar** (webview viva, también minimizada en la bandeja, con el espacio de trabajo cargado para la generación vigente y permiso de notificaciones concedido en el lado nativo, que lo conoce porque todas las notificaciones de la webview pasan por él), **la ventana es la emisora** y el servidor responde a las lecturas de recordatorios de la extensión con `X-Chambapp-Emisor-Recordatorios: escritorio`; el servidor la añade a **todas** las respuestas a peticiones con origen de la extensión, y la extensión (corrección compartida) guarda ese estado con caducidad de 2 minutos, lo refresca en su comprobación periódica de estado y lo consulta en su **ruta común de entrega** (`show`), tanto para los recordatorios que calcula en segundo plano como para los que le envía una pestaña de Chambapp en un navegador externo (`reminders-due`). Sin ventana abierta (app cerrada a la bandeja sin webview, o `chambapp-servidor`), la cabecera no se envía y emite la extensión. La webview **nunca se suprime**, así que un aviso marcado como notificado por el frontend siempre se ha mostrado. Los ledgers de descartar/posponer siguen separados (webview y extensión): en un traspaso de emisor, un aviso ya descartado en un lado puede repetirse **una vez** en el otro; se documenta. S2 lo verifica: ventana abierta + extensión (solo emite la ventana), ventana abierta + pestaña de Chambapp en el navegador + extensión (solo emite la ventana), permiso de notificaciones denegado o revocado en la ventana con la extensión capaz (emite la extensión), ventana cerrada (emite la extensión), aviso que vence justo en el traspaso (se muestra al menos una vez), permiso denegado en la extensión, descartar y posponer |
| D10 | Alcance de la paridad con Docker: todo lo que expone PostgREST o el tráfico real de app, extensión y MCP | El tráfico real, con dos diferencias aceptadas y documentadas: `chambapp_traspasos` y escrituras REST directas sobre `ausencias` |

## No objetivos

- Modo nube (cuentas Supabase) en el escritorio.
- macOS, Android, iOS.
- Sincronización entre escritorio y nube o entre equipos.
- Cambiar el modelo de datos o el formato de copia.
- Rediseñar o "optimizar" funciones al portarlas: se portan tal cual, incluidas sus rarezas, y cualquier mejora
  va después y en las dos ediciones.

## Riesgos y mitigaciones

| Riesgo | Mitigación |
| --- | --- |
| Diferencias sutiles PostgREST/Postgres (formato de fechas, orden de nulos, estados HTTP, numéricos) | Capturas reales (PR 0b) antes de escribir código; comparador estricto |
| `crypto.subtle` o notificaciones no disponibles en WebKitGTK sobre `http://127.0.0.1` | S1/S2 antes de empezar; plan B documentado (protocolo propio + IPC) que requiere nueva decisión |
| Puerto 47800 ocupado por Docker en el mismo equipo | Detección y diálogo; puerto configurable |
| Cambiar de puerto cambia el origen y se pierden `localStorage` e intenciones pendientes | Avisar en el diálogo de cambio de puerto; mismo comportamiento que Docker hoy |
| Divergencia futura entre ediciones | Regla de PR, comprobador de inventario y conformidad obligatoria en CI |
| WSLg: sin bandeja, render por software en algunas GPU | Cerrar = salir en Linux sin bandeja; variables de entorno documentadas |
| Revisión de la Store (privacidad, servicio local en un puerto) | WACK en CI manual antes del envío; descripción clara de que todo es local |
| Funciones de la extensión (Odoo/Hera) no disponibles en la ventana de Tauri | S6 lo mide; D9 decide; "Abrir en el navegador" siempre disponible |
| Pérdida de datos al migrar el esquema tras un cierre brusco (filas solo en el `-wal`) | Instantánea con la API de copia de SQLite verificada antes de migrar; caso de recuperación en CI |
| Dos procesos (app y `chambapp-servidor`) sobre la misma base | Cerrojo de fichero exclusivo por directorio de datos |
| Esfuerzo de las PR 3–4 (las más grandes) | Reestimación tras S5; se pueden partir por acción sin cambiar el orden |
| Coste: firma (~10 $/mes) y cuenta de desarrollador de Microsoft (pago único) | Lo asume el usuario (D7) |

## Verificación global (fin del plan)

- Conformidad completa en verde contra Docker y contra Rust en CI.
- Playwright e2e y humo MCP (si D1 lo incluye) en verde contra `chambapp-servidor`.
- Copia exportada en Docker, importada en escritorio, exportada de nuevo e importada en Docker: mismos datos.
- MSI firmado instalado en Windows 11 limpio y `.deb` en Ubuntu 24.04 en WSL: lista de humo de la Fase 2
  completa en ambos.
- Envío a la Store aceptado.
