<div align="center">

<img src="public/video/chambapp-promo-poster.jpg" alt="Chambapp — cada minuto, en su sitio" width="720">

# Chambapp

**Ficha la jornada, registra el tiempo de cada tarea y cierra la semana sabiendo cuánto has imputado.**

[![CI](https://github.com/HERRERA99/Chambapp/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/HERRERA99/Chambapp/actions/workflows/ci.yml)
[![CodeQL](https://github.com/HERRERA99/Chambapp/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/HERRERA99/Chambapp/actions/workflows/codeql.yml)
[![Publicación](https://github.com/HERRERA99/Chambapp/actions/workflows/release.yml/badge.svg)](https://github.com/HERRERA99/Chambapp/actions/workflows/release.yml)
[![Licencia: AGPL-3.0-or-later](https://img.shields.io/badge/licencia-AGPL--3.0--or--later-blue)](LICENSE)
[![Node.js 24](https://img.shields.io/badge/node-24-339933?logo=node.js&logoColor=white)](.nvmrc)

[App web](https://chambapp-tracker.vercel.app) ·
[Edición local (Docker)](docker/README.md) ·
[Guía de uso](docs/guia-de-uso.md) ·
[Contribuir](CONTRIBUTING.md) ·
[English](README.md) · **Español**

</div>

---

Chambapp es un registro de tiempo para quien imputa horas en **Odoo** y ficha con **Hera**. Guarda
los fichajes y el tiempo de cada tarea, redondea igual que Odoo y enseña la semana de un vistazo,
para que el porcentaje imputado cuadre antes de enviarlo. La extensión de navegador importa tareas
de Odoo, envía los partes y trae tus fichajes de Hera con un clic.

## Funcionalidades

- ⏱️ **Cronómetro y fichajes**: inicia, pausa y detén el cronómetro de una tarea (también con hora
  pasada); ficha entrada y salida con la hora del servidor o a mano, con tramos que cruzan la
  medianoche.
- 📅 **Semana**: fichado frente a imputado por día, % con semáforo y umbrales configurables, línea
  de tiempo del día, informe imprimible y CSV.
- 🧩 **Solapes y descansos**: los partes que se pisan se recortan o se dividen con vista previa; los
  descansos siempre tienen prioridad.
- 🔁 **Odoo y Hera**: importa la tarea abierta en Odoo, envía los partes de la semana y recupera una
  semana entera de fichajes de Hera con la extensión (Chrome, Edge y Firefox).
- 🗓️ **Calendario**: festivos (sincronizados con Nager.Date), vacaciones y asuntos propios que
  descuentan del objetivo del día.
- 🔐 **Bóveda cifrada**: notas en Markdown y contraseñas cifradas en el navegador (AES-GCM,
  PBKDF2-SHA-256 con 600 000 iteraciones). El servidor nunca ve tu clave maestra.
- 🐳 **Edición local**: toda la app en Docker en `127.0.0.1`, sin cuentas y sin que nada salga de tu
  equipo.
- 🤖 **Copilot (MCP)**: la edición local incluye un servidor MCP para que GitHub Copilot u otro
  cliente MCP lea y cambie tus datos con las mismas reglas que la app.

## Ediciones

| Edición                                       | Dónde están los datos                                                     | Cuentas                     |
| --------------------------------------------- | ------------------------------------------------------------------------- | --------------------------- |
| **Nube**: https://chambapp-tracker.vercel.app | Supabase (PostgreSQL con RLS), o solo en tu navegador (IndexedDB cifrado) | Correo o proveedores        |
| **Chambapp local (Docker)**                   | Una base de datos PostgreSQL en tu PC                                     | No (un único usuario local) |

Las dos ediciones usan el mismo código y las mismas migraciones.

## Empezar

### Usar la edición en la nube

Abre **https://chambapp-tracker.vercel.app**, crea una cuenta y sigue la configuración inicial.

### Chambapp local con Docker

Requisitos: Docker Desktop (Windows, macOS) o Docker Engine con Compose v2 (Linux).

```bash
curl -O https://raw.githubusercontent.com/HERRERA99/Chambapp/main/docker/docker-compose.yml
docker compose up -d
```

Abre **http://127.0.0.1:47800**. Actualizar, copias de seguridad, cambiar el puerto y problemas
frecuentes: [guía de Chambapp local](docker/README.md).

### Desarrollar

```bash
git clone https://github.com/HERRERA99/Chambapp.git
cd Chambapp
npm ci
npx vite tools/ui-smoke --config tools/ui-smoke/vite.config.ts   # interfaz con datos ficticios, sin backend
```

Entorno completo (Supabase, variables, scripts y pruebas): [docs/desarrollo.md](docs/desarrollo.md).

## Tecnología

| Área      | Tecnología                                                                     |
| --------- | ------------------------------------------------------------------------------ |
| Frontend  | React 19, TypeScript, Vite, TanStack Query, Luxon                              |
| Backend   | PostgreSQL 17 con RLS y funciones RPC: Supabase (nube) o PostgREST (local)     |
| Extensión | Manifest V3 para Chrome, Edge y Firefox                                        |
| Local     | Docker Compose: PostgreSQL, PostgREST, nginx y el servidor MCP                 |
| Calidad   | ESLint, Prettier, test runner de Node, pruebas con PostgreSQL embebido, CodeQL |

## Documentación

| Guía                                    | Contenido                                                          |
| --------------------------------------- | ------------------------------------------------------------------ |
| [Guía de uso](docs/guia-de-uso.md)      | Cada pantalla, las reglas de tiempo, la extensión y la privacidad. |
| [Chambapp local](docker/README.md)      | Instalar, actualizar, copias y desinstalar.                        |
| [Extensión](docs/extension.md)          | Instalar, compilar, firmar y probar la extensión.                  |
| [Copilot y MCP](docs/copilot-mcp.md)    | Conectar GitHub Copilot a Chambapp local.                          |
| [Desarrollo](docs/desarrollo.md)        | Entorno, Supabase, pruebas, CI/CD y estructura del repositorio.    |
| [Seguridad](docs/seguridad.md)          | Modelo de amenazas, cifrado y última auditoría.                    |
| [Toda la documentación](docs/README.md) | Base de datos, migraciones, OAuth, modelo de datos y planes.       |

## Contribuir

¡Las contribuciones son bienvenidas! Lee la [guía de contribución](CONTRIBUTING.md) para preparar
el proyecto, seguir las convenciones y abrir un pull request (se puede escribir en español). Respeta
el [Código de Conducta](CODE_OF_CONDUCT.md).

¿Has encontrado una vulnerabilidad? Infórmala en privado como indica la
[política de seguridad](SECURITY.md).

## Licencia

Copyright (C) 2026 Aitor Angulo Salas y los colaboradores de Chambapp.

Chambapp es **software libre y de código abierto** con la
[GNU Affero General Public License v3.0 o posterior](LICENSE) (AGPL-3.0-or-later): puedes usarlo,
estudiarlo, modificarlo y compartirlo con cualquier fin, también comercial. Si distribuyes una
versión modificada, o la ofreces como servicio en red a otras personas, debes darles su código
fuente completo con la misma licencia. Las mejoras son bienvenidas mediante pull requests.
