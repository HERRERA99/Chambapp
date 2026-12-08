# Cobertura de conformidad

Generado por `node tools/conformance/cobertura.mjs` a partir de `capturas/` y `inventario.mjs`. No editar a mano.

Escenarios capturados: 25; peticiones: 640.

## 1. Consultas REST (inventario §1.1-§1.3)

| Consulta | Origen | Tabla | Escenarios |
| --- | --- | --- | --- |
| app/perfiles-single | app | perfiles | a01, a02 |
| app/proyectos | app | proyectos | a01, a02 |
| app/tareas | app | tareas | a01, a02, a05 |
| app/partes_detalle | app | partes_detalle | a01, a05 |
| app/configuraciones_semanales | app | configuraciones_semanales | a01 |
| app/dias_configuracion_semanal | app | dias_configuracion_semanal | a01 |
| app/jornadas | app | jornadas | a01 |
| app/fichajes_detalle | app | fichajes_detalle | a01 |
| app/ausencias | app | ausencias | a01 |
| app/notas_detalle | app | notas_detalle | a01 |
| app/descansos | app | descansos | a01 |
| app/bovedas-maybeSingle | app | bovedas | a01, a02 |
| app/notas_detalle-maybeSingle | app | notas_detalle | a01 |
| app/credenciales_detalle | app | credenciales_detalle | a01, a02 |
| app/credenciales-maybeSingle | app | credenciales | a01, a02 |
| ext/perfiles-preferencias | extension | perfiles | a01, a02 |
| ext/proyectos | extension | proyectos | a02 |
| ext/tareas | extension | tareas | a02 |
| ext/partes_detalle-in | extension | partes_detalle | a02 |
| ext/tarea-maybeSingle | extension | tareas | a02 |
| ext/proyecto-maybeSingle | extension | proyectos | a02 |
| ext/fichajes-abiertos | extension | fichajes | a02 |
| ext/perfiles-zona | extension | perfiles | a01, a02 |
| ext/fichajes-rango | extension | fichajes | a02 |
| ext/recordatorios-perfiles | extension | perfiles | a01, a02 |
| ext/recordatorios-tareas | extension | tareas | a01, a02, a05 |
| ext/recordatorios-partes_detalle | extension | partes_detalle | a02 |
| ext/recordatorios-configuraciones_semanales | extension | configuraciones_semanales | a01, a02, c02 |
| ext/recordatorios-dias_configuracion_semanal | extension | dias_configuracion_semanal | a01, a02 |
| ext/recordatorios-jornadas | extension | jornadas | a02 |
| ext/recordatorios-fichajes_detalle | extension | fichajes_detalle | a02 |
| ext/recordatorios-ausencias | extension | ausencias | a01, a02, c04, e04, f02 |
| ext/recordatorios-descansos | extension | descansos | a01, a02 |
| ext/bovedas | extension | bovedas | a01, a02 |
| ext/credenciales_detalle | extension | credenciales_detalle | a01, a02 |
| mcp/perfiles | mcp | perfiles | a03 |
| mcp/proyectos | mcp | proyectos | a03 |
| mcp/tareas | mcp | tareas | a03, a05 |
| mcp/partes_detalle | mcp | partes_detalle | a03, a05 |
| mcp/configuraciones_semanales | mcp | configuraciones_semanales | a03 |
| mcp/dias_configuracion_semanal | mcp | dias_configuracion_semanal | a03 |
| mcp/jornadas | mcp | jornadas | a03 |
| mcp/fichajes_detalle | mcp | fichajes_detalle | a03 |
| mcp/ausencias | mcp | ausencias | a03 |
| mcp/descansos | mcp | descansos | a03 |

| RPC suelta | Escenarios |
| --- | --- |
| chambapp_copia_estado | a02, a03, c05, e01, e02, e03, e05 |
| chambapp_copia_exportar | c05, d05, e01, e02, e03 |
| chambapp_copia_importar | e01, e02 |

## 2. Acciones de CommandAction (37)

| Acción | Escenarios con respuesta 2xx |
| --- | --- |
| guardar_nota | c04, d04, e01 |
| eliminar_nota | c04 |
| crear_boveda | c04, e01 |
| cambiar_clave | c04 |
| restablecer_boveda | c04 |
| guardar_credencial | c04, d04, e01 |
| eliminar_credencial | c04 |
| guardar_ausencia | c04 |
| eliminar_ausencia | c04 |
| sincronizar_festivos | c04 |
| editar_perfil | c01 |
| crear_proyecto | c01, c05 |
| editar_proyecto | c01 |
| crear_tarea | c01 |
| editar_tarea | c01 |
| crear_configuracion_semanal | c02 |
| generar_semana | c02 |
| editar_jornada | c02 |
| crear_parte | c02 |
| editar_parte | c02, d02 |
| imputar_partes | c03 |
| deshacer_imputacion | c03 |
| eliminar_proyecto | c01 |
| eliminar_tarea | c01 |
| eliminar_parte | c02 |
| fichar_entrada | c03, d01 |
| fichar_salida | c03 |
| crear_fichaje | c03 |
| editar_fichaje | c03 |
| eliminar_fichaje | c03 |
| iniciar | c02, d01, d02 |
| detener | c02, d01 |
| consultar_operacion | c02, d02 |
| consultar_cronometro | a03, c02, c05 |
| guardar_descanso | c04 |
| eliminar_descanso | c04 |
| guardar_notas_tarea | c04 |

## 3. Códigos de error (inventario §2) y su clasificación

- **HTTP**: alcanzable con peticiones normales a la pila Docker.
- **fixture**: necesita datos sembrados por SQL.
- **inalcanzable**: no se puede provocar por HTTP en la edición local; lleva la razón.

| Código | Clase | Escenarios / razón |
| --- | --- | --- |
| ACCION_NO_ADMITIDA | HTTP | d01, d03, d04, d06 |
| Ausencia no disponible | HTTP | d03 |
| BOVEDA_CAMBIADA | HTTP | d03, d04 |
| BOVEDA_DATOS_INVALIDOS | HTTP | d04 |
| BOVEDA_EXISTENTE | HTTP | d04 |
| CONFIGURACION_SEMANAL_REQUERIDA | HTTP | d01 |
| CONFIGURACION_YA_UTILIZADA | inalcanzable | Disparador de tabla: solo salta con un INSERT/UPDATE directo en la tabla, y el rol web no tiene esos permisos (REST devuelve 42501) y las funciones validan antes. |
| CONFIRMACION_CASCADA_REQUERIDA | HTTP | d01 |
| CONFIRMACION_REQUERIDA | HTTP | d04 |
| CONFIRMAR_CAMBIO_ZONA | HTTP | d02 |
| CONFLICTO_VERSION | HTTP | d01, d02, d03, d04 |
| COPIA_INVALIDA | HTTP | e02, e03 |
| CREAR_NUEVA_VERSION_SEMANAL | inalcanzable | Disparador de tabla: solo salta con un INSERT/UPDATE directo en la tabla, y el rol web no tiene esos permisos (REST devuelve 42501) y las funciones validan antes. |
| CREDENCIAL_DATOS_INVALIDOS | HTTP | d04 |
| CREDENCIAL_DEMASIADO_GRANDE | HTTP | d04 |
| CREDENCIAL_ID_REUTILIZADO | HTTP | d04 |
| CREDENCIAL_NO_DISPONIBLE | HTTP | d04 |
| CRONOMETRO_ACTIVO | HTTP | c02, d01 (Respuesta 200 con {ok:false, codigo}.) |
| DATOS_INVALIDOS | HTTP | d01, d03 |
| DESCANSO_DEMASIADO_LARGO | HTTP | d03 |
| DESCANSO_NO_DISPONIBLE | HTTP | d03 |
| DESCANSOS_SOLAPADOS | HTTP | d03 |
| DETENER_O_DESCARTAR_ACTIVO | HTTP | d01, d06 |
| DIAS_INVALIDOS | HTTP | d01 |
| ENLACE_AJENO | inalcanzable | Disparador de enlaces; su cara HTTP es COPIA_INVALIDA "enlace ajeno" (fixture e03). |
| ENTRADA_REQUERIDA | HTTP | d01, d02 |
| FECHA_INICIO_INVALIDA | HTTP | d03 |
| FICHAJE_ID_REQUERIDO | HTTP | d01 |
| FICHAJE_ID_REUTILIZADO | HTTP | d01 |
| FICHAJE_NO_DISPONIBLE | HTTP | d01 |
| GENERACION_CAMBIADA | HTTP | c05, e01, e02, e04 |
| HIJOS_ACTIVOS_EN_PADRE_ELIMINADO_O_ARCHIVADO | HTTP | d01 |
| HISTORIAL_JORNADA_INMUTABLE | inalcanzable | Disparador de tabla: solo salta con un INSERT/UPDATE directo en la tabla, y el rol web no tiene esos permisos (REST devuelve 42501) y las funciones validan antes. |
| IDENTIDAD_INMUTABLE | inalcanzable | Disparador de tabla: solo salta con un INSERT/UPDATE directo en la tabla, y el rol web no tiene esos permisos (REST devuelve 42501) y las funciones validan antes. |
| IMPUTACION_DATOS_INVALIDOS | HTTP | d03 |
| IMPUTACION_NO_DISPONIBLE | HTTP | d03 |
| IMPUTACION_ODOO_INVALIDA | HTTP | d01 |
| INTERVALO_COMPLETO_REQUERIDO | HTTP | d01 |
| INTERVALO_REAL_FUTURO | HTTP | d01, d02 |
| JORNADA_NO_DISPONIBLE | HTTP | d01 |
| LUNES_REQUERIDO | HTTP | d01 |
| MINUTOS_REQUERIDOS | HTTP | d03 |
| NO_REABRIR_PARTE | HTTP | d01 |
| NOTA_DATOS_INVALIDOS | HTTP | d03 |
| NOTA_DEBE_CIFRARSE | HTTP | d04, e01 |
| NOTA_DEMASIADO_GRANDE | HTTP | d03, d04 |
| NOTA_DEMASIADOS_VINCULOS | HTTP | d03 |
| NOTA_ID_REUTILIZADO | HTTP | d03, d04 |
| NOTA_NO_DISPONIBLE | HTTP | d03 |
| OPERACION_ID_REQUERIDO | HTTP | d01 |
| OPERACION_ID_REUTILIZADO | HTTP | d01, d03 |
| PARTE_ELIMINADO | HTTP | d01 (Respuesta 200 con {ok:false, codigo}.) |
| PARTE_EN_CURSO | HTTP | d03 |
| PARTE_NO_DISPONIBLE | HTTP | d01, d03 |
| PARTE_YA_IMPUTADO | HTTP | d03 |
| PARTES_DE_DISTINTO_GRUPO | HTTP | d03, d06 |
| PERFIL_NO_DISPONIBLE | fixture | d05 Hay que borrar el perfil por SQL (la API no lo borra): escenario d05. |
| PROYECTO_NO_DISPONIBLE | HTTP | d01, d03, d04, d06 |
| REDONDEO_INVALIDO | inalcanzable | Defensivo: los CHECK de perfiles/partes_horas aceptan exactamente los mismos intervalos que la función y rechazan antes duraciones negativas. |
| REGISTRO_ELIMINADO | inalcanzable | Disparador de tabla: solo salta con un INSERT/UPDATE directo en la tabla, y el rol web no tiene esos permisos (REST devuelve 42501) y las funciones validan antes. |
| REPARTO_SEMANAL_INVALIDO | HTTP | d01 |
| SESION_REQUERIDA | inalcanzable | El shim de autenticación (docker/db/shim) hace que auth.uid() devuelva siempre el usuario fijo; nunca es nulo. |
| TAREA_NO_DISPONIBLE | HTTP | d01, d02, d03 |
| TOTAL_SEMANAL_INVALIDO | HTTP | d01 |
| TRASPASO_DATOS_INVALIDOS | HTTP | d06 (D10: no se porta a Rust, se captura la diferencia.) |
| TRASPASO_ID_EXISTENTE | HTTP | d06 (D10: no se porta a Rust.) |
| TRASPASO_ID_REUTILIZADO | HTTP | d06 (D10: no se porta a Rust.) |
| ZONA_HORARIA_INVALIDA | HTTP | d01 |
| ZONA_HORARIA_REQUERIDA | HTTP | d01, d02 |

### Razones de COPIA_INVALIDA (`details`)

| Razón | Escenarios |
| --- | --- |
| peticion | e02 |
| formato | e02 |
| tabla desconocida | e02 |
| falta la tabla | e02 |
| fila de | e02 |
| perfil ajeno | e02 |
| fila ajena en | e02 |
| <tabla>: <error de inserción> | e02 |
| referencia rota | e02 |
| perfil | e02 |
| zona horaria | e02 |
| reparto semanal | e02 |
| hijos activos de un padre borrado | e02 |
| intervalo futuro | e02 |
| generacion de la boveda | e02 |
| enlace ajeno | e03 |

### Códigos SQLSTATE / PostgREST y estado HTTP (inventario §3)

| Código | Estado | Clase | Escenarios / razón |
| --- | --- | --- | --- |
| P0001 | 400 | HTTP | d01, d02, d03, d04, d06, e01, e02, e03 |
| 42501 | 401 | HTTP | a04, d05, e04 |
| PT409 | 409 | HTTP | c05, e01, e02, e04 |
| 23P01 | 400 | HTTP | c03, d01 |
| 23505 | 409 | HTTP | d01, e04 |
| 23514 | 400 | HTTP | d01, d03, e04 |
| PGRST100 | 400 | HTTP | a04 |
| PGRST116 | 406 | HTTP | a04 |
| PGRST205 | 404 | HTTP | a04 |
| PGRST202 | 404 | HTTP | a04, c05, d01 |
| 23503 | 409 | inalcanzable | El rol web no puede escribir en las tablas (42501) y la importación convierte la FK rota en COPIA_INVALIDA "referencia rota". |

Otros códigos devueltos por PostgREST/Postgres y capturados (no listados en §3):

| Código | Estados vistos | Escenarios |
| --- | --- | --- |
| 22003 | 400 | d01 |
| 22007 | 400 | d01 |
| 22008 | 400 | d03 |
| 22P02 | 400 | a04, d01 |
| 42703 | 400 | a04 |
| 55000 | 500 | e04 |
| PGRST101 | 405 | a04 |
| PGRST102 | 400 | a04 |
| PGRST126 | 404 | a04 |

### Restricciones únicas parciales

| Restricción | Clase | Razón |
| --- | --- | --- |
| un_cronometro_por_usuario | inalcanzable | operar devuelve CRONOMETRO_ACTIVO / DETENER_O_DESCARTAR_ACTIVO antes de insertar un segundo cronómetro. |
| un_fichaje_abierto_por_usuario | inalcanzable | La restricción de exclusión por solape (23P01) salta antes que el índice único. |

## 4. Herramientas MCP (41)

`tools/list`: b01, f01

| Herramienta | Escenarios con llamada correcta |
| --- | --- |
| estado_actual | f01 |
| resumen_dia | f01 |
| resumen_semana | f01 |
| cuadrar_dia | f01 |
| preparar_envio_semana | f01 |
| resumen_para_standup | f01 |
| listar_proyectos | f01 |
| listar_tareas | f01 |
| ver_tarea | f01, f02 |
| listar_partes | f01, f02 |
| listar_fichajes | f01 |
| listar_descansos | f01, f02 |
| listar_calendario | f01 |
| ver_ajustes | f01 |
| iniciar_cronometro | f02 |
| detener_cronometro | f02 |
| crear_parte | f02 |
| editar_parte | f02 |
| eliminar_parte | f02 |
| marcar_imputado_odoo | f02 |
| deshacer_imputacion_odoo | f02 |
| fichar_entrada | f02 |
| fichar_salida | f02 |
| crear_fichaje | f02 |
| editar_fichaje | f02 |
| eliminar_fichaje | f02 |
| crear_descanso | f02 |
| editar_descanso | f02 |
| eliminar_descanso | f02 |
| crear_proyecto | f02 |
| editar_proyecto | f02 |
| eliminar_proyecto | f02 |
| crear_tarea | f02 |
| editar_tarea | f02 |
| eliminar_tarea | f02 |
| nota_temporal | f02 |
| guardar_ausencia | f02 |
| eliminar_ausencia | f02 |
| editar_jornada | f02 |
| configurar_jornada_semanal | f02 |
| editar_perfil | f02 |

## Huecos

Ninguno.
