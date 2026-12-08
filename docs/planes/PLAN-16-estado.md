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
| 2 Esquema y lecturas | en curso | agente Sonnet |
| 3 `operar` | pendiente | |
| 4 Fichajes, descansos, calendario, imputaciones | pendiente | |
| 5 Bóveda, notas, credenciales | pendiente | |
| 6 Copias | pendiente | |
| 7 App Tauri | pendiente | |
| 8 MCP en Rust | pendiente | |
| 9–11 Distribución y release | pendiente | |

## Siguiente prompt

(Se rellena al final de cada sesión.)
