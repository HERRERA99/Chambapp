# PLAN-16 — Anexo: inventario de lo que hay que migrar

Generado el 2026-12-08 sobre `main` (`722a6fd`). Las secciones 5–7 salen del catálogo de un Postgres
temporal con las migraciones aplicadas en el orden de `docker/db/migrate.sh` (shim → `supabase/migrations` →
`docker/db/local`), es decir, el **estado final de la edición Docker**. Si cambia una migración antes de empezar,
se regenera (ver "Regenerar este anexo" al final).

Totales: 22 tablas (19 de datos + 3 de registro de operaciones), 8 vistas, 24 triggers, 48 funciones
(~1 500 líneas de PL/pgSQL/SQL en su estado final), 125 restricciones, 59 índices.

## 1. Superficie HTTP que hay que reproducir

Regla general: **por REST solo se leen tablas y vistas** (`GET`). Todas las escrituras van por `POST /rpc/…`.
`ausencias` tiene permisos `INSERT/UPDATE/DELETE` para `authenticated` en Postgres
(`supabase/migrations/20261006173904_holidays_calendar.sql`), y ese es el rol de PostgREST en Docker: un cliente
local con la generación vigente **puede** escribirla directamente. Ningún cliente lo hace (el calendario escribe
por `chambapp_calendario`). El servidor Rust responde 405 `PGRST105` a cualquier `POST/PATCH/DELETE` sobre una
tabla; es una **diferencia aceptada** (D10 del plan) y se captura en ambas ediciones.

### 1.1 App web (`src/`)

| Origen | Relación | Consulta |
| --- | --- | --- |
| `lib/supabase/workspace.repository.ts:163` | `perfiles` | `select=*&id=eq.<u>` + objeto único (`single`) |
| `workspace.repository.ts:166` | `proyectos` | `select=*&eliminado_en=is.null&order=creado_en.desc,id` + `offset/limit` (páginas de 500) |
| `workspace.repository.ts:176` | `tareas` | igual que `proyectos` |
| `workspace.repository.ts:186` | `partes_detalle` | `select=*&order=inicio_en.desc,id` paginado |
| `workspace.repository.ts:195` | `configuraciones_semanales` | `order=vigente_desde.desc,id` paginado |
| `workspace.repository.ts:204` | `dias_configuracion_semanal` | `order=configuracion_id,dia_semana` paginado |
| `workspace.repository.ts:213` | `jornadas` | `order=fecha.desc,id` paginado |
| `workspace.repository.ts:222` | `fichajes_detalle` | `order=inicio_en.desc,id` paginado |
| `workspace.repository.ts:237` | `ausencias` | `order=inicio,id` paginado |
| `workspace.repository.ts:246` | `notas_detalle` | `usuario_id=eq.<u>&order=actualizado_en.desc,id` paginado |
| `workspace.repository.ts:334` | `descansos` | `order=inicio_en,id` paginado |
| `lib/supabase/vault.repository.ts:14` | `bovedas` | `usuario_id=eq.<u>` + `maybeSingle` (en una instalación nueva devuelve `[]` → `null`) |
| `vault.repository.ts:26` | `notas_detalle` | `usuario_id=eq&id=eq` + `maybeSingle` |
| `vault.repository.ts:47` | `credenciales_detalle` | `usuario_id=eq&order=creado_en,id` paginado |
| `vault.repository.ts:66` | `credenciales` | `usuario_id=eq&id=eq` + `maybeSingle` |
| `features/local/localData.ts:335` | `tareas` | `select=id,version&id=in.(…)` (solo edición nube; no aplica) |
| `lib/supabase/mcpTokens.repository.ts` | `tokens_mcp` + 2 RPC | solo edición nube; en local la tabla no existe |

RPC desde la app: `chambapp_copia_estado` (`workspace.repository.ts:148`), `chambapp_copia_exportar` /
`chambapp_copia_importar` (`features/local/serverData.ts:36,94`), `chambapp_traspasos`
(`workspace.repository.ts:76`, solo nube ↔ navegador; en local no se llama) y todas las acciones por
`rpcForAction` (`workspace.repository.ts:99`, sección 2).

Cabeceras que añade la app: `X-Chambapp-Generacion` en escrituras (`lib/localGeneration.ts`), `apikey` y
`Authorization` de relleno (nginx las vacía; Rust las ignora).

### 1.2 Extensión (`extension/src/background/`)

| Origen | Relación | Consulta |
| --- | --- | --- |
| `workspace.ts:29` | `perfiles` | `select=preferencias&id=eq` + `maybeSingle` |
| `workspace.ts:44` | `proyectos` | `usuario_id=eq&eliminado_en=is.null&order=nombre,id` paginado |
| `workspace.ts:59` | `tareas` | `usuario_id=eq&eliminado_en=is.null&order=creado_en.desc,id` paginado |
| `workspace.ts:104` | `partes_detalle` | `select=<10 columnas con espacios>&usuario_id=eq&id=in.(…≤100)` |
| `workspace.ts:123` | `tareas` | `select=id, usuario_id, proyecto_id, version, odoo_url, eliminado_en&usuario_id=eq&id=eq` + `maybeSingle` |
| `workspace.ts:133` | `proyectos` | `select=id, eliminado_en&usuario_id=eq&id=eq` + `maybeSingle` |
| `hera.ts:91` | `fichajes` | `select=id,version,inicio_en,fin_en&usuario_id=eq&eliminado_en=is.null&or=(fin_en.is.null,fin_en.gte.<ts>)&order=inicio_en.desc&limit=200` |
| `hera.ts:342` | `perfiles` | `select=zona_horaria&id=eq` + `single` |
| `hera.ts:359` | `fichajes` | `…&inicio_en=gte.<ts>&inicio_en=lt.<ts>&order=inicio_en,id` paginado |
| `reminders.ts:169-177` | `perfiles`, `tareas`, `partes_detalle`, `configuraciones_semanales`, `dias_configuracion_semanal`, `jornadas`, `fichajes_detalle`, `ausencias`, `descansos` | `select=*` con `eliminado_en=is.null` o `fecha=gte.<d>`; **sin paginar** (dependen del tope de 1000 filas) |
| `vault.ts:57` | `bovedas` | `usuario_id=eq` + `maybeSingle` |
| `credentials.ts:47,129` | `credenciales_detalle`, `credenciales` | como en la app |
| `supabase.ts:93,219` | RPC | `chambapp_copia_estado` y `rpcForAction` |

### 1.3 MCP (`tools/mcp/api.ts`)

Peticiones `fetch` directas, sin `Origin`:

- `GET /<tabla>?<query>&limit=1000&offset=<n>` (páginas de **1000**, no de 500 como la app;
  `tools/mcp/api.ts:197–224`) con:
  - `perfiles?select=*`
  - `proyectos?select=*&eliminado_en=is.null&order=creado_en.desc,id`
  - `tareas?select=*&eliminado_en=is.null&order=creado_en.desc,id`
  - `partes_detalle?select=*&order=inicio_en.desc,id`
  - `configuraciones_semanales?select=*&order=vigente_desde.desc,id`
  - `dias_configuracion_semanal?select=*&order=configuracion_id,dia_semana`
  - `jornadas?select=*&order=fecha.desc,id`
  - `fichajes_detalle?select=*&order=inicio_en.desc,id`
  - `ausencias?select=*&order=inicio,id`
  - `descansos?select=*&order=inicio_en,id` (un error se trata como lista vacía)
- `POST /rpc/chambapp_copia_estado` con `{}` y `POST /rpc/<rpcForAction>` con `{p_accion,p_datos}` y la
  cabecera de generación. Rechaza por su cuenta las acciones de bóveda.

### 1.4 Gramática PostgREST mínima

Derivada de 1.1–1.3; cualquier otra cosa → error `PGRST100` (400):

- `select=*` o lista de columnas separadas por coma con espacios opcionales. Sin relaciones embebidas, sin
  alias, sin casts.
- Filtros: `eq`, `gte`, `lt`, `is.null`, `in.(…)` (uuids), y `or=(a.is.null,a.gte.X)`. Varios filtros sobre la
  misma columna se combinan con AND.
- `order=col[.asc|.desc],col…` (sin `nullsfirst/last`: el orden de nulos por defecto de Postgres es
  `NULLS LAST` en `asc` y `NULLS FIRST` en `desc`; SQLite es al revés → hay que emitir `NULLS LAST/FIRST`
  explícito).
- `limit`/`offset`, con tope global de 1000 filas (`PGRST_DB_MAX_ROWS`).
- Cardinalidad, según el cable real de `@supabase/postgrest-js` fijado
  (`node_modules/@supabase/postgrest-js/src/PostgrestTransformBuilder.ts:694,737–743`):
  - `.single()` envía `Accept: application/vnd.pgrst.object+json` → PostgREST devuelve un objeto; con 0 o >1
    filas, 406 `PGRST116`.
  - `.maybeSingle()` en `GET` **no** cambia `Accept`: es una petición de array normal (200 con `[]` o `[fila]`)
    y es el cliente quien convierte `[]` en `null`. El servidor no debe devolver 406 aquí.
- `POST /rpc/<f>` con cuerpo JSON de argumentos con nombre; `Prefer: return=representation` ignorado.
- Respuestas `application/json; charset=utf-8`; `Content-Range: <ini>-<fin>/*`.

## 2. Comandos → RPC → función SQL → módulo Rust

| Acciones (`p_accion`) | RPC pública | Función privada | Módulo Rust previsto |
| --- | --- | --- | --- |
| `fichar_entrada`, `fichar_salida`, `crear_fichaje`, `editar_fichaje`, `eliminar_fichaje` | `chambapp_operar` | `operar` (105 l.) | `rpc::fichajes` |
| `editar_perfil`, `crear_proyecto`, `editar_proyecto`, `eliminar_proyecto`, `crear_tarea`, `editar_tarea`, `eliminar_tarea`, `crear_configuracion_semanal`, `generar_semana`, `editar_jornada`, `crear_parte`, `editar_parte`, `eliminar_parte`, `iniciar`, `detener`, `consultar_operacion`, `consultar_cronometro` | `chambapp_operar` | `operar` → `operar_legacy` (244 l.) | `rpc::operar` (submódulos `perfil`, `proyectos`, `tareas`, `semana`, `partes`, `cronometro`) |
| `imputar_partes`, `deshacer_imputacion` | `chambapp_imputaciones` | `imputaciones` (74 l.) | `rpc::imputaciones` |
| `guardar_nota`, `eliminar_nota` | `chambapp_notas` | `notas` (125 l.) | `rpc::notas` |
| `guardar_notas_tarea` | `chambapp_notas_tarea` | `notas_tarea` (25 l.) | `rpc::notas` |
| `guardar_credencial`, `eliminar_credencial` | `chambapp_credenciales` | `credenciales` (63 l.) | `rpc::credenciales` |
| `crear_boveda`, `cambiar_clave`, `restablecer_boveda` | `chambapp_boveda` | `boveda` (60 l.) | `rpc::boveda` |
| `guardar_descanso`, `eliminar_descanso` | `chambapp_descansos` | `descansos` (46 l.) | `rpc::descansos` |
| `guardar_ausencia`, `eliminar_ausencia`, `sincronizar_festivos` | `chambapp_calendario` | (en la propia pública, 62 l.) | `rpc::calendario` |
| `importar_proyecto`, `purgar_proyecto` | `chambapp_traspasos` | `traspasos` (143 l.) | `rpc::traspasos` (solo si se mantiene; la app local no lo llama) |
| — | `chambapp_copia_estado` / `_exportar` / `_importar` | (públicas, 4 / 24 / 171 l.) | `rpc::copias` |

Errores que lanza cada función (códigos en `message`). Para la cobertura de la PR 0b cada código se clasifica
como **HTTP** (alcanzable con peticiones normales a la pila Docker), **fixture** (necesita datos sembrados por
SQL en la pila de prueba, p. ej. filas inconsistentes que la API no deja crear) o **inalcanzable en local**. Son
inalcanzables en la edición local:

- `SESION_REQUERIDA` y los `42501` de "sin sesión": el shim (`docker/db/shim`) hace que `auth.uid()` devuelva
  siempre el usuario fijo.
- Previsiblemente `PERFIL_NO_DISPONIBLE` (el perfil se crea con la instalación y la API no lo borra); se
  confirma en la PR 0b.
- Los de `traspasos` (no se porta, D10).

La clasificación exacta de cada código (HTTP / fixture / inalcanzable) es el primer entregable de la PR 0b y va
en `tools/conformance/cobertura.md`; un código pasa a "inalcanzable" solo con la razón escrita.

- `operar`: SESION_REQUERIDA, DATOS_INVALIDOS, PERFIL_NO_DISPONIBLE, FICHAJE_ID_REQUERIDO, CONFLICTO_VERSION,
  FICHAJE_ID_REUTILIZADO, ENTRADA_REQUERIDA, FICHAJE_NO_DISPONIBLE, TAREA_NO_DISPONIBLE.
- `operar_legacy`: SESION_REQUERIDA, DATOS_INVALIDOS, PERFIL_NO_DISPONIBLE, OPERACION_ID_REQUERIDO,
  OPERACION_ID_REUTILIZADO, IMPUTACION_ODOO_INVALIDA, CONFLICTO_VERSION, PROYECTO_NO_DISPONIBLE,
  TAREA_NO_DISPONIBLE, DIAS_INVALIDOS, TOTAL_SEMANAL_INVALIDO, REPARTO_SEMANAL_INVALIDO, LUNES_REQUERIDO,
  CONFIGURACION_SEMANAL_REQUERIDA, JORNADA_NO_DISPONIBLE, ENTRADA_REQUERIDA, INTERVALO_REAL_FUTURO,
  PARTE_NO_DISPONIBLE, INTERVALO_COMPLETO_REQUERIDO, CONFIRMACION_CASCADA_REQUERIDA,
  DETENER_O_DESCARTAR_ACTIVO, ACCION_NO_ADMITIDA.
- `imputaciones`: DATOS_INVALIDOS, IMPUTACION_DATOS_INVALIDOS, PARTE_NO_DISPONIBLE, CONFLICTO_VERSION,
  PARTE_EN_CURSO, PARTE_YA_IMPUTADO, PARTES_DE_DISTINTO_GRUPO, IMPUTACION_NO_DISPONIBLE, ACCION_NO_ADMITIDA.
- `notas`: NOTA_DATOS_INVALIDOS, NOTA_NO_DISPONIBLE, CONFLICTO_VERSION, ACCION_NO_ADMITIDA,
  NOTA_DEMASIADO_GRANDE, BOVEDA_CAMBIADA, NOTA_DEBE_CIFRARSE, NOTA_DEMASIADOS_VINCULOS, NOTA_ID_REUTILIZADO,
  PROYECTO_NO_DISPONIBLE, TAREA_NO_DISPONIBLE.
- `notas_tarea`: SESION_REQUERIDA, ACCION_NO_ADMITIDA, DATOS_INVALIDOS, TAREA_NO_DISPONIBLE, CONFLICTO_VERSION.
- `credenciales`: CREDENCIAL_DATOS_INVALIDOS, CREDENCIAL_NO_DISPONIBLE, CONFLICTO_VERSION, ACCION_NO_ADMITIDA,
  CREDENCIAL_DEMASIADO_GRANDE, BOVEDA_CAMBIADA, CREDENCIAL_ID_REUTILIZADO, PROYECTO_NO_DISPONIBLE.
- `boveda`: BOVEDA_DATOS_INVALIDOS, CONFIRMACION_REQUERIDA, BOVEDA_CAMBIADA, ACCION_NO_ADMITIDA,
  BOVEDA_EXISTENTE, CONFLICTO_VERSION.
- `descansos`: SESION_REQUERIDA, DATOS_INVALIDOS, FECHA_INICIO_INVALIDA, DESCANSO_DEMASIADO_LARGO,
  DESCANSOS_SOLAPADOS, DESCANSO_NO_DISPONIBLE, CONFLICTO_VERSION, OPERACION_ID_REUTILIZADO, ACCION_NO_ADMITIDA.
- `chambapp_calendario`: SESION_REQUERIDA, DATOS_INVALIDOS, MINUTOS_REQUERIDOS, "Ausencia no disponible",
  CONFLICTO_VERSION, OPERACION_ID_REUTILIZADO, ACCION_NO_ADMITIDA.
- `traspasos`: TRASPASO_DATOS_INVALIDOS, TRASPASO_ID_REUTILIZADO, DETENER_O_DESCARTAR_ACTIVO,
  TRASPASO_ID_EXISTENTE, PARTES_DE_DISTINTO_GRUPO, PROYECTO_NO_DISPONIBLE, ACCION_NO_ADMITIDA.
- `chambapp_copia_importar`: SESION_REQUERIDA, GENERACION_CAMBIADA (PT409) y COPIA_INVALIDA con detalle
  (`peticion`, `formato`, `tabla desconocida: …`, `falta la tabla …`, `fila de …`, `perfil ajeno`,
  `fila ajena en …`, `<tabla>: <error de inserción>` (fila con tipos o restricciones inválidos;
  `docker/db/local/20261109000000_local_edition.sql:221–228`), `referencia rota: <fk>`, `perfil`,
  `zona horaria`, `reparto semanal`, `hijos activos de un padre borrado`, `intervalo futuro`,
  `generacion de la boveda`, `enlace ajeno`). Tras cualquier rechazo, datos y generación quedan como estaban.
- Triggers: IDENTIDAD_INMUTABLE, REGISTRO_ELIMINADO, ZONA_HORARIA_INVALIDA, HISTORIAL_JORNADA_INMUTABLE,
  NO_REABRIR_PARTE, INTERVALO_REAL_FUTURO, JORNADA_NO_DISPONIBLE (`validar_fila`, `validar_fichaje`),
  HIJOS_ACTIVOS_EN_PADRE_ELIMINADO_O_ARCHIVADO (`validar_arbol`), REPARTO_SEMANAL_INVALIDO
  (`validar_configuracion`), CREAR_NUEVA_VERSION_SEMANAL (`configuracion_inmutable`),
  CONFIGURACION_YA_UTILIZADA (`validar_dia_nuevo`), ENLACE_AJENO (`enlace_propio`), NOTA_DEBE_CIFRARSE /
  BOVEDA_CAMBIADA (`notas_cifrado_obligatorio`), REDONDEO_INVALIDO, ZONA_HORARIA_REQUERIDA.

## 3. Contrato de errores

Los clientes **no** miran el código SQLSTATE sino si el `message` **contiene** un texto
(`src/lib/supabase/errors.ts → readableError`) y el **estado HTTP** (`isRetryableStatus`: 0, 401, 403, 408, 429
y ≥500 se reintentan). Por tanto el servidor Rust debe devolver exactamente:

| Caso en Postgres | Estado PostgREST | Cuerpo que hay que imitar |
| --- | --- | --- |
| `raise exception 'CODIGO'` (P0001) | 400 | `{"code":"P0001","message":"CODIGO","details":null,"hint":null}` |
| `errcode = '42501'` (9 sitios: falta de sesión/permiso) | 401 sin JWT / 403 con JWT; en la edición local no hay JWT → se fija en Fase 0 | `code: "42501"` (ambos estados son reintentables para el cliente) |
| `PT409` (`GENERACION_CAMBIADA`) | 409 | `code: "PT409"`, `message: "GENERACION_CAMBIADA"` |
| Violación de `EXCLUDE` (solapes de partes/fichajes/descansos) | **400** (PostgREST v13.0.7 solo mapea `23503`/`23505` a 409; se confirma en Fase 0) | `code: "23P01"`, `message` con `conflicting key value violates exclusion constraint "<nombre>"` |
| Violación de `UNIQUE` | 409 | `code: "23505"`, `duplicate key value violates unique constraint "<nombre>"` |
| Violación de `CHECK` | 400 | `code: "23514"`, `message` con el **nombre de la restricción** (la app busca `tareas_odoo_id_formato`, `tareas_odoo_url_formato`, `fichajes_intervalo_valido`) |
| Índices únicos parciales `un_fichaje_abierto_por_usuario` (`fichajes`) y `un_cronometro_por_usuario` (`partes_horas`), `WHERE fin_en IS NULL AND eliminado_en IS NULL` | 409 | `23505` con ese nombre. SQLite admite índices únicos parciales: se declaran igual |
| Violación de FK | 409 | `code: "23503"` |
| Consulta fuera de la gramática | 400 | `code: "PGRST100"` |
| `single` con 0 o >1 filas | 406 | `code: "PGRST116"` |
| Tabla/función inexistente | 404 | `PGRST205` / `PGRST202` |

La lista exacta de estados por caso se fija en la Fase 0 capturándolos del PostgREST real (no se supone).

## 4. Tipos y formatos de salida

| Postgres | Almacenamiento SQLite | Salida JSON (debe ser idéntica a PostgREST) |
| --- | --- | --- |
| `uuid` | `TEXT` en minúsculas | `"xxxxxxxx-…"` |
| `timestamptz` | `INTEGER` µs desde época UTC | `"2026-12-08T09:15:00.123456+00:00"` (zona de sesión UTC; fracción sin ceros a la derecha, sin fracción si es 0) — se confirma en Fase 0 |
| `date` | `TEXT 'AAAA-MM-DD'` | `"2026-12-08"` |
| `int2/int4/int8` | `INTEGER` | número |
| `numeric` (solo en vistas: duraciones) | calculado en Rust desde µs | número (PostgREST lo emite como `3600.000000`; tras `JSON.parse` es `3600`) |
| `bool` | `INTEGER 0/1` | `true/false` |
| `jsonb` | `TEXT` | objeto/array JSON; dentro de `jsonb` Postgres ordena claves (longitud, luego bytes): solo importa para copias byte a byte, no para los clientes |
| `uuid[]` (vista `notas_detalle`) | calculado | array JSON ordenado |
| `to_jsonb(timestamptz)` dentro de RPC | — | `"2026-12-08T09:15:00.123456+00:00"` (mismo formato que arriba) |

Diferencias de semántica a cubrir a mano:

- `EXCLUDE USING gist (… tstzrange(inicio,fin,'[)') WITH &&)` en `partes_horas`, `fichajes`, `descansos`
  → comprobación en Rust antes de cada escritura, bajo el cerrojo de escritura, con índice
  `(usuario_id, inicio_en)`. Los intervalos abiertos (`fin_en` nulo) cuentan como infinitos.
- Triggers `DEFERRABLE INITIALLY DEFERRED` (`validar_arbol`, `validar_configuracion`) → validación al final de
  la transacción de cada RPC, antes del `COMMIT`.
- `CHECK` con expresiones regulares (`~`) → validadores en Rust (SQLite no trae `REGEXP`); los `CHECK`
  simples sí se declaran en SQLite como segunda red.
- `EXTRACT(isodow …)`, `at time zone`, `date_trunc` → `chrono` + `chrono-tz`.
- `clock_timestamp()` vs `now()`: `now()` es el inicio de la transacción (solo `ausencias`); el resto usa el
  reloj real. Rust usa un `Reloj` inyectable (también para pruebas con hora fija).
- `gen_random_uuid()` → `uuid::Uuid::new_v4()`.
- `pg_advisory_xact_lock` de `antes_peticion`/`copia_importar` → `RwLock` en proceso: lectura compartida para
  peticiones normales, exclusiva para importar.
- RLS y `auth.uid()` → un solo usuario fijo `00000000-0000-4000-8000-000000000001`; filtros `usuario_id`
  igualmente aplicados (los clientes los envían).
- `perfiles.id` referencia `auth.users` y se crea con el trigger `crear_perfil_auth` → en Rust, la
  instalación crea el perfil al inicializar la base, como hace el shim.

## 5. Tablas (estado final)

### `chambapp_local.instalacion`

Lectura REST: no expuesta.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `unica` | bool | no | `true` | INTEGER (0/1) |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `generacion_datos` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |

Restricciones:

- `instalacion_pkey` (PK): `PRIMARY KEY (unica)`
- `instalacion_unica_check` (CHECK): `CHECK (unica)`

### `chambapp_private.operaciones_cronometro`

Lectura REST: no expuesta.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `tipo` | text | no |  | TEXT |
| `parametros` | jsonb | no |  | TEXT (JSON validado) |
| `parte_id` | uuid | sí |  | TEXT (uuid en minúsculas) |
| `resultado` | jsonb | no |  | TEXT (JSON validado) |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |

Restricciones:

- `operaciones_cronometro_parte_id_usuario_id_fkey` (FK): `FOREIGN KEY (parte_id, usuario_id) REFERENCES partes_horas(id, usuario_id)`
- `operaciones_cronometro_pkey` (PK): `PRIMARY KEY (usuario_id, id)`
- `operaciones_cronometro_tipo_check` (CHECK): `CHECK ((tipo = ANY (ARRAY['iniciar'::text, 'detener'::text])))`
- `operaciones_cronometro_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`

Índices:

- `INDEX operaciones_parte_usuario ON chambapp_private.operaciones_cronometro (parte_id, usuario_id)`

### `chambapp_private.operaciones_fichajes`

Lectura REST: no expuesta.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `fichaje_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `tipo` | text | no |  | TEXT |
| `version_solicitada` | int8 | no |  | INTEGER |
| `parametros` | jsonb | no |  | TEXT (JSON validado) |
| `resultado` | jsonb | no |  | TEXT (JSON validado) |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |

Restricciones:

- `operaciones_fichajes_fichaje_id_usuario_id_fkey` (FK): `FOREIGN KEY (fichaje_id, usuario_id) REFERENCES fichajes(id, usuario_id)`
- `operaciones_fichajes_pkey` (PK): `PRIMARY KEY (usuario_id, fichaje_id, tipo, version_solicitada)`
- `operaciones_fichajes_tipo_check` (CHECK): `CHECK ((tipo = ANY (ARRAY['fichar_entrada'::text, 'fichar_salida'::text, 'crear_fichaje'::text, 'editar_fichaje'::text, 'eliminar_fichaje'::text])))`
- `operaciones_fichajes_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`
- `operaciones_fichajes_version_solicitada_check` (CHECK): `CHECK ((version_solicitada >= 0))`

Índices:

- `INDEX operaciones_fichajes_fichaje_usuario ON chambapp_private.operaciones_fichajes (fichaje_id, usuario_id)`

### `chambapp_private.traspasos`

Lectura REST: no expuesta.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `tipo` | text | no |  | TEXT |
| `proyecto_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `parametros` | jsonb | no |  | TEXT (JSON validado) |
| `resultado` | jsonb | no |  | TEXT (JSON validado) |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |

Restricciones:

- `traspasos_pkey` (PK): `PRIMARY KEY (usuario_id, id)`
- `traspasos_tipo_check` (CHECK): `CHECK ((tipo = ANY (ARRAY['importar_proyecto'::text, 'purgar_proyecto'::text])))`
- `traspasos_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`

### `public.ausencias`

Lectura REST: `DELETE,INSERT,SELECT,UPDATE`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no | `auth.uid()` | TEXT (uuid en minúsculas) |
| `titulo` | text | no |  | TEXT |
| `tipo` | text | no |  | TEXT |
| `inicio` | date | no |  | TEXT ('AAAA-MM-DD') |
| `fin` | date | no |  | TEXT ('AAAA-MM-DD') |
| `fuente` | text | no | `'manual'::text` | TEXT |
| `ambito` | text | sí |  | TEXT |
| `creado_en` | timestamptz | no | `now()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `now()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |
| `minutos` | int4 | sí |  | INTEGER |

Restricciones:

- `ausencias_check` (CHECK): `CHECK ((fin >= inicio))`
- `ausencias_check1` (CHECK): `CHECK (((fuente = 'manual'::text) OR ((tipo = 'festivo'::text) AND (inicio = fin) AND (ambito IS NOT NULL))))`
- `ausencias_fuente_check` (CHECK): `CHECK ((fuente = ANY (ARRAY['manual'::text, 'nager'::text])))`
- `ausencias_minutos_coherentes` (CHECK): `CHECK ((((tipo = 'asuntos_propios'::text) AND (inicio = fin) AND (minutos IS NOT NULL) AND ((minutos >= 1) AND (minutos <= 1440))) OR ((tipo <> 'asuntos_propios'::text) AND (minutos IS NULL))))`
- `ausencias_pkey` (PK): `PRIMARY KEY (id)`
- `ausencias_tipo_check` (CHECK): `CHECK ((tipo = ANY (ARRAY['festivo'::text, 'vacaciones'::text, 'asuntos_propios'::text])))`
- `ausencias_titulo_check` (CHECK): `CHECK (((length(btrim(titulo)) >= 1) AND (length(btrim(titulo)) <= 200)))`
- `ausencias_usuario_id_ambito_inicio_key` (UNIQUE): `UNIQUE (usuario_id, ambito, inicio)`
- `ausencias_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id) ON DELETE CASCADE`

Índices:

- `INDEX ausencias_usuario_fechas ON public.ausencias (usuario_id, inicio, fin)`

Triggers:

- `ausencias_version`: BEFORE UPDATE FOR EACH ROW EXECUTE FUNCTION actualizar_version_ausencia()

### `public.bovedas`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `generacion` | uuid | no |  | TEXT (uuid en minúsculas) |
| `sal` | text | no |  | TEXT |
| `iteraciones` | int4 | no |  | INTEGER |
| `clave_envuelta` | text | no |  | TEXT |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |

Restricciones:

- `bovedas_clave_envuelta_check` (CHECK): `CHECK (((clave_envuelta ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'::text) AND (length(clave_envuelta) <= 200)))`
- `bovedas_iteraciones_check` (CHECK): `CHECK (((iteraciones >= 100000) AND (iteraciones <= 10000000)))`
- `bovedas_pkey` (PK): `PRIMARY KEY (usuario_id)`
- `bovedas_sal_check` (CHECK): `CHECK ((sal ~ '^[A-Za-z0-9_-]{22}$'::text))`
- `bovedas_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id) ON DELETE CASCADE`
- `bovedas_version_check` (CHECK): `CHECK ((version > 0))`

### `public.configuraciones_semanales`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `minutos_semanales` | int4 | no |  | INTEGER |
| `vigente_desde` | date | no |  | TEXT ('AAAA-MM-DD') |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |

Restricciones:

- `configuraciones_semanales_id_usuario_id_key` (UNIQUE): `UNIQUE (id, usuario_id)`
- `configuraciones_semanales_minutos_semanales_check` (CHECK): `CHECK ((minutos_semanales > 0))`
- `configuraciones_semanales_pkey` (PK): `PRIMARY KEY (id)`
- `configuraciones_semanales_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`
- `configuraciones_semanales_usuario_id_vigente_desde_key` (UNIQUE): `UNIQUE (usuario_id, vigente_desde)`
- `configuraciones_semanales_vigente_desde_check` (CHECK): `CHECK ((EXTRACT(isodow FROM vigente_desde) = (1)::numeric))`

Índices:

- `INDEX configuraciones_usuario_vigencia ON public.configuraciones_semanales (usuario_id, vigente_desde DESC)`

Triggers:

- `configuracion_inmutable`: BEFORE DELETE OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.configuracion_inmutable()
- `validar_configuracion`: AFTER INSERT OR UPDATE DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_configuracion()

### `public.credenciales`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `proyecto_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `boveda_generacion` | uuid | no |  | TEXT (uuid en minúsculas) |
| `cifrado` | text | no |  | TEXT |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |

Restricciones:

- `credenciales_cifrado_check` (CHECK): `CHECK (((cifrado ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'::text) AND (octet_length(cifrado) <= 262144)))`
- `credenciales_id_usuario_id_key` (UNIQUE): `UNIQUE (id, usuario_id)`
- `credenciales_pkey` (PK): `PRIMARY KEY (id)`
- `credenciales_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id) ON DELETE CASCADE`
- `credenciales_version_check` (CHECK): `CHECK ((version > 0))`

Índices:

- `INDEX credenciales_proyecto ON public.credenciales (proyecto_id, usuario_id)`
- `INDEX credenciales_usuario ON public.credenciales (usuario_id, proyecto_id)`

Triggers:

- `credenciales_version`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION actualizar_version_nota()
- `enlace_propio`: BEFORE INSERT OR UPDATE OF proyecto_id, usuario_id FOR EACH ROW EXECUTE FUNCTION chambapp_private.enlace_propio()

### `public.descansos`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no | `auth.uid()` | TEXT (uuid en minúsculas) |
| `inicio_en` | timestamptz | no |  | INTEGER (µs UTC) |
| `fin_en` | timestamptz | no |  | INTEGER (µs UTC) |
| `nota` | text | sí |  | TEXT |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |

Restricciones:

- `descansos_check` (CHECK): `CHECK ((fin_en > inicio_en))`
- `descansos_check1` (CHECK): `CHECK (((fin_en - inicio_en) <= '24:00:00'::interval))`
- `descansos_nota_check` (CHECK): `CHECK (((nota IS NULL) OR (length(nota) <= 200)))`
- `descansos_pkey` (PK): `PRIMARY KEY (id)`
- `descansos_sin_solape` (EXCLUDE): `EXCLUDE USING gist (usuario_id WITH =, tstzrange(inicio_en, fin_en, '[)'::text) WITH &&)`
- `descansos_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id) ON DELETE CASCADE`
- `descansos_version_check` (CHECK): `CHECK ((version > 0))`

Índices:

- `INDEX descansos_usuario_inicio ON public.descansos (usuario_id, inicio_en)`

### `public.dias_configuracion_semanal`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `configuracion_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `dia_semana` | int2 | no |  | INTEGER |
| `minutos_objetivo` | int4 | no |  | INTEGER |

Restricciones:

- `dias_configuracion_semanal_configuracion_id_fkey` (FK): `FOREIGN KEY (configuracion_id) REFERENCES configuraciones_semanales(id)`
- `dias_configuracion_semanal_dia_semana_check` (CHECK): `CHECK (((dia_semana >= 1) AND (dia_semana <= 7)))`
- `dias_configuracion_semanal_minutos_objetivo_check` (CHECK): `CHECK ((minutos_objetivo > 0))`
- `dias_configuracion_semanal_pkey` (PK): `PRIMARY KEY (configuracion_id, dia_semana)`

Triggers:

- `configuracion_inmutable`: BEFORE DELETE OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.configuracion_inmutable()
- `validar_configuracion`: AFTER INSERT OR DELETE OR UPDATE DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_configuracion()
- `validar_dia_nuevo`: BEFORE INSERT FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_dia_nuevo()

### `public.fichajes`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `jornada_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `inicio_en` | timestamptz | no |  | INTEGER (µs UTC) |
| `fin_en` | timestamptz | sí |  | INTEGER (µs UTC) |
| `eliminado_en` | timestamptz | sí |  | INTEGER (µs UTC) |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |

Restricciones:

- `fichajes_id_usuario_id_key` (UNIQUE): `UNIQUE (id, usuario_id)`
- `fichajes_inicio_en_check` (CHECK): `CHECK (isfinite(inicio_en))`
- `fichajes_intervalo_valido` (CHECK): `CHECK ((isfinite(fin_en) AND (fin_en > inicio_en)))`
- `fichajes_jornada_id_usuario_id_fkey` (FK): `FOREIGN KEY (jornada_id, usuario_id) REFERENCES jornadas(id, usuario_id)`
- `fichajes_pkey` (PK): `PRIMARY KEY (id)`
- `fichajes_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`
- `fichajes_usuario_id_tstzrange_excl` (EXCLUDE): `EXCLUDE USING gist (usuario_id WITH =, tstzrange(inicio_en, fin_en, '[)'::text) WITH &&) WHERE ((eliminado_en IS NULL))`
- `fichajes_version_check` (CHECK): `CHECK ((version > 0))`

Índices:

- `INDEX fichajes_jornada_usuario ON public.fichajes (jornada_id, usuario_id)`
- `UNIQUE INDEX un_fichaje_abierto_por_usuario ON public.fichajes (usuario_id) WHERE ((fin_en IS NULL) AND (eliminado_en IS NULL))`

Triggers:

- `validar_fichaje`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_fichaje()

### `public.imputaciones_odoo`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `tarea_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `jornada_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `estado` | text | no | `'manual'::text` | TEXT |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |

Restricciones:

- `imputaciones_odoo_estado_check` (CHECK): `CHECK ((estado = 'manual'::text))`
- `imputaciones_odoo_id_usuario_id_tarea_id_jornada_id_key` (UNIQUE): `UNIQUE (id, usuario_id, tarea_id, jornada_id)`
- `imputaciones_odoo_jornada_id_usuario_id_fkey` (FK): `FOREIGN KEY (jornada_id, usuario_id) REFERENCES jornadas(id, usuario_id)`
- `imputaciones_odoo_pkey` (PK): `PRIMARY KEY (id)`
- `imputaciones_odoo_tarea_id_usuario_id_fkey` (FK): `FOREIGN KEY (tarea_id, usuario_id) REFERENCES tareas(id, usuario_id)`
- `imputaciones_odoo_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`

Índices:

- `INDEX imputaciones_odoo_tarea_usuario ON public.imputaciones_odoo (tarea_id, usuario_id)`
- `INDEX imputaciones_odoo_usuario_jornada ON public.imputaciones_odoo (usuario_id, jornada_id)`

### `public.jornadas`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `fecha` | date | no |  | TEXT ('AAAA-MM-DD') |
| `zona_horaria` | text | no |  | TEXT |
| `configuracion_id` | uuid | sí |  | TEXT (uuid en minúsculas) |
| `minutos_objetivo` | int4 | no | `0` | INTEGER |
| `notas` | text | sí |  | TEXT |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |

Restricciones:

- `jornadas_configuracion_id_usuario_id_fkey` (FK): `FOREIGN KEY (configuracion_id, usuario_id) REFERENCES configuraciones_semanales(id, usuario_id)`
- `jornadas_id_usuario_id_key` (UNIQUE): `UNIQUE (id, usuario_id)`
- `jornadas_minutos_objetivo_check` (CHECK): `CHECK ((minutos_objetivo >= 0))`
- `jornadas_pkey` (PK): `PRIMARY KEY (id)`
- `jornadas_usuario_id_fecha_key` (UNIQUE): `UNIQUE (usuario_id, fecha)`
- `jornadas_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`
- `jornadas_version_check` (CHECK): `CHECK ((version > 0))`

Índices:

- `INDEX jornadas_configuracion_usuario ON public.jornadas (configuracion_id, usuario_id)`

Triggers:

- `validar_fila`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_fila()

### `public.nota_proyectos`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `nota_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `proyecto_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no | `auth.uid()` | TEXT (uuid en minúsculas) |

Restricciones:

- `nota_proyectos_nota_id_usuario_id_fkey` (FK): `FOREIGN KEY (nota_id, usuario_id) REFERENCES notas(id, usuario_id) ON DELETE CASCADE`
- `nota_proyectos_pkey` (PK): `PRIMARY KEY (nota_id, usuario_id, proyecto_id)`

Índices:

- `INDEX nota_proyectos_proyecto ON public.nota_proyectos (proyecto_id, usuario_id)`
- `INDEX nota_proyectos_usuario ON public.nota_proyectos (usuario_id)`

Triggers:

- `enlace_propio`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.enlace_propio()

### `public.nota_tareas`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `nota_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `tarea_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no | `auth.uid()` | TEXT (uuid en minúsculas) |

Restricciones:

- `nota_tareas_nota_id_usuario_id_fkey` (FK): `FOREIGN KEY (nota_id, usuario_id) REFERENCES notas(id, usuario_id) ON DELETE CASCADE`
- `nota_tareas_pkey` (PK): `PRIMARY KEY (nota_id, usuario_id, tarea_id)`

Índices:

- `INDEX nota_tareas_tarea ON public.nota_tareas (tarea_id, usuario_id)`
- `INDEX nota_tareas_usuario ON public.nota_tareas (usuario_id)`

Triggers:

- `enlace_propio`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.enlace_propio()

### `public.notas`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no | `auth.uid()` | TEXT (uuid en minúsculas) |
| `titulo` | text | no |  | TEXT |
| `contenido_md` | text | no | `''::text` | TEXT |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |
| `cifrado` | text | sí |  | TEXT |
| `boveda_generacion` | uuid | sí |  | TEXT (uuid en minúsculas) |

Restricciones:

- `notas_contenido_md_check` (CHECK): `CHECK ((octet_length(contenido_md) <= 1000000))`
- `notas_contenido_o_cifrado` (CHECK): `CHECK ((((cifrado IS NULL) AND (boveda_generacion IS NULL) AND ((length(btrim(titulo)) >= 1) AND (length(btrim(titulo)) <= 200))) OR ((cifrado IS NOT NULL) AND (boveda_generacion IS NOT NULL) AND (titulo = ''::text) AND (contenido_md = ''::text) AND (cifrado ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'::text) AND (octet_length(cifrado) <= 1400000))))`
- `notas_id_usuario_id_key` (UNIQUE): `UNIQUE (id, usuario_id)`
- `notas_pkey` (PK): `PRIMARY KEY (id)`
- `notas_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id) ON DELETE CASCADE`
- `notas_version_check` (CHECK): `CHECK ((version > 0))`

Índices:

- `INDEX notas_usuario_actualizadas ON public.notas (usuario_id, actualizado_en DESC, id)`

Triggers:

- `notas_cifrado_obligatorio`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.notas_cifrado_obligatorio()
- `notas_version`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION actualizar_version_nota()

### `public.partes_horas`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `jornada_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `tarea_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `inicio_en` | timestamptz | no |  | INTEGER (µs UTC) |
| `fin_en` | timestamptz | sí |  | INTEGER (µs UTC) |
| `intervalo_redondeo_minutos` | int2 | no |  | INTEGER |
| `modo_redondeo` | text | no | `'superior'::text` | TEXT |
| `descripcion` | text | sí |  | TEXT |
| `eliminado_en` | timestamptz | sí |  | INTEGER (µs UTC) |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |
| `imputado_en_odoo` | bool | no | `false` | INTEGER (0/1) |
| `imputacion_odoo_id` | uuid | sí |  | TEXT (uuid en minúsculas) |

Restricciones:

- `partes_horas_check` (CHECK): `CHECK ((isfinite(fin_en) AND (fin_en > inicio_en)))`
- `partes_horas_id_usuario_id_key` (UNIQUE): `UNIQUE (id, usuario_id)`
- `partes_horas_imputacion_odoo_fk` (FK): `FOREIGN KEY (imputacion_odoo_id, usuario_id, tarea_id, jornada_id) REFERENCES imputaciones_odoo(id, usuario_id, tarea_id, jornada_id)`
- `partes_horas_imputado_coherente` (CHECK): `CHECK ((imputado_en_odoo = (imputacion_odoo_id IS NOT NULL)))`
- `partes_horas_inicio_en_check` (CHECK): `CHECK (isfinite(inicio_en))`
- `partes_horas_intervalo_redondeo_minutos_check` (CHECK): `CHECK ((intervalo_redondeo_minutos = ANY (ARRAY[0, 5, 10, 15, 30, 60])))`
- `partes_horas_jornada_id_usuario_id_fkey` (FK): `FOREIGN KEY (jornada_id, usuario_id) REFERENCES jornadas(id, usuario_id)`
- `partes_horas_modo_redondeo_check` (CHECK): `CHECK ((modo_redondeo = 'superior'::text))`
- `partes_horas_pkey` (PK): `PRIMARY KEY (id)`
- `partes_horas_tarea_id_usuario_id_fkey` (FK): `FOREIGN KEY (tarea_id, usuario_id) REFERENCES tareas(id, usuario_id)`
- `partes_horas_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`
- `partes_horas_usuario_id_tstzrange_excl` (EXCLUDE): `EXCLUDE USING gist (usuario_id WITH =, tstzrange(inicio_en, fin_en, '[)'::text) WITH &&) WHERE ((eliminado_en IS NULL))`
- `partes_horas_version_check` (CHECK): `CHECK ((version > 0))`

Índices:

- `INDEX partes_imputacion_odoo ON public.partes_horas (imputacion_odoo_id) WHERE (imputacion_odoo_id IS NOT NULL)`
- `INDEX partes_jornada_usuario ON public.partes_horas (jornada_id, usuario_id)`
- `INDEX partes_tarea_usuario ON public.partes_horas (tarea_id, usuario_id)`
- `UNIQUE INDEX un_cronometro_por_usuario ON public.partes_horas (usuario_id) WHERE ((fin_en IS NULL) AND (eliminado_en IS NULL))`

Triggers:

- `limpiar_imputacion_odoo`: AFTER DELETE OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.limpiar_imputacion_odoo()
- `sincronizar_imputacion_odoo`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.sincronizar_imputacion_odoo()
- `validar_arbol`: AFTER INSERT OR UPDATE DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_arbol()
- `validar_fila`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_fila()

### `public.perfiles`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `nombre` | text | no | `'Usuario'::text` | TEXT |
| `zona_horaria` | text | no | `'Europe/Madrid'::text` | TEXT |
| `intervalo_redondeo_minutos` | int2 | no | `15` | INTEGER |
| `modo_redondeo` | text | no | `'superior'::text` | TEXT |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |
| `onboarding_completado` | bool | no | `false` | INTEGER (0/1) |
| `preferencias` | jsonb | no | `'{}'::jsonb` | TEXT (JSON validado) |

Restricciones:

- `perfiles_id_fkey` (FK): `FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE`
- `perfiles_intervalo_redondeo_minutos_check` (CHECK): `CHECK ((intervalo_redondeo_minutos = ANY (ARRAY[0, 5, 10, 15, 30, 60])))`
- `perfiles_modo_redondeo_check` (CHECK): `CHECK ((modo_redondeo = 'superior'::text))`
- `perfiles_nombre_check` (CHECK): `CHECK (((length(btrim(nombre)) >= 1) AND (length(btrim(nombre)) <= 200)))`
- `perfiles_pkey` (PK): `PRIMARY KEY (id)`
- `perfiles_preferencias_objeto` (CHECK): `CHECK ((jsonb_typeof(preferencias) = 'object'::text))`
- `perfiles_version_check` (CHECK): `CHECK ((version > 0))`

Triggers:

- `validar_fila`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_fila()

### `public.proyectos`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `nombre` | text | no |  | TEXT |
| `descripcion` | text | sí |  | TEXT |
| `archivado_en` | timestamptz | sí |  | INTEGER (µs UTC) |
| `eliminado_en` | timestamptz | sí |  | INTEGER (µs UTC) |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |
| `cliente` | text | sí |  | TEXT |
| `presupuesto_minutos` | int4 | sí |  | INTEGER |

Restricciones:

- `proyectos_cliente_longitud` (CHECK): `CHECK (((cliente IS NULL) OR ((length(btrim(cliente)) >= 1) AND (length(btrim(cliente)) <= 200))))`
- `proyectos_id_usuario_id_key` (UNIQUE): `UNIQUE (id, usuario_id)`
- `proyectos_nombre_check` (CHECK): `CHECK (((length(btrim(nombre)) >= 1) AND (length(btrim(nombre)) <= 200)))`
- `proyectos_pkey` (PK): `PRIMARY KEY (id)`
- `proyectos_presupuesto_no_negativo` (CHECK): `CHECK ((presupuesto_minutos >= 0))`
- `proyectos_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`
- `proyectos_version_check` (CHECK): `CHECK ((version > 0))`

Índices:

- `INDEX proyectos_usuario ON public.proyectos (usuario_id)`

Triggers:

- `proyectos_borrar_credenciales`: AFTER UPDATE OF eliminado_en FOR EACH ROW WHEN (((old.eliminado_en IS NULL) AND (new.eliminado_en IS NOT NULL))) EXECUTE FUNCTION chambapp_private.borrar_credenciales_proyecto()
- `validar_arbol`: AFTER INSERT OR UPDATE DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_arbol()
- `validar_fila`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_fila()

### `public.tareas`

Lectura REST: `SELECT`.

| Columna | Postgres | Nulo | Por defecto | SQLite |
| --- | --- | --- | --- | --- |
| `id` | uuid | no | `gen_random_uuid()` | TEXT (uuid en minúsculas) |
| `usuario_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `proyecto_id` | uuid | no |  | TEXT (uuid en minúsculas) |
| `titulo` | text | no |  | TEXT |
| `descripcion` | text | sí |  | TEXT |
| `estado` | text | no | `'pendiente'::text` | TEXT |
| `estimacion_minutos` | int4 | sí |  | INTEGER |
| `archivado_en` | timestamptz | sí |  | INTEGER (µs UTC) |
| `eliminado_en` | timestamptz | sí |  | INTEGER (µs UTC) |
| `creado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `actualizado_en` | timestamptz | no | `clock_timestamp()` | INTEGER (µs UTC) |
| `version` | int8 | no | `1` | INTEGER |
| `odoo_id` | text | sí |  | TEXT |
| `odoo_url` | text | sí |  | TEXT |
| `notas_temporales` | jsonb | no | `'[]'::jsonb` | TEXT (JSON validado) |

Restricciones:

- `tareas_estado_check` (CHECK): `CHECK ((estado = ANY (ARRAY['pendiente'::text, 'en_curso'::text, 'completada'::text])))`
- `tareas_estimacion_minutos_check` (CHECK): `CHECK ((estimacion_minutos >= 0))`
- `tareas_id_usuario_id_key` (UNIQUE): `UNIQUE (id, usuario_id)`
- `tareas_notas_temporales_formato` (CHECK): `CHECK (((jsonb_typeof(notas_temporales) = 'array'::text) AND (jsonb_array_length(notas_temporales) <= 200)))`
- `tareas_odoo_id_formato` (CHECK): `CHECK (((odoo_id IS NULL) OR ((length(odoo_id) <= 64) AND (odoo_id ~ '^T[0-9]+$'::text))))`
- `tareas_odoo_url_formato` (CHECK): `CHECK (((odoo_url IS NULL) OR chambapp_private.odoo_url_valida(odoo_url)))`
- `tareas_pkey` (PK): `PRIMARY KEY (id)`
- `tareas_proyecto_id_usuario_id_fkey` (FK): `FOREIGN KEY (proyecto_id, usuario_id) REFERENCES proyectos(id, usuario_id)`
- `tareas_titulo_check` (CHECK): `CHECK (((length(btrim(titulo)) >= 1) AND (length(btrim(titulo)) <= 300)))`
- `tareas_usuario_id_fkey` (FK): `FOREIGN KEY (usuario_id) REFERENCES perfiles(id)`
- `tareas_version_check` (CHECK): `CHECK ((version > 0))`

Índices:

- `INDEX tareas_proyecto_usuario ON public.tareas (proyecto_id, usuario_id)`
- `INDEX tareas_usuario ON public.tareas (usuario_id)`

Triggers:

- `validar_arbol`: AFTER INSERT OR UPDATE DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_arbol()
- `validar_fila`: BEFORE INSERT OR UPDATE FOR EACH ROW EXECUTE FUNCTION chambapp_private.validar_fila()

## 6. Vistas

### `public.credenciales_detalle`

```sql
SELECT id,
    usuario_id,
    proyecto_id,
    boveda_generacion,
    cifrado,
    creado_en,
    actualizado_en,
    version
   FROM credenciales c
  WHERE (NOT (EXISTS ( SELECT 1
           FROM proyectos p
          WHERE ((p.id = c.proyecto_id) AND ((p.usuario_id <> c.usuario_id) OR (p.eliminado_en IS NOT NULL))))));
```

### `public.fichajes_detalle`

```sql
SELECT f.id,
    f.usuario_id,
    f.jornada_id,
    f.inicio_en,
    f.fin_en,
    f.eliminado_en,
    f.creado_en,
    f.actualizado_en,
    f.version,
    j.fecha,
    j.zona_horaria,
    EXTRACT(epoch FROM (f.fin_en - f.inicio_en)) AS duracion_segundos
   FROM (fichajes f
     JOIN jornadas j ON ((j.id = f.jornada_id)))
  WHERE (f.eliminado_en IS NULL);
```

### `public.notas_detalle`

```sql
SELECT id,
    usuario_id,
    titulo,
    contenido_md,
    creado_en,
    actualizado_en,
    version,
    cifrado,
    boveda_generacion,
    ARRAY( SELECT np.proyecto_id
           FROM nota_proyectos np
          WHERE ((np.nota_id = n.id) AND (np.usuario_id = n.usuario_id) AND (NOT (EXISTS ( SELECT 1
                   FROM proyectos p
                  WHERE ((p.id = np.proyecto_id) AND ((p.usuario_id <> np.usuario_id) OR (p.eliminado_en IS NOT NULL)))))))
          ORDER BY np.proyecto_id) AS proyecto_ids,
    ARRAY( SELECT nt.tarea_id
           FROM nota_tareas nt
          WHERE ((nt.nota_id = n.id) AND (nt.usuario_id = n.usuario_id) AND (NOT (EXISTS ( SELECT 1
                   FROM (tareas t
                     JOIN proyectos p ON (((p.id = t.proyecto_id) AND (p.usuario_id = t.usuario_id))))
                  WHERE ((t.id = nt.tarea_id) AND ((t.usuario_id <> nt.usuario_id) OR (t.eliminado_en IS NOT NULL) OR (p.eliminado_en IS NOT NULL)))))))
          ORDER BY nt.tarea_id) AS tarea_ids
   FROM notas n;
```

### `public.partes_detalle`

```sql
SELECT h.id,
    h.usuario_id,
    h.jornada_id,
    h.tarea_id,
    h.inicio_en,
    h.fin_en,
    h.intervalo_redondeo_minutos,
    h.modo_redondeo,
    h.descripcion,
    h.eliminado_en,
    h.creado_en,
    h.actualizado_en,
    h.version,
    t.proyecto_id,
    j.fecha,
    j.zona_horaria,
    h.inicio_en AS inicio_imputado_en,
    h.fin_en AS fin_imputado_en,
    EXTRACT(epoch FROM (h.fin_en - h.inicio_en)) AS duracion_real_segundos,
    chambapp_private.redondear_duracion_superior(EXTRACT(epoch FROM (h.fin_en - h.inicio_en)), (h.intervalo_redondeo_minutos)::integer) AS duracion_imputada_segundos,
    t.odoo_id,
    t.odoo_url,
    h.imputado_en_odoo,
    h.imputacion_odoo_id
   FROM ((partes_horas h
     JOIN tareas t ON ((t.id = h.tarea_id)))
     JOIN jornadas j ON ((j.id = h.jornada_id)))
  WHERE ((h.eliminado_en IS NULL) AND (t.eliminado_en IS NULL));
```

### `public.resumen_jornadas`

```sql
WITH objetivo AS (
         SELECT j_1.id,
            GREATEST(0, (
                CASE
                    WHEN (EXISTS ( SELECT 1
                       FROM ausencias a
                      WHERE ((a.usuario_id = j_1.usuario_id) AND (a.tipo <> 'asuntos_propios'::text) AND ((j_1.fecha >= a.inicio) AND (j_1.fecha <= a.fin))))) THEN (0)::bigint
                    ELSE (j_1.minutos_objetivo - COALESCE(( SELECT sum(a.minutos) AS sum
                       FROM ausencias a
                      WHERE ((a.usuario_id = j_1.usuario_id) AND (a.tipo = 'asuntos_propios'::text) AND (a.inicio = j_1.fecha))), (0)::bigint))
                END)::integer) AS minutos
           FROM jornadas j_1
        )
 SELECT j.id AS jornada_id,
    j.usuario_id,
    j.fecha,
    j.zona_horaria,
    o.minutos AS minutos_objetivo,
    COALESCE(sum(d.duracion_real_segundos), (0)::numeric) AS segundos_reales,
    COALESCE(sum(d.duracion_imputada_segundos), (0)::numeric) AS segundos_imputados,
    (COALESCE(sum(d.duracion_imputada_segundos), (0)::numeric) - ((o.minutos * 60))::numeric) AS saldo_segundos,
    count(d.id) FILTER (WHERE (d.fin_en IS NULL)) AS partes_en_curso
   FROM ((jornadas j
     JOIN objetivo o ON ((o.id = j.id)))
     LEFT JOIN partes_detalle d ON ((d.jornada_id = j.id)))
  GROUP BY j.id, o.minutos;
```

### `public.resumen_proyectos`

```sql
SELECT p.id AS proyecto_id,
    p.usuario_id,
    COALESCE(sum(t.segundos_reales), (0)::numeric) AS segundos_reales,
    COALESCE(sum(t.segundos_imputados), (0)::numeric) AS segundos_imputados
   FROM (proyectos p
     LEFT JOIN resumen_tareas t ON ((t.proyecto_id = p.id)))
  WHERE (p.eliminado_en IS NULL)
  GROUP BY p.id;
```

### `public.resumen_semanas`

```sql
SELECT usuario_id,
    (fecha - ((EXTRACT(isodow FROM fecha))::integer - 1)) AS lunes,
    sum(minutos_objetivo) AS minutos_objetivo,
    sum(segundos_reales) AS segundos_reales,
    sum(segundos_imputados) AS segundos_imputados,
    sum(saldo_segundos) AS saldo_segundos
   FROM resumen_jornadas
  GROUP BY usuario_id, (fecha - ((EXTRACT(isodow FROM fecha))::integer - 1));
```

### `public.resumen_tareas`

```sql
SELECT t.id AS tarea_id,
    t.usuario_id,
    t.proyecto_id,
    COALESCE(sum(d.duracion_real_segundos), (0)::numeric) AS segundos_reales,
    COALESCE(sum(d.duracion_imputada_segundos), (0)::numeric) AS segundos_imputados
   FROM (tareas t
     LEFT JOIN partes_detalle d ON ((d.tarea_id = t.id)))
  WHERE (t.eliminado_en IS NULL)
  GROUP BY t.id;
```

## 7. Funciones

| Función | Argumentos | Devuelve | Lenguaje | SECURITY DEFINER | Líneas | `authenticated` puede ejecutar |
| --- | --- | --- | --- | --- | --- | --- |
| `chambapp_local.antes_peticion` | `—` | `void` | plpgsql | sí | 24 | sí |
| `chambapp_local.clave_restauracion` | `—` | `bigint` | sql |  | 1 | sí |
| `chambapp_local.filtro_usuario` | `p_tabla text` | `text` | sql |  | 8 |  |
| `chambapp_local.rechazar` | `p_motivo text` | `void` | plpgsql |  | 4 |  |
| `chambapp_local.tablas_copia` | `—` | `text[]` | sql |  | 8 |  |
| `chambapp_local.tablas_vaciadas` | `—` | `text[]` | sql |  | 6 |  |
| `chambapp_private.bloquear_perfil` | `u uuid` | `void` | plpgsql | sí | 7 |  |
| `chambapp_private.borrar_credenciales_proyecto` | `—` | `trigger` | plpgsql | sí | 6 |  |
| `chambapp_private.boveda` | `p_accion text, p_datos jsonb` | `jsonb` | plpgsql | sí | 60 | sí |
| `chambapp_private.configuracion_inmutable` | `—` | `trigger` | plpgsql |  | 5 |  |
| `chambapp_private.crear_perfil_auth` | `—` | `trigger` | plpgsql | sí | 6 |  |
| `chambapp_private.credenciales` | `p_accion text, p_datos jsonb` | `jsonb` | plpgsql | sí | 63 | sí |
| `chambapp_private.descansos` | `p_accion text, p_datos jsonb` | `jsonb` | plpgsql | sí | 46 | sí |
| `chambapp_private.enlace_propio` | `—` | `trigger` | plpgsql | sí | 12 |  |
| `chambapp_private.es_sobre` | `valor jsonb, maximo integer` | `boolean` | sql |  | 5 |  |
| `chambapp_private.es_uuid` | `valor jsonb` | `boolean` | sql |  | 5 |  |
| `chambapp_private.imputaciones` | `p_accion text, p_datos jsonb` | `jsonb` | plpgsql | sí | 74 | sí |
| `chambapp_private.instante_fichaje` | `p_texto text` | `timestamp with time zone` | plpgsql |  | 6 |  |
| `chambapp_private.limpiar_imputacion_odoo` | `—` | `trigger` | plpgsql | sí | 9 |  |
| `chambapp_private.notas` | `p_accion text, p_datos jsonb` | `jsonb` | plpgsql | sí | 125 | sí |
| `chambapp_private.notas_cifrado_obligatorio` | `—` | `trigger` | plpgsql | sí | 12 |  |
| `chambapp_private.notas_tarea` | `p_accion text, p_datos jsonb` | `jsonb` | plpgsql | sí | 25 | sí |
| `chambapp_private.obtener_jornada` | `p_usuario uuid, p_fecha date, p_zona text` | `jornadas` | plpgsql |  | 14 |  |
| `chambapp_private.odoo_url_valida` | `p_url text` | `boolean` | plpgsql |  | 25 |  |
| `chambapp_private.operar` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | plpgsql | sí | 105 | sí |
| `chambapp_private.operar_legacy` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | plpgsql | sí | 244 |  |
| `chambapp_private.redondear_duracion_superior` | `p_segundos numeric, p_intervalo integer` | `numeric` | plpgsql |  | 9 | sí |
| `chambapp_private.sincronizar_imputacion_odoo` | `—` | `trigger` | plpgsql | sí | 31 |  |
| `chambapp_private.traspasos` | `p_accion text, p_datos jsonb` | `jsonb` | plpgsql | sí | 143 | sí |
| `chambapp_private.validar_arbol` | `—` | `trigger` | plpgsql |  | 13 |  |
| `chambapp_private.validar_configuracion` | `—` | `trigger` | plpgsql |  | 12 |  |
| `chambapp_private.validar_dia_nuevo` | `—` | `trigger` | plpgsql |  | 7 |  |
| `chambapp_private.validar_fichaje` | `—` | `trigger` | plpgsql |  | 18 |  |
| `chambapp_private.validar_fila` | `—` | `trigger` | plpgsql |  | 56 |  |
| `public.actualizar_version_ausencia` | `—` | `trigger` | plpgsql |  | 10 |  |
| `public.actualizar_version_nota` | `—` | `trigger` | plpgsql |  | 16 |  |
| `public.chambapp_boveda` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | sql |  | 3 | sí |
| `public.chambapp_calendario` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | plpgsql |  | 62 | sí |
| `public.chambapp_copia_estado` | `—` | `jsonb` | sql | sí | 4 | sí |
| `public.chambapp_copia_exportar` | `—` | `jsonb` | plpgsql | sí | 24 | sí |
| `public.chambapp_copia_importar` | `p_datos jsonb` | `jsonb` | plpgsql | sí | 171 | sí |
| `public.chambapp_credenciales` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | sql |  | 3 | sí |
| `public.chambapp_descansos` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | sql |  | 3 | sí |
| `public.chambapp_imputaciones` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | sql |  | 3 | sí |
| `public.chambapp_notas` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | sql |  | 3 | sí |
| `public.chambapp_notas_tarea` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | sql |  | 3 | sí |
| `public.chambapp_operar` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | sql |  | 3 | sí |
| `public.chambapp_traspasos` | `p_accion text, p_datos jsonb DEFAULT '{}'::jsonb` | `jsonb` | sql |  | 3 | sí |

## 8. Triggers → ganchos en Rust y clasificación para copias

Clasificación de `tools/db-tests/local-edition.mjs` (`TRIGGERS`): *persistido* = su regla se vuelve a
comprobar tras importar una copia; *edición* = solo restringe ediciones posteriores; *historial* = versiones,
marcas de tiempo o efectos secundarios, que la importación no ejecuta.

| Tabla | Trigger | Momento | Clase | En Rust |
| --- | --- | --- | --- | --- |
| `perfiles`, `proyectos`, `tareas`, `jornadas`, `partes_horas` | `validar_fila` | BEFORE INSERT/UPDATE | persistido | `validar::fila` antes de cada escritura + al importar |
| `proyectos`, `tareas`, `partes_horas` | `validar_arbol` | AFTER, diferido | persistido | `validar::arbol` antes del commit + al importar |
| `configuraciones_semanales`, `dias_configuracion_semanal` | `validar_configuracion` | AFTER, diferido | persistido | `validar::configuracion` antes del commit + al importar |
| `configuraciones_semanales`, `dias_configuracion_semanal` | `configuracion_inmutable` | BEFORE UPDATE/DELETE | edición | prohibido en el repositorio (no hay función que actualice) |
| `dias_configuracion_semanal` | `validar_dia_nuevo` | BEFORE INSERT | edición | `validar::dia_nuevo` |
| `fichajes` | `validar_fichaje` | BEFORE INSERT/UPDATE | persistido | `validar::fichaje` |
| `ausencias` | `ausencias_version` | BEFORE UPDATE | historial | `version += 1`, `actualizado_en = now` en el repositorio |
| `notas`, `credenciales` | `*_version` (`actualizar_version_nota`) | BEFORE INSERT/UPDATE | historial | ídem |
| `notas` | `notas_cifrado_obligatorio` | BEFORE INSERT/UPDATE | persistido en la clasificación de `local-edition.mjs`, pero **solo se aplica al escribir** | `validar::nota_cifrada` en `guardar_nota`; **no** al importar (ver reglas de restauración) |
| `nota_proyectos`, `nota_tareas`, `credenciales` | `enlace_propio` | BEFORE INSERT/UPDATE | persistido | `validar::enlace_propio` |
| `proyectos` | `proyectos_borrar_credenciales` | AFTER UPDATE de `eliminado_en` | historial | efecto en `eliminar_proyecto` |
| `partes_horas` | `sincronizar_imputacion_odoo` | BEFORE INSERT/UPDATE | historial | en `repo::partes::insertar` **y** `actualizar` (cubre `crear_parte` con `imputado_en_odoo: true`, `editar_parte`, `imputar_partes`) |
| `partes_horas` | `limpiar_imputacion_odoo` | AFTER UPDATE/DELETE | historial | en `editar_parte`/`eliminar_parte`/`deshacer_imputacion` |

### Reglas de restauración (no son las de escritura)

`chambapp_copia_importar` no ejecuta los triggers: inserta sin ellos y después comprueba un conjunto propio de
reglas sobre el estado restaurado (`docker/db/local/20261109000000_local_edition.sql`, pasos 3a–3f): perfil y
zona horaria válidos, reparto semanal, **árbol** (paso 3d: ninguna tarea no borrada bajo un proyecto borrado; ningún
parte no borrado bajo tarea o proyecto borrados; ningún parte **en curso** bajo tarea o proyecto **archivados** —
las tareas no borradas y los partes terminados bajo un proyecto archivado son válidos), ningún intervalo
futuro, **generación de la bóveda** de notas cifradas y credenciales igual a la de la bóveda, enlaces propios, y
ninguna FK rota. Las notas **en claro** pueden convivir con una bóveda (crear la bóveda no las cifra), así que
`notas_cifrado_obligatorio` no se aplica al importar. En Rust, `rpc::copias` implementa esas reglas como un
módulo propio (`validar::restauracion`), no reutilizando los validadores de escritura.

Además, antes de reemplazar las filas y rotar la generación, la restauración **vacía** `operaciones_cronometro` y
`operaciones_fichajes` (y `traspasos`) dentro de la misma transacción (`chambapp_local.tablas_vaciadas`), para que
`consultar_operacion` no devuelva una operación posterior a la copia; si la restauración se rechaza, esos
registros siguen intactos (`tools/db-tests/local-edition.mjs:348–375`). Escenarios: proyecto archivado con tarea
no borrada y parte terminado (válido) y parte en curso bajo padre archivado (rechazado); operación registrada
tras la copia que pasa a desconocida tras restaurar y se conserva tras un rechazo.

Regla de diseño: los ganchos son funciones del repositorio de cada tabla (`repo::partes::actualizar` llama a
`validar::fila`, sincroniza Odoo, comprueba solapes y registra para la validación diferida). Ninguna RPC
escribe SQL directo sobre una tabla sin pasar por su repositorio.

## Regenerar este anexo

El volcado se hizo con un script temporal sobre `embedded-postgres` (el de `tools/db-tests`), consultando
`information_schema` y `pg_catalog`. En la PR 2 se convierte en `tools/conformance/inventario.mjs` y CI
comprueba que este anexo y el esquema SQLite siguen cubriendo todas las tablas, columnas, restricciones y
triggers (falla si aparece uno nuevo sin mapear).
