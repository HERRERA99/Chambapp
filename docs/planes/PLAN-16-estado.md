# PLAN-16 — Estado del desarrollo y siguiente prompt

Documento vivo para retomar el trabajo en otra sesión sin perder contexto. Se actualiza al cerrar cada sesión.

## Reglas de trabajo (del objetivo del usuario, 2026-12-08)

- Todo en la rama **`feat/escritorio-rust`**. Hitos = commits en esa rama. **Una sola PR a `main` al final**,
  cuando todo esté terminado y comprobado. No se hace push hasta entonces salvo que el usuario lo pida.
- Paridad funcional completa con la edición Docker; prioridad especial: **MCP para VS Code** y **extensión**.
- CI/CD con la seguridad al máximo; todo documentado (open source); bien organizado.
- Roles: Opus dirige (arquitectura, decisiones, revisión), Sonnet coordina bloques, Haiku tareas sencillas,
  Codex revisa el plan e inspecciona código (Claudex Loop: `gpt-6.2-sol` con la CLI de la app de Codex
  `C:/Program Files/WindowsApps/OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0/app/resources/codex.exe`;
  la CLI del PATH, 0.164.0, no conoce ese modelo).

## Estado por hito

| Hito | Estado | Notas |
| --- | --- | --- |
| 0a Plan y anexo | hecho | 5 rondas de Codex, todas REVISE (32 hallazgos, todos aceptados). Sin APPROVED: falta una ronda de confirmación |
| 0b Contrato capturado | en curso | `tools/conformance/` |
| S1–S6 pruebas de concepto | pendiente | |
| 1 Esqueleto Rust y CI | hecho (`648694d`) | sin ejecutar aún: cargo-deny, cargo-audit, actionlint, Linux |
| Correcciones compartidas con Docker | hecho (`6c51ac5`) | MCP: generación fija en escrituras; extensión 0.9.2: recordatorios paginados y emisor único. **Falta firmar 0.9.2 en AMO** antes de publicar |
| 2 Esquema y lecturas | hecho (`1f304a5`) | 107 pruebas en Windows; pruebas `cfg(unix)` sin ejecutar. Desviación aceptada: la gramática cerrada responde 400 a `like`, `select` anidado y `limit=abc` (Docker 200) |
| 3 `operar` | en curso | agente Sonnet en la copia principal (marco de escritura común + `operar_legacy`) |
| 4 Fichajes, descansos, calendario, imputaciones | pendiente | reutiliza el marco de escritura del hito 3 |
| 5 Bóveda, notas, credenciales | pendiente | |
| 6 Copias | pendiente | |
| 7 App Tauri | en curso | agente Sonnet en un worktree aparte; se integra por merge en esta rama |
| 8 MCP en Rust | pendiente | |
| 9–11 Distribución y release | pendiente | |

Material de referencia fuera del repositorio (no se versiona; regenerable desde Docker con las consultas de
`PLAN-16-inventario.md`): `function_sources.sql` y los `.json` del catálogo en el scratchpad de la sesión.

## Siguiente prompt

Pega esto en una sesión nueva (rama `feat/escritorio-rust`, sin push):

> Continúa PLAN-16 (app de escritorio en Rust). Lee `docs/planes/PLAN-16-estado.md`, `docs/planes/PLAN-16.md`
> y `desktop/README.md`. Mantén el objetivo y las reglas de trabajo de ese documento (Opus dirige, Sonnet
> coordina, Haiku lo mecánico, Codex con `gpt-6.2-sol` vía la CLI de la app; una sola PR al final).
> 1. Revisa y confirma lo que dejaron los agentes: `tools/conformance/` (hito 0b: dos pasadas contra Docker
>    sin diferencias, README, job de CI), hito 3 (`operar`) en `desktop/` y la rama del worktree del hito 7
>    (app Tauri). Ejecuta tú fmt/clippy/test y la conformidad; haz commit por hito y merge del hito 7.
> 2. Lanza en paralelo: hito 4 (fichajes, descansos, calendario, imputaciones) y hito 8 (MCP en Rust con
>    `rmcp`, paridad con `tools/mcp/` incluida la generación fija en escrituras), cada uno con su conformidad.
> 3. Después: hito 5 (bóveda, notas, credenciales), hito 6 (copias y reglas de restauración), pruebas S1–S6
>    en WSL, y CI de seguridad completa (cargo-deny, cargo-audit, actionlint ejecutados de verdad).
> 4. Al final: documentación `docs/escritorio/`, ronda de confirmación del plan con Codex, inspección de
>    código con Codex en sesión nueva, firma AMO de la extensión 0.9.2 y la PR única.
> Antes de quedarte sin contexto, actualiza este documento y reescribe este prompt.
