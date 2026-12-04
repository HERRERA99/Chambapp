# Security policy

Chambapp handles working-time records, encrypted notes and passwords, so security reports are
taken seriously and handled before anything else.

## Supported versions

Only the latest code is supported:

| Component                         | Supported                                               |
| --------------------------------- | ------------------------------------------------------- |
| Cloud edition (Vercel)            | The current deployment of `main`                        |
| Chambapp local (Docker images)    | `latest` and the newest `sha-<commit>` tag              |
| Browser extension                 | The newest release (`extension-latest` / signed `.xpi`) |
| MCP server (`chambapp-local-mcp`) | `latest`                                                |

Fixes are released from `main`; older images and extension builds do not get patches.

## Reporting a vulnerability

**Do not open a public issue, discussion or pull request for a vulnerability.**

Report it privately through
[GitHub private vulnerability reporting](https://github.com/HERRERA99/Chambapp/security/advisories/new).
Please include:

- the affected component (web app, database/RPC, Docker edition, extension, MCP server);
- the steps to reproduce it, or a proof of concept;
- the impact you expect (data exposure, account takeover, CSRF, privilege escalation…);
- any suggested fix.

Reports may be written in English or Spanish.

## What to expect

| Step                    | Target time         |
| ----------------------- | ------------------- |
| Acknowledgement         | 3 working days      |
| First assessment        | 7 working days      |
| Fix for critical issues | As soon as possible |

You will be kept informed while the fix is prepared. Once it is released, the advisory is
published and you are credited, unless you prefer to stay anonymous.

## Scope

In scope:

- Row Level Security, RPC functions and migrations in `supabase/`.
- Client-side encryption of the vault (notes and passwords).
- The local edition: nginx Host/Origin checks, PostgREST exposure, backups and restores.
- The browser extension: messaging, permissions, autofill and the Odoo/Hera integrations.
- The MCP server in `tools/mcp`.

Out of scope:

- Vulnerabilities in third-party services (Supabase, Vercel, Odoo, Hera) — report them to
  their vendors.
- Attacks that need full control of the user's own computer or browser profile.
- Missing best-practice headers without a demonstrable impact.
- Denial of service through volume (rate limiting is handled by the hosting providers).

The security model is described in [docs/seguridad.md](docs/seguridad.md).
