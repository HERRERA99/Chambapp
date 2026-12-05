# Desarrollo

Cómo preparar el entorno, ejecutar las pruebas y cómo se publica Chambapp. Para proponer cambios, lee también [CONTRIBUTING.md](../CONTRIBUTING.md).

## Índice

1. [Entorno](#entorno)
2. [Supabase (edición en la nube)](#supabase-edición-en-la-nube)
3. [Pruebas](#pruebas)
4. [Integración y publicación continuas](#integración-y-publicación-continuas)
5. [Estructura del repositorio](#estructura-del-repositorio)

---

## Entorno

**Requisitos**: Node.js 24 (ver `.nvmrc`) y npm. Docker solo hace falta para la edición local o para Supabase local.

```powershell
npm ci
```

```powershell
Copy-Item .env.example .env.local
```

Completa `.env.local`:

```dotenv
VITE_SUPABASE_URL=https://<referencia>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_<clave-publicable>
SUPABASE_PROJECT_REF=<referencia>
```

Solo se usa la clave **publicable**. Las claves administrativas, el token de la CLI y las credenciales de Mozilla (`AMO_API_KEY`, `AMO_API_SECRET`) nunca van en variables `VITE_`. `.env.local` está ignorado por Git.

| Comando                    | Para qué                                                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`              | App de la nube en http://127.0.0.1:5173                                                                                                             |
| `npm run dev:local`        | Interfaz en modo local (`VITE_EDITION=local`); la API debe estar en el mismo origen, así que para probarla con datos usa `docker-compose.build.yml` |
| `npm run build`            | Typecheck, empaquetado de la extensión y compilación de la nube                                                                                     |
| `npm run build:local`      | Compilación de la edición local                                                                                                                     |
| `npm run preview`          | Sirve la compilación                                                                                                                                |
| `npm run ext:build`        | Compila la extensión en `extension/dist` y `extension/dist-firefox`                                                                                 |
| `npm run ext:watch`        | Recompila la extensión al guardar                                                                                                                   |
| `npm run ext:pack`         | Empaqueta la extensión para la descarga de la web (`public/downloads`)                                                                              |
| `npm run ext:pack:local`   | Igual, pero solo local (sin nube)                                                                                                                   |
| `npm run ext:sign:firefox` | Firma la extensión con Mozilla (sube antes `version` en `extension/manifest.json`)                                                                  |
| `npm run format`           | Aplica Prettier                                                                                                                                     |

**Vista de prueba sin backend**: `npx vite tools/ui-smoke --config tools/ui-smoke/vite.config.ts` abre la app con datos ficticios en http://127.0.0.1:5174, útil para revisar pantallas.

---

## Supabase (edición en la nube)

### Autenticación

- En **Authentication → URL Configuration**, añade `http://127.0.0.1:5173/**` para desarrollo. En producción, el **Site URL** es el dominio definitivo y se permiten `/login` (con `returnTo`) y `/recuperar-contrasena`.
- El registro respeta **Confirm email**. La recuperación de contraseña envía un enlace a `/recuperar-contrasena`.
- Proveedores sociales (Google, Apple, Microsoft, GitHub…): la pantalla solo muestra los habilitados; necesitan una aplicación OAuth configurada en Supabase. Ver [docs/oauth.md](oauth.md).

### Migraciones

Están en `supabase/migrations` y son las mismas que usa Chambapp local.

```powershell
npm run db:login
```

```powershell
npm run db:link
```

```powershell
npm run db:plan
```

```powershell
npm run db:migrate
```

`db:plan` enseña qué falta sin aplicar nada; `db:migrate` lo aplica y `db:status` muestra el historial. Supabase local: `npm run db:start` / `npm run db:stop`. Guía: [docs/ejecutar-migraciones.md](ejecutar-migraciones.md). Modelo y llamadas RPC: [docs/base-de-datos.md](base-de-datos.md).

---

## Pruebas

```powershell
npm run typecheck
```

```powershell
npm run lint
```

```powershell
npm test
```

```powershell
npm run format:check
```

`npm test` cubre redondeo, zonas horarias y cambios de hora, solapes y descansos, semana e imputación, Hera, extensión, copias, almacenamiento local, cronómetro y utilidades.

**Base de datos sin Docker** (PostgreSQL 17 embebido con datos sintéticos; no toca la base alojada):

```powershell
npm run db:test:install
```

```powershell
npm run db:test
```

Aplica todas las migraciones (nube y local) y verifica RLS, propiedad, versiones, redondeo, fichajes, Odoo, descansos, asuntos propios, notas temporales, concurrencia y las copias de la edición local.

Hay además pruebas de humo de la extensión y de Docker en `tools/ext-smoke` y `tools/docker-smoke`.

---

## Integración y publicación continuas

Todo cambio entra en `main` por pull request. La rama está protegida: no admite force-push ni borrado, y el check **CI** debe estar en verde para mergear.

### CI (`.github/workflows/ci.yml`)

Se ejecuta en cada pull request, en cada subida a `main` y en la cola de merge. Los trabajos corren en paralelo:

| Trabajo                   | Qué comprueba                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------- |
| Lint y formato            | `npm run lint` y `npm run format:check`.                                               |
| Typecheck                 | App, extensión y servidor MCP (`npm run typecheck`).                                   |
| Tests unitarios           | `npm test`.                                                                            |
| Tests de base de datos    | Todas las migraciones (nube y local) sobre PostgreSQL 17 embebido (`npm run db:test`). |
| Build                     | Web de la nube con la extensión, web local y paquete del servidor MCP.                 |
| Imagen `chambapp-local-*` | Construye las tres imágenes Docker (`linux/amd64`) sin publicarlas.                    |
| Secretos (gitleaks)       | Busca claves y credenciales en todo el historial de git.                               |
| End-to-end (Playwright)   | Levanta Chambapp local desde el checkout y recorre los flujos clave en Chromium.       |
| Workflows                 | `actionlint` sobre `.github/workflows`.                                                |
| **CI**                    | Agrega los anteriores: es el único check obligatorio de la rama `main`.                |

Además, en cada pull request:

- **CodeQL** (`codeql.yml`) analiza el código TypeScript/JavaScript y los workflows (también cada lunes).
- **Revisión de dependencias** (`dependency-review.yml`) rechaza dependencias nuevas con vulnerabilidades altas o licencias incompatibles.
- **Dependabot** (`.github/dependabot.yml`) propone cada semana las actualizaciones de npm, GitHub Actions y las imágenes base de Docker, agrupadas.

### Publicación (`.github/workflows/release.yml`)

Cuando el CI pasa en un commit de `main`, se publica ese mismo commit:

| Qué                        | Dónde                                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Imágenes de Chambapp local | GHCR: `chambapp-local-db`, `chambapp-local-web` y `chambapp-local-mcp` (`latest`, `X.Y.Z`/`X.Y`/`X` y `sha-<commit>`, amd64 y arm64), con SBOM y atestación de procedencia. |
| Extensión de navegador     | Release [`extension-latest`](https://github.com/HERRERA99/Chambapp/releases/tag/extension-latest) (zip y xpi).                                                              |
| Web en la nube             | Vercel despliega `main` (https://chambapp-tracker.vercel.app) y crea vistas previas de cada pull request.                                                                   |

Se puede relanzar a mano desde **Actions → Publicación → Run workflow** indicando el SHA de un commit de `main` cuyo CI esté en verde.

### Versiones (release-please)

La app sigue [versionado semántico](https://semver.org/lang/es/) a partir de **1.0.0** y los commits siguen [Conventional Commits](https://www.conventionalcommits.org/es/). Tras cada subida a `main`, [release-please](https://github.com/googleapis/release-please) mantiene abierto un pull request **«chore: release X.Y.Z»** que sube la versión de `package.json` y añade la sección a `CHANGELOG.md` (`feat` → versión menor, `fix` → parche, `!` o `BREAKING CHANGE` → mayor). El CI de ese pull request se lanza solo.

Al mergearlo, la publicación de ese commit crea el tag `vX.Y.Z`, la release de GitHub con sus notas y las imágenes `X.Y.Z`, `X.Y` y `X`. Las decisiones las toma `tools/release/release.mjs` a partir del estado de git en ese SHA, así que un reintento no duplica nada y una ejecución atrasada nunca mueve `latest`, `X.Y` ni `X` hacia atrás.

Requisito del repositorio: **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**.

La extensión tiene su propia versión en `extension/manifest.json` (release-please no la toca).

Las migraciones de la nube **no** se aplican solas: ejecuta `npm run db:migrate` cuando haya migraciones nuevas. Para una versión nueva de la extensión, sube `version` en `extension/manifest.json`, firma con `npm run ext:sign:firefox` y haz commit del `.xpi` de `extension/signed/`.

Para comprobar las imágenes publicadas:

```bash
gh attestation verify oci://ghcr.io/herrera99/chambapp-local-web:latest --owner HERRERA99
```

---

## Estructura del repositorio

| Ruta            | Contenido                                                                     |
| --------------- | ----------------------------------------------------------------------------- |
| `src/app`       | Rutas, menú, layout y protección de sesión.                                   |
| `src/features`  | Una carpeta por funcionalidad: páginas, componentes, hooks y su CSS.          |
| `src/domain`    | Reglas de negocio puras: tiempo, solapes, descansos, calendario, notas.       |
| `src/lib`       | Supabase (cliente, RPC, validación), datos en el navegador, cifrado y copias. |
| `src/shared/ui` | Componentes reutilizables: botones, formularios, paneles, gráficos, diálogos. |
| `src/styles`    | Tokens de diseño y estilos compartidos.                                       |
| `extension`     | Extensión de navegador, versiones firmadas y scripts de empaquetado y firma.  |
| `supabase`      | Migraciones, configuración de la CLI y verificación.                          |
| `docker`        | Chambapp local: compose, imágenes y migraciones solo locales.                 |
| `tests`         | Pruebas unitarias (`npm test`).                                               |
| `tools`         | Pruebas de base de datos, de humo y vista de prueba (`ui-smoke`).             |
| `tools/mcp`     | Servidor MCP de Chambapp local para Copilot (contenedor y stdio).             |
| `docs`          | Documentación técnica y planes de cada iteración (`docs/planes`).             |
| `video`         | Vídeo promocional (Remotion), independiente de la app.                        |
