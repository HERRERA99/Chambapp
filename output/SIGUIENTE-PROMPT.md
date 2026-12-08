# Siguiente prompt (Chambapp)

Estado (2026-12-05): no hay PR abiertos. Todo lo pedido está en `main` (AGPL, seguridad y
versiones con e2e, recordatorios, MCP en la nube, 7 idiomas, video fuera y xpi en releases).
Extensión en 0.9.1, firmada y publicada en el release `extension-firmadas`.

Pendiente del dueño (Claude no tiene permiso para hacerlo):

1. Aplicar la migración `20261205120000_mcp_tokens.sql` en Supabase (arregla «Could not find
   the table 'public.tokens_mcp'»): `npx supabase db push` desde el checkout en `main`.
2. Vercel → Settings → Environment Variables (Production): `SUPABASE_SERVICE_ROLE_KEY` y
   `SUPABASE_JWT_SECRET`, y volver a desplegar (hoy `/api/mcp` responde 503).
3. GitHub → Settings → Actions → General: activar «Allow GitHub Actions to create and approve
   pull requests» para que release-please abra «chore: release 1.0.0».
4. Descartar en Security → Code scanning las alertas 25 y 26 (falsos positivos).

Siguiente tarea propuesta: revisar las 17 alertas antiguas de CodeQL (dos «Missing await» en
`extension/src/background/odooQueue.ts`: si se tocan, subir versión y firmar antes de subir).
