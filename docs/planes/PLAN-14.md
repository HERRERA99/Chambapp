# Plan 14 — Revisión de la PR 12, solapes, descansos, asuntos propios y notas temporales

## Por qué

La PR 12 (Plan 13: menú de 8 entradas, Semana única, envío semanal a Odoo y recuperación de fichajes de Hera) se integra con correcciones. Además el usuario necesita:

- Registrar partes que se solapan sin tener que recortar a mano los existentes.
- Apuntar descansos en cualquier momento del día, con prioridad sobre cualquier tarea.
- Elegir la semana de Hera que se recupera, no solo la actual.
- Aplicar horas de asuntos propios en el día que elija, restándolas de su jornada.
- Apuntar detalles del desarrollo dentro de la propia tarea, sin cifrar.

## Decisiones

- D1. **Solapes** (`src/domain/overlap.ts`). Al guardar un parte que pisa a otros, el intervalo más largo cede: se recorta o se divide en dos y el más corto queda en medio. Si el nuevo es el más largo, es él quien se parte alrededor de los existentes. Un parte imputado en Odoo, en curso o bloqueado por la extensión nunca se recorta: se explica el motivo y no se guarda nada. El formulario muestra qué partes cambiarán antes de guardar.
- D2. Los cambios se aplican con los comandos existentes (`editar_parte`, `crear_parte`, `eliminar_parte`) en un orden seguro: primero encogen los que ceden y después se escriben los tramos nuevos, de modo que ningún paso intermedio se solapa. Funciona igual con partes en la nube, en el navegador o en la edición local.
- D3. Partir un parte de una tarea no cambia lo que se imputa en Odoo: el redondeo es por tarea y día (`groupRounding`).
- D4. **Descansos** (tabla `descansos`, RPC `chambapp_descansos`). Un descanso siempre gana: al guardarlo corta los partes que pise; al crear o editar un parte, este se parte alrededor de los descansos; al detener un cronómetro que pasó por encima de un descanso, se corta automáticamente. Dos descansos no se solapan. No cuentan como «sin imputar» en la línea del día.
- D5. **Hera por semanas**. El popup de la extensión permite elegir la semana (flechas, nunca futura). Se leen sus días hasta hoy y se añaden todos los fichajes disponibles. Un día incoherente en Hera (falta una salida, dos entradas seguidas…) ya no bloquea los tramos completos anteriores al problema; lo posterior no se toca.
- D6. **Asuntos propios**: nuevo tipo de ausencia `asuntos_propios` con `minutos`, de un solo día. Resta esos minutos del objetivo de ese día (festivos y vacaciones siguen anulando el día entero). Bolsa anual opcional en Ajustes → Jornada (`preferencias.asuntos_propios_minutos_anuales`); el Calendario muestra usadas y disponibles.
- D7. **Notas temporales**: lista de notas en texto plano en `tareas.notas_temporales` (máx. 200, 4000 caracteres cada una), comando `guardar_notas_tarea` (nube y navegador). Se pueden marcar como hechas y borrar. Al mover un proyecto local a la nube se copian.
- D8. **Estilo**: Semana y Hoy usan la cabecera `page-header` con migas y `StatGrid`, como el resto de páginas. `StatGrid` admite `tone` para el % imputado. El menú nuevo de la PR se mantiene.

## Correcciones de la PR 12

- Recuperar semana de Hera: un día incompleto ya no descarta los tramos completos.
- El CSV semanal incluye la columna «Imputado Odoo (s)», agrupada como la pantalla (cada imputación aparte, pendientes por tarea y día), que suma lo mismo.
- Selector de semana en la extensión.

## Fuera de alcance (anotado)

- Sesiones de Hera que cruzan medianoche y horas ambiguas del cambio de horario de otoño.
- Partes que cruzan medianoche en el % de la semana.
- Al partir un parte antiguo, los tramos nuevos toman el redondeo actual del perfil (el servidor no admite fijarlo al crear). Solo cambia el imputado si el redondeo del perfil cambió después de registrar ese parte.
- Un plan de solape se aplica en varios comandos: si uno falla a medias, se avisa de cuántos se guardaron y el día queda visible para revisarlo.

## Verificación

`npm run typecheck`, `npm run lint`, `npm test`, `npm run build:local`, `npm run ext:build`. Revisión visual con `tools/ui-smoke`. La migración se aplica con `npm run db:migrate` (nube) y sola al arrancar Docker (edición local).
