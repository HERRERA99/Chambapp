# Cómo se recoge el fichaje de Hera

Este documento explica, paso a paso, cómo la extensión lee los fichajes de **Hera** (`https://netkia.heraempleados.es/`) y los convierte en fichajes de Chambapp. Sirve de base para hacerlo universal (cualquier app de control horario), igual que ya se hizo con la importación de tareas.

Todo el código está en la extensión:

| Pieza                                    | Fichero                                          |
| ---------------------------------------- | ------------------------------------------------ |
| Lectura en Hera y escritura en Chambapp  | `extension/src/background/hera.ts`               |
| Interpretar textos y planificar cambios  | `extension/src/shared/hera.ts` (funciones puras) |
| Solicitudes de cambio pendientes en Hera | `src/features/extension/heraRequests.ts`         |
| Pantalla del popup                       | `extension/src/popup/FichajeView.tsx`            |
| Tests                                    | `tests/extensionHera.test.ts`                    |

Hera **no tiene API pública**. La extensión usa la sesión que el usuario ya tiene iniciada en su navegador y solo **lee**: nunca ficha ni modifica nada en Hera. Necesita el permiso de host de `https://netkia.heraempleados.es/*` (viene en el manifiesto; en Firefox se concede desde la pestaña Fichaje).

Hay dos operaciones distintas.

## 1. «Añadir mi último fichaje»

Recoge **una sola acción**: la última entrada o salida que muestra Hera.

### Dónde se lee

En la portada de Hera hay un elemento con id `ultima_accion_flexible` cuyo texto es, por ejemplo:

```
Última acción: SALIDA 09/11/2026 16:04
```

`readHeraText()`:

1. Comprueba que hay permiso para el origen de Hera.
2. Busca una pestaña de Hera ya abierta y lee el texto de ese elemento con `chrome.scripting.executeScript` (solo el marco principal).
3. Si no hay ninguna (o ninguna lo muestra), abre `https://netkia.heraempleados.es/` en **segundo plano**, reintenta cada 0,7 s durante 25 s (mientras la pestaña esté en el origen de Hera; si redirige al login, sigue esperando) y **cierra la pestaña** al terminar.
4. Si no aparece: «No se encontró la última acción en Hera. Abre Hera, inicia sesión y vuelve a intentarlo».

### Cómo se interpreta

`parseHeraAction(text)` busca con una expresión regular `ENTRADA|SALIDA dd/mm/aaaa hh:mm` (sin distinguir mayúsculas ni espacios) y valida que la fecha y la hora existan. Devuelve `{ kind: 'entrada' | 'salida', date: 'aaaa-mm-dd', time: 'HH:mm' }`.

`heraInstant(action, zone)` convierte esa hora local en un instante ISO usando la **zona horaria del perfil** del usuario (`perfiles.zona_horaria`), no la del navegador. Hera solo da minutos: los segundos son siempre `:00`.

### Qué se hace en Chambapp

Se leen los fichajes vivos del usuario desde dos días antes de la acción (`fichajes`: `id, version, inicio_en, fin_en`) y `heraPlan()` decide:

| Acción de Hera | Situación en Chambapp                                     | Resultado                                      |
| -------------- | --------------------------------------------------------- | ---------------------------------------------- |
| ENTRADA        | Ya hay un fichaje que empieza en ese mismo minuto (±60 s) | «Ya está registrada», no cambia nada           |
| ENTRADA        | Hay un fichaje abierto                                    | Error: registra antes su salida                |
| ENTRADA        | La hora cae dentro de otro fichaje cerrado                | Error de solape                                |
| ENTRADA        | Hay fichajes que empiezan después                         | Error: la entrada de Hera no es la más nueva   |
| ENTRADA        | Ninguno de los anteriores                                 | `crear_fichaje` con `inicio_en` (abierto)      |
| SALIDA         | Ya hay un fichaje que termina en ese minuto               | «Ya está registrada»                           |
| SALIDA         | No hay fichaje abierto                                    | Error: nada que cerrar                         |
| SALIDA         | El fichaje abierto empieza después de esa hora            | Error                                          |
| SALIDA         | Hay un fichaje abierto anterior                           | `editar_fichaje` con `fin_en` (y su `version`) |

Las escrituras van por los mismos comandos que usa la app (`crear_fichaje`, `editar_fichaje`), con control de versión y ligadas a la cuenta de la sesión: si la cuenta cambia a mitad, se rechazan. Funciona igual en la nube y en Chambapp local.

## 2. «Recuperar fichajes de la semana»

Compara **todos los accesos** de una semana en Hera con los fichajes de Chambapp, enseña una vista previa y, si el usuario la acepta, crea o corrige los que falten.

### Qué días

`heraWeekDates(today, monday?)`: la semana elegida en el popup (lunes a domingo) recortada a hoy; sin elegir, desde el lunes de esta semana hasta hoy (los lunes, también la semana anterior completa). Nunca días futuros.

### Dónde se lee

Página `https://netkia.heraempleados.es/rrhh/solicitar-fichajes` (una pestaña abierta o una en segundo plano que se cierra después; `withHeraWeekTab` espera a que esté cargada en el origen de Hera, 25 s como máximo, y si acaba fuera de Hera pide iniciar sesión).

Dentro de la página (`readWeekInPage`, inyectado con `executeScript`):

1. Lee los datos de consulta que la propia página usa:
   - `input#select_fecha_cambiar` → `data-nif`, `data-ini`, `data-fin` (rango de fechas consultable).
   - `input#info_mis_fichajes` → `value` (`info`).
2. Para cada día dentro de `[ini, fin]` hace la misma llamada que hace Hera al elegir una fecha:

   ```
   POST /gestion/cambiar-fichajes/ajax/modificar_mis_accesos.php
   fecha=dd/mm/aaaa&nif=…&ini=…&fin=…&info=…
   (credentials: same-origin, redirect: error, 20 s de tiempo máximo)
   ```

   Es un endpoint de **lectura**; no se llama a ningún otro.

3. La respuesta es JSON con `info` (HTML). Se mete en un `<template>` (inerte: no ejecuta scripts ni carga recursos) y se lee:
   - Cada acceso: `div.acc_existente[data-id]` → tipo en `select.selector_tipo` (`e` = entrada, `s` = salida) y hora en `input.horas_edit` (`HH:mm`).
   - Solicitudes de cambio pendientes: `div.acc_sol_existente` (se cuentan y sus accesos no se toman como reales).
   - Un día sin accesos solo es válido si el HTML dice «No hay ningún fichaje realizado en este día»; si no, la respuesta se considera no válida.
4. Los días fuera de `[ini, fin]` se marcan `outOfRange` sin consultar.

Además (`readRequestsInPage`) se descarga de nuevo la misma página sin paginar y se lee la tabla `table.mostrar_datos_solicitudes` (fecha, fichaje original, cambio, motivo, estado) para mostrar en la app las **solicitudes de cambio** hechas en Hera. Se guarda por cuenta en `chrome.storage.local` (`hera-requests:<cuenta>`) y se avisa a las pestañas de la app.

`normalizeHeraWeek()` valida todo lo recibido (fechas, orden, tipos, horas `HH:mm`) antes de usarlo.

### Cómo se emparejan

`pairHeraAccesses()` recorre los accesos de cada día en orden y forma tramos **entrada → salida** en la zona del perfil. Detecta y explica los problemas: dos entradas seguidas, una salida sin entrada, una salida anterior a su entrada, accesos fuera de orden o una última entrada sin salida. Solo **hoy** se admite una última entrada sin salida: es un tramo abierto (sigues trabajando).

### Qué se cambia

`heraWeekPlan()` reparte los fichajes de Chambapp por día (en la zona del perfil) y, por cada día, `planHeraDay()`:

- Tramo de Hera sin fichaje de Chambapp que lo solape → **crear**.
- Tramo con un único fichaje que lo solapa → si coinciden inicio y fin (±60 s) **igual**; si no, **corregir** ese fichaje a las horas de Hera.
- Un fichaje de Chambapp que no solapa ningún tramo → se informa («solo en Chambapp»), **nunca se borra**.
- Si un tramo solapa varios fichajes (o al revés) → día en **conflicto**, no se toca.
- Día incompleto en Hera → se recuperan solo los tramos completos **anteriores** al problema; lo posterior no se toca.
- Un fichaje que quedó abierto en un día pasado representa el primer tramo que alcanza, no todos.

La vista previa se guarda en `chrome.storage.session` con una firma. Al aplicar (`applyHeraWeek`), se vuelven a leer los fichajes de Chambapp, se recalcula el plan y **solo se aplica si la firma coincide** (misma cuenta, misma zona, mismo periodo, mismos fichajes); si algo cambió, pide repetir la vista previa. Luego ejecuta `editar_fichaje` y `crear_fichaje` día a día y, si uno falla, se detiene e informa de lo hecho y lo que falta.

## Qué es específico de Hera (y habría que generalizar)

Para que funcione con cualquier app de control horario, estas son las piezas atadas a Hera, de más fácil a más difícil de abstraer:

| Pieza                     | En Hera                                                                | Cómo generalizarla                                                                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dirección                 | `HERA_URL` fija (`netkia.heraempleados.es`)                            | Dirección configurable por usuario, con permiso de host opcional como en «Tus apps de tareas».                                                                                    |
| Última acción             | Texto de `#ultima_accion_flexible`                                     | Un selector elegido con el mismo recuadro guiado de tareas (`field-picker.ts`), más un patrón de texto configurable (palabras para entrada/salida y formato de fecha y hora).     |
| Formato de fecha y hora   | `dd/mm/aaaa hh:mm`                                                     | El mismo ajuste de formato de fecha que ya existe para Odoo (`dmy`, `mdy`, `ymd`).                                                                                                |
| Accesos de un día         | POST a `modificar_mis_accesos.php` con `nif/ini/fin/info` de la página | Lo más difícil: cada app lo hace distinto. Opciones: (a) leer una tabla visible elegida con el recuadro guiado (fila = acceso, columna tipo y hora); (b) «recetas» por proveedor. |
| Solicitudes pendientes    | `div.acc_sol_existente` y `table.mostrar_datos_solicitudes`            | Opcional por proveedor; si no existe, no se muestran.                                                                                                                             |
| Planificación y escritura | `heraPlan`, `pairHeraAccesses`, `heraWeekPlan`, `applyHeraWeek`        | **Ya es genérico**: trabaja con `{ kind: 'entrada' \| 'salida', date, time }` y no sabe nada de Hera. Se puede reutilizar tal cual con cualquier origen.                          |

La propuesta natural es separar un «lector» por proveedor (que devuelva `HeraAction` y `HeraDay[]`, renombrados a algo neutro como `ClockAction` y `ClockDay`) del planificador, que ya está aislado y probado en `tests/extensionHera.test.ts`.
