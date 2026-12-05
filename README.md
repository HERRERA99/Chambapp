<div align="center">

<img src="public/video/chambapp-promo-poster.jpg" alt="Chambapp — every minute in its place" width="720">

# Chambapp

**Clock in, track the time of every task and close the week knowing exactly how much you have logged.**

[![CI](https://github.com/HERRERA99/Chambapp/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/HERRERA99/Chambapp/actions/workflows/ci.yml)
[![CodeQL](https://github.com/HERRERA99/Chambapp/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/HERRERA99/Chambapp/actions/workflows/codeql.yml)
[![Release](https://github.com/HERRERA99/Chambapp/actions/workflows/release.yml/badge.svg)](https://github.com/HERRERA99/Chambapp/actions/workflows/release.yml)
[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![Node.js 24](https://img.shields.io/badge/node-24-339933?logo=node.js&logoColor=white)](.nvmrc)

[Web app](https://chambapp-tracker.vercel.app) ·
[Local edition (Docker)](docker/README.md) ·
[User guide](docs/guia-de-uso.md) ·
[Contributing](CONTRIBUTING.md) ·
**English** · [Español](README.es.md)

</div>

---

Chambapp is a time tracker for people who log hours in **Odoo** and clock in with **Hera**. It
records attendance and the time spent on each task, applies the same rounding Odoo uses, and shows
the week at a glance — so the logged percentage is right before you send it. The browser extension
imports tasks from Odoo, sends the timesheets back and brings your Hera attendance in one click.

> The app's interface is in Spanish. The documentation is available in English (this page) and in
> Spanish.

## Features

- ⏱️ **Timer and attendance** — start, pause and stop a timer per task (also backdated); clock in and
  out with the server time or by hand, with sessions that cross midnight.
- 📅 **Week view** — worked vs. logged hours per day, a traffic-light percentage with configurable
  thresholds, a day timeline, printable report and CSV export.
- 🧩 **Overlaps and breaks** — overlapping entries are trimmed or split with a preview; breaks always
  win over task time.
- 🔁 **Odoo and Hera** — import the open Odoo task, send the week's timesheets and recover a whole
  week of Hera attendance, through the browser extension (Chrome, Edge and Firefox).
- 🗓️ **Calendar** — holidays (synced from Nager.Date), vacations and personal hours that reduce the
  daily target.
- 🔐 **Encrypted vault** — Markdown notes and passwords encrypted in the browser (AES-GCM,
  PBKDF2-SHA-256 with 600,000 iterations). The server never sees your master key.
- 🐳 **Local edition** — the whole app in Docker on `127.0.0.1`, with no accounts and nothing leaving
  your computer.
- 🤖 **Copilot (MCP)** — the local edition ships an MCP server, so GitHub Copilot or any MCP client
  can read and update your data with the same rules as the app.

## Editions

| Edition                                         | Where your data lives                                                                        | Accounts                 |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------ |
| **Cloud** — https://chambapp-tracker.vercel.app | Supabase (PostgreSQL with Row Level Security), or only in your browser (encrypted IndexedDB) | Email or social login    |
| **Chambapp local (Docker)**                     | A PostgreSQL database on your computer                                                       | None (single local user) |

Both editions run the same code and the same database migrations.

## Quick start

### Use the cloud edition

Open **https://chambapp-tracker.vercel.app**, create an account and follow the first-run setup.

### Run Chambapp locally with Docker

Requirements: Docker Desktop (Windows, macOS) or Docker Engine with Compose v2 (Linux).

```bash
curl -O https://raw.githubusercontent.com/HERRERA99/Chambapp/main/docker/docker-compose.yml
docker compose up -d
```

Then open **http://127.0.0.1:47800**. Updating, backups, changing the port and troubleshooting are
covered in the [local edition guide](docker/README.md).

### Develop

```bash
git clone https://github.com/HERRERA99/Chambapp.git
cd Chambapp
npm ci
npx vite tools/ui-smoke --config tools/ui-smoke/vite.config.ts   # UI with fake data, no backend
```

For the full setup (Supabase, environment variables, scripts and tests) see
[docs/desarrollo.md](docs/desarrollo.md).

## Tech stack

| Area      | Technology                                                                       |
| --------- | -------------------------------------------------------------------------------- |
| Front end | React 19, TypeScript, Vite, TanStack Query, Luxon                                |
| Back end  | PostgreSQL 17 with RLS and RPC functions — Supabase (cloud) or PostgREST (local) |
| Extension | Manifest V3 for Chrome, Edge and Firefox                                         |
| Local     | Docker Compose: PostgreSQL, PostgREST, nginx and the MCP server                  |
| Quality   | ESLint, Prettier, Node test runner, embedded PostgreSQL tests, CodeQL            |

## Documentation

| Guide                                  | Contents                                                   |
| -------------------------------------- | ---------------------------------------------------------- |
| [User guide](docs/guia-de-uso.md)      | Every screen, the time rules, the extension, privacy.      |
| [Local edition](docker/README.md)      | Install, update, back up and uninstall Chambapp local.     |
| [Browser extension](docs/extension.md) | Install, build, sign and test the extension.               |
| [Copilot and MCP](docs/copilot-mcp.md) | Connect GitHub Copilot to Chambapp local.                  |
| [Development](docs/desarrollo.md)      | Environment, Supabase, tests, CI/CD and repository layout. |
| [Security model](docs/seguridad.md)    | Threat model, encryption and the latest audit.             |
| [All documents](docs/README.md)        | Database, migrations, OAuth, data model and design plans.  |

The detailed guides are written in Spanish.

## Contributing

Contributions are welcome! Read the [contributing guide](CONTRIBUTING.md) to set up the project,
follow the conventions and open a pull request. Please respect the
[Code of Conduct](CODE_OF_CONDUCT.md).

Found a vulnerability? Report it privately as described in the [security policy](SECURITY.md).

## License

Copyright (C) 2026 Aitor Angulo Salas and the Chambapp contributors.

Chambapp is **free and open-source software** under the
[GNU Affero General Public License v3.0 or later](LICENSE) (AGPL-3.0-or-later): you may use,
study, modify and share it for any purpose, including commercial use. If you distribute a
modified version, or run it as a network service for other people, you must offer them its
complete source code under the same license. Improvements are welcome through pull requests.
