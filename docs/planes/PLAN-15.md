# PLAN-15 — Licencia AGPL, seguridad y versiones, recordatorios, MCP, idiomas y limpieza

Coordinación: Claude (planifica y construye). Revisión del plan e inspección final de cada PR: Codex.

## Contexto verificado

- Repo `HERRERA99/Chambapp`, público. `main` protegida por el ruleset «Protección de main»: PR obligatorio, check
  requerido `CI` (job agregador de `.github/workflows/ci.yml`), conversaciones resueltas, sin force-push; los admins
  pueden saltarla.
- CI actual: `ci.yml` (lint+formato, typecheck, tests, db-tests en Windows por ICU de embedded-postgres, builds,
  3 imágenes Docker sin publicar, actionlint), `codeql.yml`, `dependency-review.yml` (hoy **deniega** GPL/AGPL),
  `release.yml` (tras CI verde en main: imágenes `latest` + `sha-<commit>` con SBOM/atestación y la release móvil
  `extension-latest`). Acciones de terceros fijadas por SHA.
- Licencia actual: PolyForm Noncommercial 1.0.0 (`LICENSE` con `Required Notice`), citada en `package.json`
  (`license`), `README.md`, `README.es.md`, `CONTRIBUTING.md`, landing (`OpenSourceSection.tsx`, `LandingPage.tsx`),
  `src/lib/project.ts`, label OCI en `release.yml`.
- Versiones: `package.json` 0.1.0; `extension/manifest.json` 0.8.0. `extension/signed/` guarda xpi firmados 0.1–0.8;
  `extension/scripts/pack.mjs` copia el xpi firmado de esa carpeta (el de la versión actual o el más nuevo).
  `extension/scripts/sign-firefox.mjs` firma en AMO (canal unlisted) con `AMO_API_KEY`/`AMO_API_SECRET` de
  `.env.local` (presentes en local, no en GitHub).
- Dependabot: 12 alertas abiertas, todas transitivas: `cross-spawn` (crit/high), `react-router` (high ×2),
  `minimatch` (medium), en `package-lock.json`; y en `video/package-lock.json` `cross-spawn`, `ws`, `minimatch`,
  `terser`. Secret scanning activado: 0 alertas.
- `video/` (43 ficheros versionados, proyecto Remotion independiente). La landing usa solo
  `public/video/chambapp-promo.mp4` y su póster, que se quedan.
- App: 122 `.tsx`, ~34 k líneas TS, ~2 000 literales de UI en español; sin i18n. Preferencias del perfil en
  `perfiles.preferencias` (jsonb).
- MCP local: `tools/mcp` (38 herramientas, stdio + HTTP en contenedor, nginx `/mcp`). Probado con el cliente del
  SDK, no con Copilot en VS Code.
- Extensión: MV3, permisos `storage, alarms, scripting, activeTab, identity, tabs, clipboardWrite`; sin
  `notifications`.

## Decisiones del usuario

1. Licencia AGPL-3.0 en un PR propio, **sin mergear** hasta que el co-autor (Álvaro) dé su conformidad.
2. Versiones con **release-please**; la app empieza en **1.0.0**; la extensión con versión propia.
3. `video/` **solo se borra** (queda en el historial).
4. MCP de la nube autenticado con **tokens personales** revocables.
5. Idiomas: es (por defecto), en, ca, gl, eu, fr, zh (chino simplificado) en **app y landing**; la extensión queda
   fuera (PR posterior).
6. Toda modificación de la extensión se **firma con Mozilla antes de subir** nada (versión nueva en el manifest,
   `npm run ext:sign:firefox` en local).

## PRs, orden y dependencias

Cada PR sale de `main` salvo indicación; ninguno se mergea sin el visto bueno del usuario. Orden de merge previsto
para minimizar conflictos: **1 → 2 → 6 → 3 → 4 → 5**.

| PR | Rama | Base |
| --- | --- | --- |
| 1 Licencia AGPL | `chore/licencia-agpl` | `main` |
| 2 Seguridad, dependencias, versiones, e2e | `chore/seguridad-versiones-e2e` | `main` |
| 6 Fuera `video/`, xpi en releases | `chore/video-y-xpi-releases` | **PR 2** (apilada: usa su diseño de releases) |
| 3 Recordatorios | `feat/recordatorios` | `main` |
| 4 MCP Copilot + nube | `feat/mcp-nube` | `main` |
| 5 Idiomas | `feat/idiomas` | `main`; antes de mergear se rebasa sobre 3 y 4 y se extraen sus textos |

### PR 1 — Licencia AGPL-3.0

- `LICENSE`: texto oficial GNU AGPL v3 (descargado de gnu.org / spdx), sin modificar. Aviso de copyright en
  `NOTICE`/README: «Copyright (C) 2026 Aitor Angulo Salas and the Chambapp contributors».
- `package.json` `license: "AGPL-3.0-or-later"`. Label OCI de `release.yml` igual.
- READMEs (en/es), `CONTRIBUTING.md` (inbound = outbound AGPL; DCO opcional), `SECURITY.md` si cita la licencia,
  `src/lib/project.ts`, landing: vuelve a «Open source / código abierto» y menciona AGPL.
- AGPL §13: la app web ofrece el código a sus usuarios. Añadir enlace «Código fuente» visible en la app (pie de la
  landing y Ajustes/Acerca de) a `REPOSITORY_URL`; la edición local idem.
- `dependency-review.yml`: quitar GPL-3.0-only y AGPL-3.0-only de `deny-licenses` (compatibles con AGPL) y mantener GPL-2.0-only (incompatible); y
  vulnerabilidades.
- Descripción del PR: indica que necesita la conformidad escrita de Álvaro (comentario en el PR) antes de mergear.
- Verificación: `npm run lint`, `format:check`, `typecheck`, `npm test`, `npm run build`; grep sin restos de
  «PolyForm» ni «noncommercial» fuera del historial; CI verde.

### PR 2 — Seguridad, dependencias, versiones reales y e2e

**2a. Auditoría de secretos.**
- Revisar alertas de GitHub secret scanning (0 hoy) y escanear **todo el historial** con gitleaks (job de CI con la
  acción oficial fijada por SHA, `fetch-depth: 0`) y con búsqueda local `git log -p --all` de patrones:
  `sb_secret_`, `service_role`, JWT (`eyJ…` con 3 segmentos), `AMO_API`, `ghp_`/`github_pat_`, claves privadas PEM,
  `password=`/`PASSWORD:` con valor, `.env` con valores, URLs con credenciales.
- Revisar ficheros versionados `.env.edicion-local`, `.env.example`, `docker/.env.example`, `supabase/config.toml`,
  `supabase/project.json`, `extension/manifest.json` (`key` es la clave **pública** de la extensión: correcta).
- Hallazgos: si aparece un secreto real, **no reescribir historia** sin permiso (force-push sobre `main` protegida);
  informar al usuario para que lo rote y documentarlo. Falsos positivos → `.gitleaksignore` justificado.
- Job `secretos` (gitleaks) se añade al CI y al agregador `CI`.

**2b. Vulnerabilidades.**
- `package-lock.json`: `npm audit` + subir las dependencias directas que arrastran `cross-spawn`, `react-router`,
  `minimatch` (p. ej. `react-router-dom` ≥ 7.18.5) y `overrides` en `package.json` solo para transitivas sin
  versión directa corregida. `video/package-lock.json` desaparece en PR 6; en este PR se ignora (si PR 6 se retrasa,
  las 6 alertas de `video/` se cierran al mergear PR 6). Criterio: `npm audit --omit=optional` sin high/critical y 0
  alertas abiertas del lockfile raíz tras el merge.
- Tests completos tras la subida (incluye react-router: navegación de la app).

**2c. Versiones reales con release-please.** (revisado tras P15-02/03/04 y R2-01/03/04)
- release-please en modo manifest con **un solo componente**: `.` (`chambapp`, `release-type: node`),
  `CHANGELOG.md`; primera versión **1.0.0** (`release-as: 1.0.0`, retirado tras la primera release). **No toca
  `extension/manifest.json`**: la versión de la extensión la sube a mano el PR que cambia la extensión, que además
  la firma antes del push (decisión 6).
- release-please **solo gestiona el PR de release** (`skip-github-release: true`). La creación de la release es
  nuestra y queda **atada al SHA verificado**:
- Un único workflow `Publicación` (`release.yml`), disparado por `workflow_run` del CI **en verde** sobre un push a
  `main` (como hoy) o a mano (`workflow_dispatch` con input obligatorio `sha`), con trabajos:
  1. `context` (revisado tras R3-01/R3-04):
     - SHA: en `workflow_run`, `workflow_run.head_sha`; en `workflow_dispatch`, el input `sha` resuelto a commit
       completo con `git rev-parse --verify <sha>^{commit}`, que debe ser ancestro de `origin/main`
       (`git merge-base --is-ancestor`) **y** tener una ejecución de `ci.yml` con `conclusion: success` para ese
       SHA exacto (API `actions/workflows/ci.yml/runs?head_sha=`); sin esa evidencia, falla. Se elimina el
       fallback actual a `github.sha` sin CI.
     - `version` = versión de `.release-please-manifest.json` **en ese SHA**. Arranque (revisado tras R4-01): el PR 2
       añade el manifest **vacío** (`{}`) y `release-as: 1.0.0` en la config; un manifest ausente o sin la clave `.`
       significa «sin versión», y una transición de «sin versión» (padre) a «sin versión» (SHA) es un commit normal.
       La primera release la crea solo el merge del PR de release 1.0.0 (manifest `{".": "1.0.0"}`, `package.json`
       1.0.0 y sección `## 1.0.0` en `CHANGELOG.md`, comprobadas las tres antes de etiquetar).
     - Clasificación **antes** de comprobar colisiones: `is_release` = la versión difiere de la del padre (merge del
       PR de release) **o** el tag `v<version>` apunta exactamente a este SHA (reintento de esa release). Un commit
       con la versión sin cambios cuyo tag apunta a un commit anterior es un **commit normal** (`is_release=false`)
       y no falla. Solo cuando `is_release` por cambio de versión y `v<version>` ya existe apuntando a otro SHA, el
       workflow falla.
     - `is_head` = el SHA sigue siendo la cabeza de `main` (consulta a la API al final). `is_newest` = **ningún** tag `v*`
       existente tiene una versión semver mayor que la candidata (cierto si no hay tags; cierto en la primera
       publicación de una versión nueva aunque su tag aún no exista) — controla los alias mutables.
  2. `release-pr` (permisos `contents: write`, `pull-requests: write`, `actions: write`; `GH_TOKEN`): ejecuta
     release-please para crear o actualizar el PR de release y, con la salida `pr` (rama real
     `headBranchName`), lanza `gh workflow run ci.yml --ref <rama>` y comprueba que la ejecución aparece; así el
     check `CI` obligatorio corre sobre el commit real del PR de release. **Nunca se usa el bypass de admin**; si el
     dispatch fallara, el maintainer cierra y reabre el PR.
  3. `tag` (si `is_release`): crea el tag `v<version>` sobre `sha` si no existe y la release de GitHub con la
     sección de `CHANGELOG.md` de esa versión (idempotente: si ya existe con ese SHA, no hace nada). Después
     (revisado tras R3-02), como `skip-github-release` deja el PR de release mergeado con la etiqueta
     `autorelease: pending` y release-please no abre otro PR mientras exista, localiza el PR mergeado asociado al
     SHA (`gh api repos/{repo}/commits/<sha>/pulls`) y, de forma idempotente, quita `autorelease: pending` y pone
     `autorelease: tagged`. También en reintentos aunque la release ya exista.
  4. `images` (revisado tras R3-03): artefactos inmutables siempre: `sha-<commit>` y, si `is_release`, `X.Y.Z`.
     Alias mutables solo si el candidato sigue siendo el más nuevo: `latest` si `is_head`; `X.Y` y `X` si
     `is_release` **y** `is_newest`. Un reintento de una release antigua completa su `X.Y.Z` sin mover alias.
  5. `extension`: ver PR 6.
- Concurrencia: grupo `release` con `cancel-in-progress: false`.
- `docker/docker-compose.yml`: `CHAMBAPP_TAG` por defecto sigue `latest`; documentar fijar `CHAMBAPP_TAG=1.0.0`.
- La app muestra su versión (Ajustes → Acerca de) inyectada en build (`define: __APP_VERSION__` desde
  `package.json`).
- Verificación: `npx release-please release-pr --dry-run` produce el PR 1.0.0 sin tocar la extensión; tests
  unitarios del script de `context` (`tools/release/context.mjs`) con historiales simulados: secuencia completa
  arranque (manifest `{}` → no es release) → PR de release 1.0.0 → primera publicación (`is_release`, `is_newest`
  sin tags), primera publicación de 1.0.1 con solo `v1.0.0` existente (`is_newest=true`), merge de release, **primer commit normal tras una release** (no falla), reintento con tag existente,
  versión cambiada con tag en otro SHA (falla), run atrasado (`is_head=false`), reintento de una release antigua
  tras otra más nueva (`is_newest=false`), dispatch manual con SHA sin CI verde o fuera de `main` (falla); test de
  la transición de etiquetas `autorelease: pending → tagged` con la API simulada y una secuencia de dos releases
  seguidas; actionlint.

**2d. Pruebas extremo a extremo con Playwright.**
- `@playwright/test` (versión fija) como devDependency; `playwright.config.ts`; tests en `e2e/`.
- Entorno (revisado tras P15-01): Chambapp local construida desde el checkout con **variables explícitas en cada
  comando del ciclo de vida** (`up`, `down`): `CHAMBAPP_PORT=47890`, `CHAMBAPP_VOLUME=chambapp-e2e-data`,
  `-p chambapp-e2e`, `-f docker/docker-compose.yml -f docker/docker-compose.build.yml`. Lo encapsula
  `tools/e2e/stack.mjs`, que se niega a actuar si el puerto es 47800 o el volumen no empieza por `chambapp-e2e`, y
  `down -v` solo borra ese volumen. Sin secretos.
- Flujos: configuración inicial (perfil, jornada); fichar entrada y salida; cronómetro iniciar/detener; crear parte
  y parte solapado con vista previa y confirmación; descanso que recorta un parte; vista Semana con % y CSV; tarea y
  proyecto (crear, archivar); copia de seguridad descargar/importar.
- CI: job `e2e` (ubuntu, Docker disponible), Chromium solo, `npx playwright install --with-deps chromium`, sube
  traza/vídeo como artefacto en fallo. Entra en el agregador `CI`.
- Script `npm run e2e` y `npm run e2e:up` / `e2e:down` documentados.

Verificación PR 2: CI verde (incluidos `secretos` y `e2e`); `npm audit` limpio de high/critical; `release-please`
en modo dry-run produce el PR de release 1.0.0 sin tocar `extension/manifest.json`.

### PR 6 — `video/` fuera y xpi firmados en releases (apilada sobre PR 2)

- `git rm -r video/`; quitar `video` de README (estructura), `.dockerignore`, `.prettierignore`, comentario de
  `PromoVideo.tsx`. `public/video/*` se queda.
- Siembra del almacén (revisado tras R3-05), **antes** de cambiar `pack.mjs` o borrar `extension/signed/`: crear la
  release `extension-firmadas` y subir todos los `extension/signed/chambapp-firefox-*.xpi` existentes (como mínimo
  el 0.8.0 actual); descargarlos de vuelta y comparar SHA-256 con los originales. No se re-firman versiones ya
  firmadas.
- xpi firmados: subir cada `extension/signed/chambapp-firefox-X.Y.Z.xpi` existente como asset a una release
  `extension-vX.Y.Z` publicadas con tag sobre el commit que fijó esa versión en el manifest (creadas con
  `gh release create … --latest=false`; release-please no gestiona la extensión) y borrar `extension/signed/`.
- Almacén de firmados disponible **antes** de cualquier build (revisado tras R2-02): una release pública
  permanente `extension-firmadas` (prerelease, no «latest») cuyos assets son `chambapp-firefox-<versión>.xpi`.
  `sign-firefox.mjs` sube ahí el xpi firmado **antes del push** de la rama.
- `pack.mjs`: descarga `chambapp-firefox-<versión del manifest>.xpi` de esa release (caché en
  `extension/.signed-cache/`, ignorada). Modo estricto (`CHAMBAPP_REQUIRE_SIGNED=1`): si falta, **falla**. Estricto
  en: el build Docker de `release.yml` (build-arg), Vercel producción (`VERCEL_ENV=production`) y el job de
  extensión de `release.yml`. No estricto (aviso y xpi sin firmar) en desarrollo, CI de PRs y previews.
- `sign-firefox.mjs`: tras firmar, deja el xpi en la caché y lo sube al almacén `extension-firmadas` con `gh`.
- Publicación (job `extension`): empaqueta en modo estricto; si la versión del manifest en ese SHA no tiene
  release `extension-v<versión>`, la crea con tag sobre ese SHA y adjunta el xpi firmado y el zip (artefacto
  inmutable). `extension-latest` (alias mutable, usado como respaldo de descarga en `extensionDownload.ts`) solo
  se actualiza si `is_head` y la versión del manifest es ≥ la que ya tiene `extension-latest` (revisado tras
  R3-03): un reintento antiguo nunca la rebaja.
- Verificación: `npm run ext:pack` en limpio descarga el 0.8.0 firmado y `extension.json` marca `signed: true`;
  build Docker web idem; landing descarga el xpi firmado.

### PR 3 — Recordatorios

- Tipos (configurables en **Ajustes → Recordatorios**, guardados en `perfiles.preferencias.recordatorios`):
  1. **Salida**: fichaje abierto más de N h (por defecto 9 h) o pasada la hora objetivo del día + margen.
  2. **Sin imputar**: a una hora configurable (por defecto 17:30) si el imputado del día < fichado − umbral.
  3. **Semana sin enviar**: viernes a una hora configurable si hay partes de la semana sin enviar a Odoo.
  4. **Cronómetro olvidado**: cronómetro en marcha más de N h.
- Lógica pura en `src/domain/reminders.ts` (entrada: workspace, ahora, ajustes → lista de recordatorios con id
  estable por día) con tests unitarios (zonas horarias, festivos/vacaciones sin avisos, días no laborables).
- Un solo emisor de notificaciones del sistema (revisado tras P15-08):
  - Solo si la extensión conectada a esa cuenta **anuncia por el puente la capacidad `recordatorios` y el permiso
    `notifications` concedido** (revisado tras R2-05), la extensión es la única emisora de notificaciones del
    sistema; con extensiones antiguas (0.8.0, sin la capacidad) o sin permiso, emite la app. la app muestra
    el aviso dentro de la app (banner en Hoy) y reenvía «hecho» / «posponer 30 min» a la extensión por el puente
    (`app-bridge`).
  - Sin extensión, la app emite con la Notification API; una sola pestaña es la emisora (Web Locks, como ya usa el
    cronómetro) y las demás solo muestran el banner.
  - Registro de entregas y aplazamientos con clave `backend + cuenta + generación de datos (local) + id del
    recordatorio + fecha`, en `chrome.storage.local` (extensión) o `localStorage` (app). Al cambiar de cuenta o
    restaurar una copia la clave cambia y no se arrastran estados.
- Extensión: alarma de 1 min existente → calcula los mismos recordatorios con `src/domain/reminders.ts` (import
  compartido como ya hace con `src/domain`), muestra `chrome.notifications` (permiso **`notifications`** nuevo en el
  manifest) y al pulsar abre Chambapp. Datos solo en el navegador (revisado tras P15-09): si
  la cuenta usa almacenamiento en el navegador y no hay una pestaña desbloqueada que dé sus datos, la extensión
  solo calcula los recordatorios que no dependen de partes (salida del fichaje) y **suprime** «sin imputar»,
  «semana sin enviar» y «cronómetro olvidado» en lugar de avisar con datos incompletos.
- Extensión sube a **0.9.0** y se **firma** (`npm run ext:sign:firefox`) antes de hacer push; el xpi firmado va a
  la release `extension-v0.9.0` (flujo de PR 6) o, si PR 6 no está mergeada, a `extension/signed/` como hoy.
- Verificación: tests de dominio y de la clave del registro (cambio de cuenta, restauración, aplazamiento,
  traspaso app → extensión, modo navegador sin pestaña,
  app nueva con extensión 0.8.0 sin la capacidad); prueba manual con reloj simulado en `ui-smoke`; extensión en Chrome cargada sin
  empaquetar mostrando la notificación; e2e (si PR 2 ya está) de un recordatorio en la app.

### PR 4 — MCP: Copilot real y edición en la nube

- **Copilot real**: no puedo escribir en el chat de Copilot (VS Code es de nivel «solo clic» para el control del
  escritorio). Plan: (a) validar el servidor con **MCP Inspector** y con el cliente del SDK sobre HTTP y stdio;
  (b) revisar descripciones, esquemas y anotaciones con las pautas de VS Code (nombres ≤ 64, descripciones claras,
  enums); (c) añadir 3 herramientas de alto nivel: `cuadrar_dia` (propuesta para rellenar huecos sin parte),
  `preparar_envio_semana` (qué falta por imputar/enviar), `resumen_para_standup`; (d) **checklist de prueba manual**
  con Copilot en `docs/copilot-mcp.md` que el usuario ejecuta y cuyos resultados se incorporan antes del merge.
- **MCP en la nube**:
  - Migración nueva: tabla `tokens_mcp` (`id`, `usuario_id`, `nombre`, `hash` sha-256, `prefijo` visible, `creado_en`,
    `ultimo_uso_en`, `revocado_en`) con RLS (solo el propietario lee/revoca; nunca se guarda el token en claro);
    RPC `chambapp_crear_token_mcp(nombre)` → devuelve el token una sola vez; `chambapp_revocar_token_mcp(id)`;
    lookup como RPC **pública** `chambapp_mcp_resolver_token(p_hash)` `security definer` (revisado tras P15-05):
    `revoke all ... from public, anon, authenticated` y `grant execute ... to service_role`; el esquema
    `chambapp_private` sigue sin exponerse. Test: anon y authenticated no pueden llamarla.
  - Compatibilidad con la edición local y los tests (P15-07): los `grant ... to service_role` van dentro de un
    bloque `do $$ ... if exists (select from pg_roles where rolname = 'service_role') ... $$`; no se edita ninguna
    migración ni el shim ya aplicados. `tools/db-tests` cubre ambos casos (con y sin el rol).
  - Endpoint: función serverless de Vercel `api/mcp.ts` (Streamable HTTP sin estado, como `tools/mcp/http.ts`).
    Autentica `Authorization: Bearer chb_…` → hash → usuario (con la service role, secreto de Vercel) → firma un JWT
    corto (5 min, `role=authenticated`, `sub=usuario`) con el secreto JWT de Supabase y llama a PostgREST como ese
    usuario, de modo que **RLS y las RPC existentes** aplican igual que en la app.
    **Requisito de despliegue explícito** (revisado tras P15-11 y R2-07): `SUPABASE_JWT_SECRET` (secreto HS256
    del proyecto) y `SUPABASE_SERVICE_ROLE_KEY` como variables secretas de Vercel, que configura el usuario. Es el
    **único** modo soportado en este PR; un adaptador SQL queda fuera de alcance. Si el proyecto no tiene secreto
    HS256, el PR se entrega con el endpoint desactivado y se informa al usuario. El endpoint devuelve 503 claro si
    falta la configuración.
  - `tools/mcp/api.ts` se generaliza con un adaptador (local: PostgREST de Docker; nube: URL de Supabase + JWT)
    con capacidades explícitas (revisado tras P15-06): `generation` solo en local (la RPC
    `chambapp_copia_estado` y la cabecera de generación no existen en la nube). Bóveda fuera, igual que en local.
  - `vercel.json`: excluir `/api/` del rewrite a `index.html`; CSP no afecta (respuesta JSON).
  - Ajustes → Copilot también en la nube: crear/revocar tokens y botón «Añadir a VS Code» con `headers` +
    `inputs` (`password: true`).
  - Límite de peticiones por token (en memoria por instancia y `ultimo_uso_en`), tamaño máximo de cuerpo, logs sin
    datos.
- Verificación: tests de base de datos de tokens (RLS, revocación, hash, lookup inaccesible para anon y
  authenticated, migración aplicable sin `service_role`); tests del adaptador (local con generación, nube sin
  ella) en lectura y escritura; smoke del endpoint contra **Supabase local real** (`supabase start`, que firma
  con el secreto JWT por defecto) con todas las migraciones de la nube. Si Docker no está disponible al construir,
  el PR no se marca listo y se informa: no basta con un mock.

### PR 5 — Interfaz en 7 idiomas

- Librería: **i18next + react-i18next** (estándar, plurales e interpolación ICU-like) con catálogos JSON por idioma
  en `src/i18n/locales/<lng>/*.json`, por área (`common`, `landing`, `week`, `settings`…), cargados de forma
  diferida por idioma (code splitting).
- Idioma: `perfiles.preferencias.idioma`; antes de iniciar sesión, `localStorage` + `navigator.language`; selector
  en **Ajustes → Perfil** y en el pie de la landing. `<html lang>` actualizado.
- Fechas, horas y números con el locale elegido (`Intl`, Luxon `setLocale`); el formato de entrada de horas no
  cambia.
- Frontera con código compartido (revisado tras P15-10 y R2-06): `src/lib/supabase/errors.ts` y el código que
  importan la extensión y `tools/mcp` **conservan su salida en español** y no dependen de i18next. Para los textos
  que hoy genera el dominio y la app muestra, se añaden **metadatos estructurados sin quitar los textos actuales**:
  `src/domain/overlap.ts` añade `reasonCode` + `params` a los planes no válidos y `affectedItems` estructurados junto
  a `describeAffected()`; `dashboardSelectors.ts` añade `code` + `params` a cada aviso; las funciones de formato de
  `src/domain/time.ts` aceptan un `locale` opcional (por defecto `es`). La interfaz (`EntryModal`, `BreakModal`,
  avisos de Hoy/Semana, fechas) usa adaptadores de presentación con i18n. Tests: las salidas en español existentes
  no cambian (los 331 tests siguen verdes) y hay tests de los nuevos metadatos. La app traduce en
  la interfaz: `translateError(codigo)` en `src/i18n` mapea los códigos a claves y, si falta, usa
  `readableError`. Prueba: los bundles de `extension/dist` y `dist-firefox` son **idénticos** (hash) antes y
  después del PR; si no lo fueran, sube versión y se firma.
- Extracción: todos los textos visibles de la interfaz de `src/features`, `src/app`, `src/shared/ui` (incluidos
  `aria-label`, `title`, placeholders, CSV y PDF) pasan a claves; los literales de datos (códigos RPC, nombres de
  campos) no. Script `npm run i18n:check` que falla si un idioma no tiene todas las claves de `es` o sobran, y una
  regla ESLint (`i18next/no-literal-string` en modo JSX) para evitar textos nuevos sin traducir.
- Traducciones: es (original), en, fr, ca, gl, eu, zh-Hans hechas por Claude, revisadas para términos de dominio
  con un glosario (`fichaje`, `parte`, `imputar`, `asuntos propios`…) en `src/i18n/GLOSARIO.md`.
- Tests: `i18n:check`, test de que la app renderiza en cada idioma sin claves sin resolver (ui-smoke + Playwright si
  PR 2 está), y los 331 tests actuales verdes.
- Extensión: fuera de alcance (PR posterior).

## No objetivos

- Reescribir historia de git, cambiar el modelo de datos existente (salvo `tokens_mcp`), app de escritorio Tauri,
  traducción de la extensión, OAuth para el MCP de la nube.

## Riesgos abiertos

1. El PR de release recibe CI por `workflow_dispatch`; si GitHub cambiara ese comportamiento, el maintainer cierra
   y reabre el PR (nunca bypass).
2. El MCP de la nube necesita que el usuario configure secretos en Vercel (JWT o conexión SQL).
3. Tamaño y calidad de las traducciones (eu, gl, zh) sin revisión nativa.
4. Conflictos entre PRs que tocan los mismos ficheros (README, package.json, Ajustes): orden de merge fijado arriba.
5. La prueba con Copilot real depende del usuario.

## Verificación global

Para cada PR: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`,
`npm run build:local` y el CI de GitHub en verde; inspección del diff por una sesión nueva de Codex; pruebas
específicas listadas en cada PR. Las PRs quedan abiertas para que el usuario decida el merge.
