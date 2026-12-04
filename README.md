# Chambapp

Chambapp sirve para fichar la jornada, registrar el tiempo de cada tarea y cerrar la semana sabiendo cuánto has imputado. Envía los partes a Odoo y trae los fichajes de Hera con su extensión de navegador. Incluye notas y contraseñas cifradas, calendario de días libres y herramientas de cálculo.

Hay dos ediciones con el mismo código:

| Edición                     | Dónde están los datos                                               | Cuentas                    | Para quién                                     |
| --------------------------- | ------------------------------------------------------------------- | -------------------------- | ---------------------------------------------- |
| **Nube**                    | Supabase. Se publica en Vercel: https://chambapp-tracker.vercel.app | Sí (correo o proveedores)  | Uso normal desde cualquier equipo              |
| **Chambapp local (Docker)** | Una base de datos PostgreSQL en tu PC; nada sale del equipo         | No (un único usuario fijo) | Quien no quiere datos de trabajo en servidores |

En la edición en la nube puedes además guardar proyectos, tareas y partes **solo en el navegador** (ver [Datos en el navegador](#datos-en-el-navegador)).

## Índice

1. [Qué puedes hacer](#qué-puedes-hacer)
2. [Cómo se cuenta el tiempo](#cómo-se-cuenta-el-tiempo)
3. [Extensión de navegador](#extensión-de-navegador)
4. [Seguridad y privacidad](#seguridad-y-privacidad)
5. [Chambapp local: instalar](#chambapp-local-instalar)
6. [Chambapp local: actualizar](#chambapp-local-actualizar)
7. [Chambapp local con Copilot (MCP)](#chambapp-local-con-copilot-mcp)
8. [Desarrollo](#desarrollo)
9. [Supabase (edición en la nube)](#supabase-edición-en-la-nube)
10. [Pruebas](#pruebas)
11. [Publicación y CI](#publicación-y-ci)
12. [Estructura del repositorio](#estructura-del-repositorio)
13. [Más documentación](#más-documentación)

---

## Qué puedes hacer

El menú lateral tiene ocho entradas. **Ajustes** está al pie, junto al perfil, y el logo lleva a **Hoy**.

### Hoy (`/resumen`)

- Fichar entrada y salida con la hora del servidor, o a mano.
- Iniciar, pausar y detener el cronómetro de una tarea, también «a otra hora» (inicio retroactivo).
- Métricas del día: **fichado**, **imputado**, **% del día** con semáforo y **descansos**.
- Avisos de la semana (días sin cuadrar, partes pendientes de enviar a Odoo).
- Botones **Nuevo registro**, **Descanso** y **Ver semana**. Las flechas y el selector de fecha muestran cualquier otro día.

### Semana (`/semana`)

- Cabecera con la semana, navegación (anterior, **Hoy**, siguiente) y métricas: % imputado, fichado frente al objetivo (descontando asuntos propios), imputado y descansos.
- **Gráfico de barras** de fichado frente a imputado. Al pulsar un día se abre su detalle.
- Una fila por día con fichado, imputado, **%** (verde 90–100 %, ámbar 85–90 %, rojo por debajo o por encima de 100 %; umbrales configurables) y estado en Odoo.
- **Detalle del día**:
  - Línea de tiempo con los fichajes, cada parte con el nombre de su tarea y un color según su estado (**imputado**, **sin imputar**, **en curso**), los descansos y el tiempo fichado sin parte.
  - Al pasar el ratón por una barra se resalta su tarjeta y al revés; pulsar una barra abre la tarjeta de la tarea.
  - Jornada con sus fichajes y descansos (añadir, editar).
  - Partes agrupados por tarea y día, con su imputación y el envío a Odoo.
- **Enviar a Odoo** la semana, **Nuevo parte**, **Imprimir / PDF** y **Descargar CSV** (con la columna «Imputado Odoo», que suma lo mismo que la pantalla).

### Registros

- **Partes** (`/partes-de-horas`): buscar, filtrar por proyecto, estado en Odoo y fechas, editar y exportar a CSV.
- **Fichajes** (`/fichajes`): entrada manual, salida manual, tramo completo, correcciones y solicitudes de Hera.

### Tareas

- **Tareas** (`/tareas`): estados (pendiente, en curso, completada), estimación y consumo, ID y enlace de Odoo, cronómetro, partes por jornada, notas asociadas y **notas temporales**: apuntes en texto plano dentro de la propia tarea (sin cifrar), que se pueden tachar y borrar.
- **Proyectos y clientes** (`/proyectos`): presupuesto, archivo y, con datos en el navegador, mover un proyecto entre la nube y el navegador.

### Calendario (`/calendario`)

- Festivos y vacaciones: el día queda con objetivo cero.
- Sincronización de festivos nacionales y regionales (Nager.Date).
- **Asuntos propios**: eliges un día y unas horas, que se restan del objetivo de ese día y de la semana. Si configuras una bolsa anual en **Ajustes → Jornada**, muestra las horas usadas y las disponibles.

### Notas (`/notas`)

Notas en Markdown con vista de edición, vista previa y vista dividida, importación y descarga de `.md` y asociación con proyectos y tareas. Se guardan **cifradas** con tu clave maestra.

### Contraseñas (`/contrasenas`)

Bóveda de credenciales cifrada en el navegador, ligada a proyectos. La extensión puede rellenarlas en las webs.

### Herramientas

- **Porcentajes**: el 80 %, el 90 % o el porcentaje que quieras de un tiempo.
- **Calculadora de horas**: tiempo transcurrido entre dos horas (también pasada la medianoche) y **lo que queda de un tiempo** al restarle otros (por ejemplo, 8 h − 1 h 45 min = 6 h 15 min). Si lo restado supera el tiempo de partida, te dice cuánto te pasas.
- **Datos ficticios**: genera datos de prueba.
- **Utilidades de desarrollo (JSON)**:
  - Editor con números de línea, plegado y errores en línea.
  - Vista en **árbol** (tipos, búsqueda, copiar la ruta JSON Pointer) o en **grafo**.
  - **Formatear** (sangría, ordenar claves, copiar y descargar).
  - **Comparar** dos JSON con un resumen de lo añadido, eliminado y modificado.

### Ajustes (`/ajustes`)

- **Perfil**: nombre, espacio, zona horaria y región de festivos.
- **Jornada**: modelos de 35, 37,5 y 40 h, horas semanales repartidas por igual o día a día; umbrales del % imputado; bolsa anual de asuntos propios.
- **Redondeo**: 0, 5, 10, 15, 30 o 60 minutos.
- **Datos**: dónde se crean los proyectos (nube o navegador), copias de seguridad y aviso de copia pendiente.
- **Extensión**, **Seguridad** (clave maestra y bóveda).

Las direcciones antiguas siguen funcionando: `/mi-semana`, `/parte-semanal` y `/tablero` llevan a Semana; `/registros` abre Partes y `/herramientas` abre Porcentajes.

---

## Cómo se cuenta el tiempo

| Concepto            | Regla                                                                                                                                                                                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fichaje**         | Entrada y salida exactas, sin redondeo. Varias sesiones al día, una abierta como máximo y tramos que cruzan la medianoche. No se solapan entre sí.                                                                      |
| **Parte**           | Tiempo de una tarea con inicio y fin exactos (con segundos). Cada parte guarda el redondeo vigente al crearlo.                                                                                                          |
| **Imputado**        | Los partes de una misma tarea y día se suman y se redondean **una sola vez** hacia arriba, igual que se envían a Odoo. Cada imputación ya enviada se redondea por separado.                                             |
| **% del día**       | Imputado ÷ fichado. Puede superar el 100 %. Un fichaje abierto aporta tiempo provisional.                                                                                                                               |
| **Solapes**         | Si un parte pisa a otro, **la tarea más larga se recorta o se divide en dos y la más corta queda en medio**. Antes de guardar se muestra qué cambiará. Nunca se tocan partes imputados en Odoo, en curso ni enviándose. |
| **Descansos**       | Tienen prioridad sobre cualquier tarea: cortan los partes que pisan, los partes nuevos se parten a su alrededor y un cronómetro que pasó por encima se corta al detenerlo. No cuentan como tiempo sin parte.            |
| **Asuntos propios** | Se restan del objetivo del día elegido. Festivos y vacaciones anulan el día entero.                                                                                                                                     |
| **Objetivo**        | Sale del reparto semanal de **Ajustes → Jornada**. Cambiarlo crea una configuración nueva desde el lunes que elijas; las semanas ya generadas conservan su objetivo.                                                    |

El cronómetro guarda cada operación (iniciar, detener) antes de enviarla. Si falla la red, **Reintentar** repite la misma operación y el servidor evita duplicarla. Las pestañas se coordinan con Web Locks.

---

## Extensión de navegador

Funciona en Chrome, Edge y Firefox (140 o superior), con la nube o con Chambapp local (**Opciones → Conexión**).

- **Odoo**: importa la tarea que tienes abierta en Odoo y envía los partes desde Semana. Crea la línea de horas en la propia web de Odoo, con tu sesión y sin API, comprueba que se guardó y la marca como imputada.
- **Hera**: añade tu último fichaje con un clic o **recupera los fichajes de una semana**: eliges la semana con las flechas y añade todos sus fichajes disponibles sin duplicar los que ya tienes. Lee también las solicitudes de cambio pendientes.
- **Contraseñas**: desbloquea la bóveda, sugiere las de la web actual y las rellena.

**Descargarla**: el botón del menú lateral ofrece **Descargar extensión** si no está instalada, **Actualizar extensión** si hay una versión nueva y **Conectar extensión** si falta iniciar sesión. Cuando está al día solo muestra «Extensión conectada». En Firefox se descarga la versión **firmada por Mozilla** y se instala con un clic. En Chrome y Edge es un zip que se carga como «descomprimida».

Desarrollo y firma: [docs/extension.md](docs/extension.md).

---

## Seguridad y privacidad

- **Nube**: todas las tablas tienen RLS y cada cuenta solo ve lo suyo. Las escrituras pasan por funciones RPC que validan la propiedad y las versiones. El cliente solo usa la clave publicable.
- **Bóveda**: notas y contraseñas se cifran en el navegador (AES-GCM, clave envuelta con PBKDF2-SHA-256 de 600 000 iteraciones). El servidor nunca ve la clave maestra.
- **Notas temporales**: van sin cifrar (por diseño, para apuntes rápidos); para algo privado usa **Notas**.
- **Chambapp local**: un solo puerto en `127.0.0.1`, protegido frente a DNS rebinding y CSRF; la base de datos y la API no publican puertos.
- **Datos en el navegador** <a id="datos-en-el-navegador"></a>: en **Ajustes → Datos → En este navegador**, los proyectos, tareas y partes nuevos se guardan cifrados en IndexedDB y no en Supabase. Más en [docs/datos-locales.md](docs/datos-locales.md).

Detalles: [docs/seguridad.md](docs/seguridad.md).

---

## Chambapp local: instalar

**Requisitos**: Docker Desktop (Windows o macOS) o Docker Engine con Compose v2 (Linux).

1. Consigue `docker/docker-compose.yml`: clona el repositorio o descarga solo ese archivo.
2. Arranca:

   ```powershell
   docker compose -f docker/docker-compose.yml up -d
   ```

3. Abre http://127.0.0.1:47800. La primera vez aparece la configuración inicial (perfil, jornada, redondeo, zona horaria y Odoo).
4. Instala la extensión desde el botón **Descargar extensión** del menú lateral. La que trae la versión local ya viene conectada a `http://127.0.0.1:47800`.

**Ajustes opcionales**: copia `docker/.env.example` como `docker/.env` para cambiar el puerto (`CHAMBAPP_PORT`), la contraseña interna de la base de datos (`CHAMBAPP_DB_PASSWORD`, antes del primer arranque), el registro y versión de las imágenes (`CHAMBAPP_IMAGE_PREFIX`, `CHAMBAPP_TAG`) o el volumen de datos (`CHAMBAPP_VOLUME`). Si cambias el puerto, cámbialo también en **Opciones de la extensión → Conexión**.

**Si el paquete de imágenes es privado**, inicia sesión una vez con un token de GitHub de solo lectura de paquetes (`read:packages`):

```powershell
docker login ghcr.io -u TU_USUARIO_DE_GITHUB
```

**Uso diario**: los contenedores arrancan solos con Docker. Para pararlos sin perder nada, `docker compose -f docker/docker-compose.yml stop`; para volver, `start`.

Más detalles (arquitectura, copias de bajo nivel, desinstalar): [docker/README.md](docker/README.md).

---

## Chambapp local: actualizar

Cada subida a `main` publica imágenes nuevas (`latest`) y una extensión nueva. Tus datos están en un volumen de Docker y **no se tocan al actualizar**. Las migraciones nuevas de la base de datos se aplican solas al arrancar y una migración que falla no deja nada a medias.

### Paso 0 — Haz una copia (recomendado)

En la app: **Ajustes → Datos → Descargar copia**, con «Cifrar con contraseña». Si algo sale mal, **Importar copia** lo restaura todo.

### Paso 1 — Actualiza el repositorio (si lo tienes clonado)

```powershell
git checkout main
```

```powershell
git pull
```

Si solo descargaste `docker-compose.yml`, vuelve a descargarlo por si ha cambiado y salta al paso 2.

### Paso 2 — Actualiza los contenedores

**Opción A: imágenes publicadas** (lo normal, sin compilar nada):

```powershell
docker compose -f docker/docker-compose.yml pull
```

```powershell
docker compose -f docker/docker-compose.yml up -d
```

**Opción B: compilar desde tu copia del repositorio** (por ejemplo, para probar cambios que aún no están publicados):

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.build.yml up -d --build
```

Para fijar una versión concreta en lugar de `latest`, pon `CHAMBAPP_TAG=sha-<commit>` en `docker/.env` y repite la opción A.

### Paso 3 — Comprueba que ha ido bien

```powershell
docker compose -f docker/docker-compose.yml ps -a
```

`db`, `api` y `web` deben estar en marcha y `migrate` terminado con código 0. Si `migrate` falla, mira el motivo:

```powershell
docker compose -f docker/docker-compose.yml logs migrate
```

Abre http://127.0.0.1:47800 y recarga con `Ctrl + F5` para descartar la versión anterior de la caché del navegador.

### Paso 4 — Actualiza la extensión

Si hay una versión nueva, el menú lateral muestra **Actualizar extensión**.

- **Firefox**: pulsa el botón y acepta la instalación. Es la versión firmada y sustituye a la anterior.
- **Chrome / Edge**:
  1. Pulsa el botón para descargar el zip y descomprímelo **en la misma carpeta** que cargaste la primera vez (sustituyendo los archivos).
  2. En `chrome://extensions` (o `edge://extensions`) pulsa **Recargar** en la tarjeta de Chambapp.
  3. Recarga las pestañas de Chambapp, Odoo y Hera.
- **Desde el repositorio**: `npm ci`, luego `npm run ext:pack:local` (o `npm run ext:build` para la de la nube). Carga o recarga `extension/dist` en Chrome/Edge, o el `.xpi` de `public/downloads/` en Firefox.

Si el botón sigue diciendo **Actualizar**, la pestaña aún tiene la versión anterior: recarga la página.

### Paso 5 — Si trabajas con el código (opcional)

```powershell
npm ci
```

Hace falta cuando cambian las dependencias, por ejemplo al añadir CodeMirror para las utilidades JSON. Para probar tus cambios con la base de datos local, compila las imágenes con la opción B del paso 2: la edición local habla con la API en su mismo origen (`/rest/v1`), que sirve el contenedor `web`.

### Problemas frecuentes

| Síntoma                                         | Solución                                                                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pull` pide credenciales o da `denied`          | `docker login ghcr.io` con un token `read:packages` (paquete privado).                                                                           |
| La app no abre en el puerto                     | Comprueba `docker compose ... ps -a` y que `CHAMBAPP_PORT` no esté ocupado.                                                                      |
| `migrate` se detiene con «migración modificada» | Una migración ya aplicada cambió de contenido. No la edites: actualiza a la última versión de `main` o restaura la copia.                        |
| La extensión no conecta tras cambiar el puerto  | **Opciones de la extensión → Conexión** con la nueva dirección, y acepta el permiso.                                                             |
| Quiero volver a la versión anterior             | Pon `CHAMBAPP_TAG=sha-<commit anterior>` en `docker/.env`, `pull` y `up -d`. Si la versión nueva ya migró la base, restaura la copia del paso 0. |

---

## Chambapp local con Copilot (MCP)

Chambapp local incluye un servidor MCP (el contenedor `mcp`, servido en `http://127.0.0.1:47800/mcp`) para que GitHub Copilot en modo agente, u otro asistente compatible, lea y cambie tus datos igual que tú desde la app. Abarca el estado del día y de la semana, el cronómetro, los partes (con las mismas reglas de solapes y descansos), los fichajes, los proyectos, las tareas, las notas temporales, el calendario y la jornada. Las notas cifradas y las contraseñas quedan fuera.

**Conectarlo**: en **Ajustes → Copilot**, pulsa **Añadir a VS Code**. Configuración manual, seguridad y lista de herramientas: [docs/copilot-mcp.md](docs/copilot-mcp.md).

---

## Desarrollo

**Requisitos**: Node.js 24 y npm. Docker solo hace falta para la edición local o para Supabase local.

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
- Proveedores sociales (Google, Apple, Microsoft, GitHub…): la pantalla solo muestra los habilitados; necesitan una aplicación OAuth configurada en Supabase. Ver [docs/oauth.md](docs/oauth.md).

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

`db:plan` enseña qué falta sin aplicar nada; `db:migrate` lo aplica y `db:status` muestra el historial. Supabase local: `npm run db:start` / `npm run db:stop`. Guía: [docs/ejecutar-migraciones.md](docs/ejecutar-migraciones.md). Modelo y llamadas RPC: [docs/base-de-datos.md](docs/base-de-datos.md).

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

## Publicación y CI

| Al subir a `main`                    | Qué se publica                                                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Vercel                               | La web en producción (https://chambapp-tracker.vercel.app), con la extensión para descargar.                                      |
| `.github/workflows/docker-local.yml` | Tests y las imágenes `chambapp-local-db` y `chambapp-local-web` en GHCR (`latest` y `sha-<commit>`, amd64 y arm64).               |
| `.github/workflows/extension.yml`    | La extensión (zip y xpi) en la release [`extension-latest`](https://github.com/HERRERA99/Chambapp/releases/tag/extension-latest). |

Las migraciones de la nube **no** se aplican solas: ejecuta `npm run db:migrate` cuando haya migraciones nuevas. Para una versión nueva de la extensión, sube `version` en `extension/manifest.json`, firma con `npm run ext:sign:firefox` y haz commit del `.xpi` de `extension/signed/`.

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

---

## Más documentación

- [docker/README.md](docker/README.md): Chambapp local en detalle.
- [docs/copilot-mcp.md](docs/copilot-mcp.md): Copilot y Chambapp local (servidor MCP).
- [docs/extension.md](docs/extension.md): extensión (instalar, compilar, firmar, probar).
- [docs/datos-locales.md](docs/datos-locales.md): datos guardados en el navegador.
- [docs/seguridad.md](docs/seguridad.md): modelo de seguridad.
- [docs/base-de-datos.md](docs/base-de-datos.md): tablas y RPC.
- [docs/ejecutar-migraciones.md](docs/ejecutar-migraciones.md): migraciones en la nube.
- [docs/oauth.md](docs/oauth.md): proveedores de inicio de sesión.
- [docs/planes](docs/planes): decisiones de cada iteración (el Plan 14 cubre solapes, descansos, asuntos propios y notas temporales).
