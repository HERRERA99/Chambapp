# Copilot y Chambapp local (MCP)

Chambapp local incluye un servidor MCP para que GitHub Copilot en modo agente, u otro asistente compatible, consulte y cambie tus datos igual que lo haces desde la app: fichajes, cronómetro, partes, descansos, proyectos, tareas, calendario y jornada.

## Conectarlo a VS Code

1. Ten Chambapp local en marcha y actualizada: `docker compose pull` y luego `docker compose up -d`. Necesitas el `docker-compose.yml` actual, que incluye el servicio `mcp`.
2. Abre Chambapp, ve a **Ajustes → Copilot** y pulsa **Añadir a VS Code**. VS Code te pide confirmación y añade el servidor `chambapp`.
3. En el chat de Copilot, elige el modo **Agente** y comprueba en el icono de herramientas que **chambapp** está activado.

Si prefieres hacerlo a mano, ejecuta el comando **MCP: Open User Configuration** y añade esto (con tu puerto, si lo cambiaste):

```json
{
  "servers": {
    "chambapp": { "type": "http", "url": "http://127.0.0.1:47800/mcp" }
  }
}
```

Cualquier otro cliente MCP que hable Streamable HTTP (Copilot CLI, JetBrains, etc.) usa esa misma dirección.

En una cuenta de Copilot de empresa, el administrador tiene que tener activada la política **MCP servers in Copilot**. Si no, VS Code no carga ningún servidor MCP.

## Cómo funciona

```
Copilot (VS Code) ──HTTP──> 127.0.0.1:47800/mcp (nginx, contenedor web)
                                  │ red interna de Docker
                                  ▼
                           contenedor mcp ──> PostgREST ──> PostgreSQL
```

- **Todo en tu PC.** El servidor es el contenedor `chambapp-local-mcp` y no publica ningún puerto propio. nginx lo sirve en `/mcp` por el mismo puerto de la app, solo en `127.0.0.1`.
- **Las páginas web no pueden usarlo.** nginx exige el Host `127.0.0.1:<puerto>` o `localhost:<puerto>`, lo que protege frente a DNS rebinding, y rechaza cualquier petición con un Origin web (`http(s)://` o `null`). Los clientes como VS Code no envían ninguno. Solo acepta `POST`.
- **Las mismas reglas que la app.** Escribe a través de las mismas funciones de la base de datos, que validan versiones y que los partes no se solapen. Reutiliza el código de la app para las cifras (fichado, imputado, % y semáforo), el redondeo y el planificador de solapes y descansos.
- **Lo que no puede tocar.** Las notas cifradas y las contraseñas necesitan tu clave maestra. El envío real a Odoo y la lectura de Hera los hace la extensión del navegador. Las copias de seguridad se hacen desde **Ajustes → Datos**.
- **Sin estado.** Cada petición crea su propio servidor, que lee los datos actuales y responde en JSON. Usa unos 25 MB de memoria, con un límite de 96 MB.

Lo que Copilot lee con estas herramientas entra en su conversación. Esa conversación se envía al servicio de Copilot según la política de tu cuenta, igual que el código que le enseñas.

## Herramientas

| Grupo                | Herramientas                                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Consultar            | `estado_actual`, `resumen_dia`, `resumen_semana`, `listar_proyectos`, `listar_tareas`, `ver_tarea`, `listar_partes`, `listar_fichajes`, `listar_descansos`, `listar_calendario`, `ver_ajustes` |
| Cronómetro           | `iniciar_cronometro` (también con una hora pasada), `detener_cronometro` (recorta los descansos por los que pasó)                                                                              |
| Partes               | `crear_parte`, `editar_parte`, `eliminar_parte`, `marcar_imputado_odoo`, `deshacer_imputacion_odoo`                                                                                            |
| Fichajes             | `fichar_entrada`, `fichar_salida`, `crear_fichaje`, `editar_fichaje`, `eliminar_fichaje`                                                                                                       |
| Descansos            | `crear_descanso`, `editar_descanso`, `eliminar_descanso`                                                                                                                                       |
| Proyectos y tareas   | `crear_proyecto`, `editar_proyecto`, `eliminar_proyecto`, `crear_tarea`, `editar_tarea`, `eliminar_tarea`, `nota_temporal`                                                                     |
| Calendario y jornada | `guardar_ausencia`, `eliminar_ausencia`, `editar_jornada`, `configurar_jornada_semanal`, `editar_perfil`                                                                                       |

- Las horas se interpretan en la zona horaria de tu perfil: `"09:15"` (hoy, o el día indicado en `fecha`), `"2026-12-04 09:15"` o ISO 8601.
- Las tareas y los proyectos se indican por id o por nombre. Si el nombre es ambiguo, la herramienta devuelve las coincidencias y pide el id.
- **Solapes**: si un parte o un descanso recorta, divide o elimina otros partes, la herramienta no guarda nada y devuelve qué cambiaría. Copilot debe enseñártelo y repetir la llamada con `confirmar: true`. Nunca se tocan partes imputados en Odoo ni en curso.
- VS Code pide permiso antes de ejecutar cada herramienta, salvo las que apruebes para siempre. Las que borran van marcadas como destructivas.

Ejemplos de lo que puedes pedir:

- «¿Cómo voy hoy? ¿Cuánto me falta para cuadrar el día?»
- «Empieza el cronómetro en la tarea de facturación desde las 9:10.»
- «Ayer de 15:00 a 16:30 estuve en la T4521, apúntalo.»
- «Pon un descanso de 14:00 a 14:45.»
- «¿Qué días de esta semana no cuadran y por qué?»
- «Crea la tarea "Migrar informes" en el proyecto Acme con 6 h de estimación.»

## Para desarrollo

| Archivo                 | Qué es                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| `tools/mcp/tools.ts`    | Las herramientas (una función `createServer()`).                                                             |
| `tools/mcp/api.ts`      | Cliente de la API: PostgREST directo dentro de Docker (`CHAMBAPP_API_URL`) o `127.0.0.1:<puerto>/rest/v1`.   |
| `tools/mcp/http.ts`     | Servidor Streamable HTTP del contenedor. `node tools/mcp/build.mjs` lo empaqueta en `dist-mcp/http.mjs`.     |
| `tools/mcp/server.ts`   | El mismo servidor por stdio, ejecutado desde un clon (`npm run mcp`); es el que registra `.vscode/mcp.json`. |
| `docker/mcp/Dockerfile` | La imagen `chambapp-local-mcp`, que se publica con las demás en cada subida a `main`.                        |

El servidor stdio necesita Node 24 o superior y `npm ci`. Se configura en VS Code con `"type": "stdio"`, `"command": "node"` y `"args": ["--experimental-strip-types", "--no-warnings", "<clon>/tools/mcp/server.ts"]`, y usa `CHAMBAPP_PORT` o `CHAMBAPP_URL` si el puerto no es el 47800.

## Pruebas

`tools/mcp/smoke.mjs` ejecuta todas las herramientas contra una instalación de prueba, por stdio o, con `--http`, a través de `/mcp`. Crea y borra datos, así que no acepta el puerto 47800:

```bash
export CHAMBAPP_PORT=47899 CHAMBAPP_VOLUME=chambapp-mcp-test CHAMBAPP_TAG=dev
docker compose -p chambapp-mcp -f docker/docker-compose.yml -f docker/docker-compose.build.yml up -d --build
CHAMBAPP_URL=http://127.0.0.1:47899 npm run mcp:smoke -- --http
CHAMBAPP_URL=http://127.0.0.1:47899 npm run mcp:smoke
docker compose -p chambapp-mcp -f docker/docker-compose.yml down -v
```
