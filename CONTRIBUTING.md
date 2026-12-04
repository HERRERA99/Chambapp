# Contributing to Chambapp

Thanks for wanting to improve Chambapp! Bug reports, ideas, documentation fixes and pull
requests are all welcome. Issues and pull requests can be written in **English or Spanish**.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Table of contents

- [Ways to contribute](#ways-to-contribute)
- [Development setup](#development-setup)
- [Project layout](#project-layout)
- [Workflow](#workflow)
- [Commit messages](#commit-messages)
- [Quality checks](#quality-checks)
- [Area-specific rules](#area-specific-rules)
- [Pull request checklist](#pull-request-checklist)
- [License of contributions](#license-of-contributions)

## Ways to contribute

- **Report a bug**: open an issue with the _Bug report_ form. Include the edition (cloud or
  local), the browser and the steps to reproduce it.
- **Suggest a feature**: open an issue with the _Feature request_ form and explain the problem
  it solves before the solution.
- **Fix something**: issues labelled `good first issue` or `help wanted` are a good start.
  For larger changes, open an issue first so the approach can be agreed before you write code.
- **Security problems** must **not** be reported in public: follow [SECURITY.md](SECURITY.md).

## Development setup

Requirements: **Node.js 24** (see [`.nvmrc`](.nvmrc)) and npm. Docker is only needed for the
local edition, the MCP server and Supabase running locally.

```bash
npm ci
cp .env.example .env.local   # PowerShell: Copy-Item .env.example .env.local
npm run dev                  # http://127.0.0.1:5173
```

Fill `.env.local` with the **publishable** Supabase key only (never a service-role key). To work
without any backend, open the UI with fake data:

```bash
npx vite tools/ui-smoke --config tools/ui-smoke/vite.config.ts   # http://127.0.0.1:5174
```

To test the whole local edition from your working copy:

```bash
docker compose -f docker/docker-compose.yml -f docker/docker-compose.build.yml up -d --build
```

The full list of scripts is in [docs/desarrollo.md](docs/desarrollo.md).

## Project layout

| Path               | What lives there                                                          |
| ------------------ | ------------------------------------------------------------------------- |
| `src/domain`       | Pure business rules (time, rounding, overlaps, breaks, calendar). Tested. |
| `src/features`     | One folder per feature: pages, components, hooks and CSS.                 |
| `src/lib`          | Supabase client and RPC validation, browser storage, encryption, backups. |
| `src/shared/ui`    | Reusable UI components.                                                   |
| `supabase`         | SQL migrations shared by the cloud and the local edition.                 |
| `docker`           | Chambapp local: compose file, images and local-only migrations.           |
| `extension`        | Browser extension (Chrome, Edge, Firefox).                                |
| `tools/mcp`        | MCP server for GitHub Copilot and other assistants.                       |
| `tests`, `tools/*` | Unit tests, database tests and smoke tests.                               |

## Workflow

1. Fork the repository (or create a branch if you are a maintainer).
2. Create a branch from `main` with a descriptive name:
   `feat/weekly-export`, `fix/break-overlap`, `docs/install-guide`, `chore/deps`.
3. Make focused changes: one topic per pull request.
4. Add or update tests for any change in behaviour.
5. Run the [quality checks](#quality-checks).
6. Open a pull request against `main` and fill in the template.

`main` is protected: every change goes through a pull request and the CI must be green. Pull
requests are merged by a maintainer; branches are deleted automatically after the merge.

## Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org/), in English or
Spanish:

```text
<type>(<optional scope>): <summary in the imperative>

<optional body: what and why, not how>
```

Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `style`, `build`, `ci`, `chore`.
Common scopes: `extension`, `mcp`, `docker`, `db`, `week`, `tracker`.

Examples: `feat(extension): recover a whole Hera week`,
`fix(mcp): check break clashes before cutting entries`.

## Quality checks

The CI runs all of these on every pull request; run them locally first:

```bash
npm run lint          # ESLint
npm run format:check  # Prettier (npm run format fixes it)
npm run typecheck     # app, extension and MCP server
npm test              # unit tests
npm run build         # cloud build + extension package
```

When you touch SQL migrations or RPC functions, also run the database tests (embedded
PostgreSQL 17, no Docker needed):

```bash
npm run db:test:install
npm run db:test
```

## Area-specific rules

### Database (`supabase/migrations`)

- **Never edit a migration that is already on `main`**: the local edition refuses to start if
  an applied migration changes. Add a new migration instead.
- Every table must have Row Level Security, and writes go through the command RPCs that check
  ownership and versions.
- Migrations must work both on Supabase and on the local edition's shim
  (`docker/db/shim`). The database tests cover both.

### Browser extension (`extension/`)

- Keep permissions to the minimum; new host permissions must be optional.
- A new public version needs `version` bumped in `extension/manifest.json`. Maintainers sign
  the Firefox build (`npm run ext:sign:firefox`) — contributors do not need Mozilla keys.

### Local edition (`docker/`) and MCP server (`tools/mcp`)

- The local edition listens only on `127.0.0.1`; keep the Host/Origin checks in nginx.
- Tools that delete data must be marked as destructive and must not resolve names loosely.

### UI and copy

- The interface is in Spanish. Keep the tone short and direct, as in the rest of the app.
- Check new screens at mobile width and in the `ui-smoke` preview.

## Pull request checklist

- [ ] The branch is up to date with `main` and focused on one topic.
- [ ] Tests cover the change, and all quality checks pass locally.
- [ ] Documentation (README, `docs/`) is updated if behaviour or setup changed.
- [ ] No secrets, personal data or generated files (`dist`, `.env*`) are committed.
- [ ] Screenshots are attached for visible UI changes.

## License of contributions

Chambapp is distributed under the
[GNU Affero General Public License v3.0 or later](LICENSE) (AGPL-3.0-or-later). Contributions
are accepted under the same license (inbound = outbound): by submitting one you confirm that you
wrote it, or have the right to submit it, and that it is provided under AGPL-3.0-or-later.
Signing off your commits (`git commit -s`, [DCO](https://developercertificate.org/)) is
welcome but optional.
