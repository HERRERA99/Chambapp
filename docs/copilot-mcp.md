# Copilot y Chambapp local (MCP)

`tools/mcp/server.ts` es un servidor MCP que deja a GitHub Copilot (o a cualquier cliente MCP) consultar y cambiar tus datos de **Chambapp local (Docker)** igual que lo haces desde la app: fichajes, cronómetro, partes, descansos, proyectos, tareas, calendario y jornada.

## Cómo funciona

```
Copilot (VS Code) ──stdio──> servidor MCP (proceso Node en tu PC)
                                  │ http://127.0.0.1:47800/rest/v1
                                  ▼
                         Docker: nginx → PostgREST → PostgreSQL
```

- **Todo en tu PC.** VS Code arranca el servidor como un proceso local que no escucha en ningún puerto. Habla con la API de Chambapp local en `127.0.0.1` y solo acepta direcciones `127.0.0.1` o `localhost`.
- **Las mismas reglas que la app.** Escribe a través de las mismas funciones de la base de datos, que validan versiones y que los partes no se solapen. Reutiliza el código de la app para las cifras (fichado, imputado, % y semáforo), el redondeo y el planificador de solapes y descansos.
- **Lo que no puede tocar.** Las notas cifradas y las contraseñas necesitan tu clave maestra. El envío real a Odoo y la lectura de Hera los hace la extensión del navegador. Las copias de seguridad se hacen desde **Ajustes → Datos**.

Lo que Copilot lee con estas herramientas entra en su conversación. Esa conversación se envía al servicio de Copilot según la política de tu cuenta, igual que el código que le enseñas.

## Requisitos

- Chambapp local en marcha (`docker compose up -d`, ver [docker/README.md](../docker/README.md)).
- Node 24 o superior y un clon de este repositorio con las dependencias instaladas (`npm ci`).
- VS Code con GitHub Copilot en modo agente (o cualquier cliente MCP: Copilot CLI, JetBrains, etc.).

## Configurar VS Code

**En este repositorio** ya está configurado: `.vscode/mcp.json` registra el servidor `chambapp`. Abre la vista de Chat, elige el modo **Agente** y pulsa **Iniciar** sobre el servidor cuando VS Code lo ofrezca, o usa el comando **MCP: List Servers**.

**En cualquier proyecto** (lo normal, para usar Chambapp mientras trabajas en otros repositorios): ejecuta el comando **MCP: Open User Configuration** y añade el servidor con la ruta absoluta del clon:

```json
{
  "servers": {
    "chambapp": {
      "type": "stdio",
      "command": "node",
      "args": [
        "--experimental-strip-types",
        "--no-warnings",
        "C:\\ruta\\a\\Chambapp\\tools\\mcp\\server.ts"
      ],
      "env": { "CHAMBAPP_PORT": "47800" }
    }
  }
}
```

Si cambiaste el puerto de Chambapp local (`CHAMBAPP_PORT` en `docker/.env`), pon el mismo aquí, o usa `CHAMBAPP_URL` (por ejemplo `http://127.0.0.1:47801`).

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

## Pruebas

`tools/mcp/smoke.mjs` arranca el servidor y ejecuta todas las herramientas contra una instalación de prueba. Crea y borra datos, así que no acepta el puerto 47800:

```bash
CHAMBAPP_PORT=47899 CHAMBAPP_VOLUME=chambapp-mcp-test docker compose -p chambapp-mcp -f docker/docker-compose.yml up -d
CHAMBAPP_URL=http://127.0.0.1:47899 npm run mcp:smoke
docker compose -p chambapp-mcp -f docker/docker-compose.yml down -v
```
