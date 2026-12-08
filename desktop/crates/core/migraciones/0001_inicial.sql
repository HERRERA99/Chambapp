-- Chambapp escritorio: esquema SQLite inicial (PLAN-16, hito 2).
--
-- Traduce el estado final de la edición Docker (anexo PLAN-16-inventario.md, secciones 4-6).
-- Convenciones de tipos (anexo §4):
--   uuid         TEXT en minúsculas
--   timestamptz  INTEGER, microsegundos desde la época UTC (sin DEFAULT: los pone el `Reloj`)
--   date         TEXT 'AAAA-MM-DD'
--   bool         INTEGER 0/1
--   jsonb        TEXT con JSON válido
--   numeric      (solo en vistas) INTEGER en microsegundos; la capa REST lo emite como segundos
-- Los identificadores (`gen_random_uuid()`) tampoco llevan DEFAULT: los pone el `GeneradorId`.
--
-- Lo que SQLite no expresa NO está aquí y llega en hitos posteriores:
--   * CHECK con expresiones regulares (`~`) y `odoo_url_valida`: TODO(hito 3), validadores en Rust
--     (anexo §4, "CHECK con expresiones regulares"; tablas tareas, bovedas, notas, credenciales).
--   * EXCLUDE de solapes (partes_horas, fichajes, descansos): TODO(hito 3 y 4), comprobación en
--     Rust bajo el escritor único (anexo §4, "EXCLUDE USING gist").
--   * Triggers y funciones de validación (anexo §8): validar_fila, validar_arbol,
--     validar_configuracion, configuracion_inmutable, validar_dia_nuevo, validar_fichaje,
--     enlace_propio, notas_cifrado_obligatorio, versiones, sincronizar/limpiar_imputacion_odoo,
--     borrar_credenciales_proyecto: TODO(hito 3, 4 y 5), ganchos de los repositorios.

CREATE TABLE perfiles (
  id TEXT NOT NULL,
  nombre TEXT NOT NULL DEFAULT 'Usuario',
  zona_horaria TEXT NOT NULL DEFAULT 'Europe/Madrid',
  intervalo_redondeo_minutos INTEGER NOT NULL DEFAULT 15,
  modo_redondeo TEXT NOT NULL DEFAULT 'superior',
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  onboarding_completado INTEGER NOT NULL DEFAULT 0,
  preferencias TEXT NOT NULL DEFAULT '{}',
  CONSTRAINT perfiles_pkey PRIMARY KEY (id),
  CONSTRAINT perfiles_intervalo_redondeo_minutos_check CHECK (intervalo_redondeo_minutos IN (0, 5, 10, 15, 30, 60)),
  CONSTRAINT perfiles_modo_redondeo_check CHECK (modo_redondeo = 'superior'),
  CONSTRAINT perfiles_nombre_check CHECK (length(trim(nombre)) >= 1 AND length(trim(nombre)) <= 200),
  CONSTRAINT perfiles_preferencias_objeto CHECK (json_valid(preferencias) AND json_type(preferencias) = 'object'),
  CONSTRAINT perfiles_version_check CHECK (version > 0),
  CONSTRAINT perfiles_onboarding_bool CHECK (onboarding_completado IN (0, 1))
) STRICT;

CREATE TABLE configuraciones_semanales (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  minutos_semanales INTEGER NOT NULL,
  vigente_desde TEXT NOT NULL,
  creado_en INTEGER NOT NULL,
  CONSTRAINT configuraciones_semanales_pkey PRIMARY KEY (id),
  CONSTRAINT configuraciones_semanales_id_usuario_id_key UNIQUE (id, usuario_id),
  CONSTRAINT configuraciones_semanales_usuario_id_vigente_desde_key UNIQUE (usuario_id, vigente_desde),
  CONSTRAINT configuraciones_semanales_minutos_semanales_check CHECK (minutos_semanales > 0),
  CONSTRAINT configuraciones_semanales_vigente_desde_check CHECK (strftime('%w', vigente_desde) = '1'),
  CONSTRAINT configuraciones_semanales_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id)
) STRICT;
CREATE INDEX configuraciones_usuario_vigencia ON configuraciones_semanales (usuario_id, vigente_desde DESC);

CREATE TABLE dias_configuracion_semanal (
  configuracion_id TEXT NOT NULL,
  dia_semana INTEGER NOT NULL,
  minutos_objetivo INTEGER NOT NULL,
  CONSTRAINT dias_configuracion_semanal_pkey PRIMARY KEY (configuracion_id, dia_semana),
  CONSTRAINT dias_configuracion_semanal_dia_semana_check CHECK (dia_semana >= 1 AND dia_semana <= 7),
  CONSTRAINT dias_configuracion_semanal_minutos_objetivo_check CHECK (minutos_objetivo > 0),
  CONSTRAINT dias_configuracion_semanal_configuracion_id_fkey FOREIGN KEY (configuracion_id) REFERENCES configuraciones_semanales (id)
) STRICT;

CREATE TABLE jornadas (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  fecha TEXT NOT NULL,
  zona_horaria TEXT NOT NULL,
  configuracion_id TEXT,
  minutos_objetivo INTEGER NOT NULL DEFAULT 0,
  notas TEXT,
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT jornadas_pkey PRIMARY KEY (id),
  CONSTRAINT jornadas_id_usuario_id_key UNIQUE (id, usuario_id),
  CONSTRAINT jornadas_usuario_id_fecha_key UNIQUE (usuario_id, fecha),
  CONSTRAINT jornadas_minutos_objetivo_check CHECK (minutos_objetivo >= 0),
  CONSTRAINT jornadas_version_check CHECK (version > 0),
  CONSTRAINT jornadas_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id),
  CONSTRAINT jornadas_configuracion_id_usuario_id_fkey FOREIGN KEY (configuracion_id, usuario_id) REFERENCES configuraciones_semanales (id, usuario_id)
) STRICT;
CREATE INDEX jornadas_configuracion_usuario ON jornadas (configuracion_id, usuario_id);

CREATE TABLE proyectos (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  nombre TEXT NOT NULL,
  descripcion TEXT,
  archivado_en INTEGER,
  eliminado_en INTEGER,
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  cliente TEXT,
  presupuesto_minutos INTEGER,
  CONSTRAINT proyectos_pkey PRIMARY KEY (id),
  CONSTRAINT proyectos_id_usuario_id_key UNIQUE (id, usuario_id),
  CONSTRAINT proyectos_cliente_longitud CHECK (cliente IS NULL OR (length(trim(cliente)) >= 1 AND length(trim(cliente)) <= 200)),
  CONSTRAINT proyectos_nombre_check CHECK (length(trim(nombre)) >= 1 AND length(trim(nombre)) <= 200),
  CONSTRAINT proyectos_presupuesto_no_negativo CHECK (presupuesto_minutos >= 0),
  CONSTRAINT proyectos_version_check CHECK (version > 0),
  CONSTRAINT proyectos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id)
) STRICT;
CREATE INDEX proyectos_usuario ON proyectos (usuario_id);

CREATE TABLE tareas (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  proyecto_id TEXT NOT NULL,
  titulo TEXT NOT NULL,
  descripcion TEXT,
  estado TEXT NOT NULL DEFAULT 'pendiente',
  estimacion_minutos INTEGER,
  archivado_en INTEGER,
  eliminado_en INTEGER,
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  odoo_id TEXT,
  odoo_url TEXT,
  notas_temporales TEXT NOT NULL DEFAULT '[]',
  CONSTRAINT tareas_pkey PRIMARY KEY (id),
  CONSTRAINT tareas_id_usuario_id_key UNIQUE (id, usuario_id),
  CONSTRAINT tareas_estado_check CHECK (estado IN ('pendiente', 'en_curso', 'completada')),
  CONSTRAINT tareas_estimacion_minutos_check CHECK (estimacion_minutos >= 0),
  CONSTRAINT tareas_notas_temporales_formato CHECK (json_valid(notas_temporales) AND json_type(notas_temporales) = 'array' AND json_array_length(notas_temporales) <= 200),
  -- TODO(hito 3): tareas_odoo_id_formato (`^T[0-9]+$`, <= 64) y tareas_odoo_url_formato
  -- (odoo_url_valida) son validadores en Rust; aquí solo la longitud de odoo_id.
  CONSTRAINT tareas_odoo_id_formato CHECK (odoo_id IS NULL OR length(odoo_id) <= 64),
  CONSTRAINT tareas_titulo_check CHECK (length(trim(titulo)) >= 1 AND length(trim(titulo)) <= 300),
  CONSTRAINT tareas_version_check CHECK (version > 0),
  CONSTRAINT tareas_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id),
  CONSTRAINT tareas_proyecto_id_usuario_id_fkey FOREIGN KEY (proyecto_id, usuario_id) REFERENCES proyectos (id, usuario_id)
) STRICT;
CREATE INDEX tareas_proyecto_usuario ON tareas (proyecto_id, usuario_id);
CREATE INDEX tareas_usuario ON tareas (usuario_id);

CREATE TABLE imputaciones_odoo (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  tarea_id TEXT NOT NULL,
  jornada_id TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'manual',
  creado_en INTEGER NOT NULL,
  CONSTRAINT imputaciones_odoo_pkey PRIMARY KEY (id),
  CONSTRAINT imputaciones_odoo_id_usuario_id_tarea_id_jornada_id_key UNIQUE (id, usuario_id, tarea_id, jornada_id),
  CONSTRAINT imputaciones_odoo_estado_check CHECK (estado = 'manual'),
  CONSTRAINT imputaciones_odoo_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id),
  CONSTRAINT imputaciones_odoo_tarea_id_usuario_id_fkey FOREIGN KEY (tarea_id, usuario_id) REFERENCES tareas (id, usuario_id),
  CONSTRAINT imputaciones_odoo_jornada_id_usuario_id_fkey FOREIGN KEY (jornada_id, usuario_id) REFERENCES jornadas (id, usuario_id)
) STRICT;
CREATE INDEX imputaciones_odoo_tarea_usuario ON imputaciones_odoo (tarea_id, usuario_id);
CREATE INDEX imputaciones_odoo_usuario_jornada ON imputaciones_odoo (usuario_id, jornada_id);

CREATE TABLE partes_horas (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  jornada_id TEXT NOT NULL,
  tarea_id TEXT NOT NULL,
  inicio_en INTEGER NOT NULL,
  fin_en INTEGER,
  intervalo_redondeo_minutos INTEGER NOT NULL,
  modo_redondeo TEXT NOT NULL DEFAULT 'superior',
  descripcion TEXT,
  eliminado_en INTEGER,
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  imputado_en_odoo INTEGER NOT NULL DEFAULT 0,
  imputacion_odoo_id TEXT,
  CONSTRAINT partes_horas_pkey PRIMARY KEY (id),
  CONSTRAINT partes_horas_id_usuario_id_key UNIQUE (id, usuario_id),
  CONSTRAINT partes_horas_check CHECK (fin_en > inicio_en),
  CONSTRAINT partes_horas_imputado_coherente CHECK (imputado_en_odoo = (imputacion_odoo_id IS NOT NULL)),
  CONSTRAINT partes_horas_imputado_bool CHECK (imputado_en_odoo IN (0, 1)),
  CONSTRAINT partes_horas_intervalo_redondeo_minutos_check CHECK (intervalo_redondeo_minutos IN (0, 5, 10, 15, 30, 60)),
  CONSTRAINT partes_horas_modo_redondeo_check CHECK (modo_redondeo = 'superior'),
  CONSTRAINT partes_horas_version_check CHECK (version > 0),
  -- TODO(hito 3): partes_horas_usuario_id_tstzrange_excl (EXCLUDE de solapes) en Rust.
  CONSTRAINT partes_horas_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id),
  CONSTRAINT partes_horas_jornada_id_usuario_id_fkey FOREIGN KEY (jornada_id, usuario_id) REFERENCES jornadas (id, usuario_id),
  CONSTRAINT partes_horas_tarea_id_usuario_id_fkey FOREIGN KEY (tarea_id, usuario_id) REFERENCES tareas (id, usuario_id),
  CONSTRAINT partes_horas_imputacion_odoo_fk FOREIGN KEY (imputacion_odoo_id, usuario_id, tarea_id, jornada_id) REFERENCES imputaciones_odoo (id, usuario_id, tarea_id, jornada_id)
) STRICT;
CREATE INDEX partes_imputacion_odoo ON partes_horas (imputacion_odoo_id) WHERE imputacion_odoo_id IS NOT NULL;
CREATE INDEX partes_jornada_usuario ON partes_horas (jornada_id, usuario_id);
CREATE INDEX partes_tarea_usuario ON partes_horas (tarea_id, usuario_id);
CREATE INDEX partes_usuario_inicio ON partes_horas (usuario_id, inicio_en);
CREATE UNIQUE INDEX un_cronometro_por_usuario ON partes_horas (usuario_id) WHERE fin_en IS NULL AND eliminado_en IS NULL;

CREATE TABLE fichajes (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  jornada_id TEXT NOT NULL,
  inicio_en INTEGER NOT NULL,
  fin_en INTEGER,
  eliminado_en INTEGER,
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT fichajes_pkey PRIMARY KEY (id),
  CONSTRAINT fichajes_id_usuario_id_key UNIQUE (id, usuario_id),
  CONSTRAINT fichajes_intervalo_valido CHECK (fin_en > inicio_en),
  CONSTRAINT fichajes_version_check CHECK (version > 0),
  -- TODO(hito 4): fichajes_usuario_id_tstzrange_excl (EXCLUDE de solapes) en Rust.
  CONSTRAINT fichajes_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id),
  CONSTRAINT fichajes_jornada_id_usuario_id_fkey FOREIGN KEY (jornada_id, usuario_id) REFERENCES jornadas (id, usuario_id)
) STRICT;
CREATE INDEX fichajes_jornada_usuario ON fichajes (jornada_id, usuario_id);
CREATE INDEX fichajes_usuario_inicio ON fichajes (usuario_id, inicio_en);
CREATE UNIQUE INDEX un_fichaje_abierto_por_usuario ON fichajes (usuario_id) WHERE fin_en IS NULL AND eliminado_en IS NULL;

CREATE TABLE ausencias (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  titulo TEXT NOT NULL,
  tipo TEXT NOT NULL,
  inicio TEXT NOT NULL,
  fin TEXT NOT NULL,
  fuente TEXT NOT NULL DEFAULT 'manual',
  ambito TEXT,
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  minutos INTEGER,
  CONSTRAINT ausencias_pkey PRIMARY KEY (id),
  CONSTRAINT ausencias_usuario_id_ambito_inicio_key UNIQUE (usuario_id, ambito, inicio),
  CONSTRAINT ausencias_check CHECK (fin >= inicio),
  CONSTRAINT ausencias_check1 CHECK (fuente = 'manual' OR (tipo = 'festivo' AND inicio = fin AND ambito IS NOT NULL)),
  CONSTRAINT ausencias_fuente_check CHECK (fuente IN ('manual', 'nager')),
  CONSTRAINT ausencias_minutos_coherentes CHECK (
    (tipo = 'asuntos_propios' AND inicio = fin AND minutos IS NOT NULL AND minutos >= 1 AND minutos <= 1440)
    OR (tipo <> 'asuntos_propios' AND minutos IS NULL)),
  CONSTRAINT ausencias_tipo_check CHECK (tipo IN ('festivo', 'vacaciones', 'asuntos_propios')),
  CONSTRAINT ausencias_titulo_check CHECK (length(trim(titulo)) >= 1 AND length(trim(titulo)) <= 200),
  CONSTRAINT ausencias_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id) ON DELETE CASCADE
) STRICT;
CREATE INDEX ausencias_usuario_fechas ON ausencias (usuario_id, inicio, fin);

CREATE TABLE descansos (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  inicio_en INTEGER NOT NULL,
  fin_en INTEGER NOT NULL,
  nota TEXT,
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT descansos_pkey PRIMARY KEY (id),
  CONSTRAINT descansos_check CHECK (fin_en > inicio_en),
  CONSTRAINT descansos_check1 CHECK (fin_en - inicio_en <= 86400000000),
  CONSTRAINT descansos_nota_check CHECK (nota IS NULL OR length(nota) <= 200),
  CONSTRAINT descansos_version_check CHECK (version > 0),
  -- TODO(hito 4): descansos_sin_solape (EXCLUDE de solapes) en Rust.
  CONSTRAINT descansos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id) ON DELETE CASCADE
) STRICT;
CREATE INDEX descansos_usuario_inicio ON descansos (usuario_id, inicio_en);

CREATE TABLE bovedas (
  usuario_id TEXT NOT NULL,
  generacion TEXT NOT NULL,
  sal TEXT NOT NULL,
  iteraciones INTEGER NOT NULL,
  clave_envuelta TEXT NOT NULL,
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT bovedas_pkey PRIMARY KEY (usuario_id),
  -- hito 5: el formato (regex) de `sal` y `clave_envuelta` lo comprueba `repo::bovedas` en Rust; aquí solo la longitud.
  CONSTRAINT bovedas_clave_envuelta_check CHECK (length(clave_envuelta) <= 200),
  CONSTRAINT bovedas_iteraciones_check CHECK (iteraciones >= 100000 AND iteraciones <= 10000000),
  CONSTRAINT bovedas_version_check CHECK (version > 0),
  CONSTRAINT bovedas_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id) ON DELETE CASCADE
) STRICT;

CREATE TABLE notas (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  titulo TEXT NOT NULL,
  contenido_md TEXT NOT NULL DEFAULT '',
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  cifrado TEXT,
  boveda_generacion TEXT,
  CONSTRAINT notas_pkey PRIMARY KEY (id),
  CONSTRAINT notas_id_usuario_id_key UNIQUE (id, usuario_id),
  CONSTRAINT notas_contenido_md_check CHECK (length(CAST(contenido_md AS BLOB)) <= 1000000),
  -- hito 5: el formato (regex) de `cifrado` lo valida `repo::notas` en Rust; aquí el resto de la regla.
  CONSTRAINT notas_contenido_o_cifrado CHECK (
    (cifrado IS NULL AND boveda_generacion IS NULL AND length(trim(titulo)) >= 1 AND length(trim(titulo)) <= 200)
    OR (cifrado IS NOT NULL AND boveda_generacion IS NOT NULL AND titulo = '' AND contenido_md = ''
        AND length(CAST(cifrado AS BLOB)) <= 1400000)),
  CONSTRAINT notas_version_check CHECK (version > 0),
  CONSTRAINT notas_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id) ON DELETE CASCADE
) STRICT;
CREATE INDEX notas_usuario_actualizadas ON notas (usuario_id, actualizado_en DESC, id);

CREATE TABLE nota_proyectos (
  nota_id TEXT NOT NULL,
  proyecto_id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  CONSTRAINT nota_proyectos_pkey PRIMARY KEY (nota_id, usuario_id, proyecto_id),
  CONSTRAINT nota_proyectos_nota_id_usuario_id_fkey FOREIGN KEY (nota_id, usuario_id) REFERENCES notas (id, usuario_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX nota_proyectos_proyecto ON nota_proyectos (proyecto_id, usuario_id);
CREATE INDEX nota_proyectos_usuario ON nota_proyectos (usuario_id);

CREATE TABLE nota_tareas (
  nota_id TEXT NOT NULL,
  tarea_id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  CONSTRAINT nota_tareas_pkey PRIMARY KEY (nota_id, usuario_id, tarea_id),
  CONSTRAINT nota_tareas_nota_id_usuario_id_fkey FOREIGN KEY (nota_id, usuario_id) REFERENCES notas (id, usuario_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX nota_tareas_tarea ON nota_tareas (tarea_id, usuario_id);
CREATE INDEX nota_tareas_usuario ON nota_tareas (usuario_id);

CREATE TABLE credenciales (
  id TEXT NOT NULL,
  usuario_id TEXT NOT NULL,
  proyecto_id TEXT NOT NULL,
  boveda_generacion TEXT NOT NULL,
  cifrado TEXT NOT NULL,
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT credenciales_pkey PRIMARY KEY (id),
  CONSTRAINT credenciales_id_usuario_id_key UNIQUE (id, usuario_id),
  -- hito 5: el formato (regex) de `cifrado` lo valida `repo::credenciales` en Rust; aquí solo el tamaño.
  CONSTRAINT credenciales_cifrado_check CHECK (length(CAST(cifrado AS BLOB)) <= 262144),
  CONSTRAINT credenciales_version_check CHECK (version > 0),
  CONSTRAINT credenciales_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id) ON DELETE CASCADE
) STRICT;
CREATE INDEX credenciales_proyecto ON credenciales (proyecto_id, usuario_id);
CREATE INDEX credenciales_usuario ON credenciales (usuario_id, proyecto_id);

-- Instalación (chambapp_local.instalacion): una sola fila.
CREATE TABLE instalacion (
  unica INTEGER NOT NULL,
  id TEXT NOT NULL,
  generacion_datos TEXT NOT NULL,
  creado_en INTEGER NOT NULL,
  CONSTRAINT instalacion_pkey PRIMARY KEY (unica),
  CONSTRAINT instalacion_unica_check CHECK (unica = 1)
) STRICT;

-- chambapp_private.* -> prefijo `privado_` (no expuestas por REST).
CREATE TABLE privado_operaciones_cronometro (
  usuario_id TEXT NOT NULL,
  id TEXT NOT NULL,
  tipo TEXT NOT NULL,
  parametros TEXT NOT NULL,
  parte_id TEXT,
  resultado TEXT NOT NULL,
  creado_en INTEGER NOT NULL,
  CONSTRAINT operaciones_cronometro_pkey PRIMARY KEY (usuario_id, id),
  CONSTRAINT operaciones_cronometro_tipo_check CHECK (tipo IN ('iniciar', 'detener')),
  CONSTRAINT operaciones_cronometro_parametros_json CHECK (json_valid(parametros)),
  CONSTRAINT operaciones_cronometro_resultado_json CHECK (json_valid(resultado)),
  CONSTRAINT operaciones_cronometro_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id),
  CONSTRAINT operaciones_cronometro_parte_id_usuario_id_fkey FOREIGN KEY (parte_id, usuario_id) REFERENCES partes_horas (id, usuario_id)
) STRICT;
CREATE INDEX operaciones_parte_usuario ON privado_operaciones_cronometro (parte_id, usuario_id);

CREATE TABLE privado_operaciones_fichajes (
  usuario_id TEXT NOT NULL,
  fichaje_id TEXT NOT NULL,
  tipo TEXT NOT NULL,
  version_solicitada INTEGER NOT NULL,
  parametros TEXT NOT NULL,
  resultado TEXT NOT NULL,
  creado_en INTEGER NOT NULL,
  CONSTRAINT operaciones_fichajes_pkey PRIMARY KEY (usuario_id, fichaje_id, tipo, version_solicitada),
  CONSTRAINT operaciones_fichajes_tipo_check CHECK (tipo IN ('fichar_entrada', 'fichar_salida', 'crear_fichaje', 'editar_fichaje', 'eliminar_fichaje')),
  CONSTRAINT operaciones_fichajes_version_solicitada_check CHECK (version_solicitada >= 0),
  CONSTRAINT operaciones_fichajes_parametros_json CHECK (json_valid(parametros)),
  CONSTRAINT operaciones_fichajes_resultado_json CHECK (json_valid(resultado)),
  CONSTRAINT operaciones_fichajes_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id),
  CONSTRAINT operaciones_fichajes_fichaje_id_usuario_id_fkey FOREIGN KEY (fichaje_id, usuario_id) REFERENCES fichajes (id, usuario_id)
) STRICT;
CREATE INDEX operaciones_fichajes_fichaje_usuario ON privado_operaciones_fichajes (fichaje_id, usuario_id);

CREATE TABLE privado_traspasos (
  usuario_id TEXT NOT NULL,
  id TEXT NOT NULL,
  tipo TEXT NOT NULL,
  proyecto_id TEXT NOT NULL,
  parametros TEXT NOT NULL,
  resultado TEXT NOT NULL,
  creado_en INTEGER NOT NULL,
  CONSTRAINT traspasos_pkey PRIMARY KEY (usuario_id, id),
  CONSTRAINT traspasos_tipo_check CHECK (tipo IN ('importar_proyecto', 'purgar_proyecto')),
  CONSTRAINT traspasos_parametros_json CHECK (json_valid(parametros)),
  CONSTRAINT traspasos_resultado_json CHECK (json_valid(resultado)),
  CONSTRAINT traspasos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES perfiles (id)
) STRICT;

-- ---------------------------------------------------------------------------------------------
-- Vistas (anexo §6). Las columnas «numeric» de duración (`*_segundos`) guardan MICROSEGUNDOS
-- enteros (exactos); la capa REST las emite como segundos. `redondear_duracion_superior`
-- (ceil(d / (i*60)) * (i*60); 0 = sin redondeo; abierto = NULL) se porta en aritmética entera.
-- ---------------------------------------------------------------------------------------------

CREATE VIEW credenciales_detalle AS
SELECT c.id, c.usuario_id, c.proyecto_id, c.boveda_generacion, c.cifrado, c.creado_en, c.actualizado_en, c.version
FROM credenciales c
WHERE NOT EXISTS (
  SELECT 1 FROM proyectos p
  WHERE p.id = c.proyecto_id AND (p.usuario_id <> c.usuario_id OR p.eliminado_en IS NOT NULL));

CREATE VIEW fichajes_detalle AS
SELECT f.id, f.usuario_id, f.jornada_id, f.inicio_en, f.fin_en, f.eliminado_en, f.creado_en,
  f.actualizado_en, f.version, j.fecha, j.zona_horaria,
  (f.fin_en - f.inicio_en) AS duracion_segundos
FROM fichajes f JOIN jornadas j ON j.id = f.jornada_id
WHERE f.eliminado_en IS NULL;

CREATE VIEW notas_detalle AS
SELECT n.id, n.usuario_id, n.titulo, n.contenido_md, n.creado_en, n.actualizado_en, n.version,
  n.cifrado, n.boveda_generacion,
  (SELECT json_group_array(s.proyecto_id) FROM (
     SELECT np.proyecto_id FROM nota_proyectos np
     WHERE np.nota_id = n.id AND np.usuario_id = n.usuario_id
       AND NOT EXISTS (SELECT 1 FROM proyectos p
                       WHERE p.id = np.proyecto_id AND (p.usuario_id <> np.usuario_id OR p.eliminado_en IS NOT NULL))
     ORDER BY np.proyecto_id) s) AS proyecto_ids,
  (SELECT json_group_array(s.tarea_id) FROM (
     SELECT nt.tarea_id FROM nota_tareas nt
     WHERE nt.nota_id = n.id AND nt.usuario_id = n.usuario_id
       AND NOT EXISTS (SELECT 1 FROM tareas t JOIN proyectos p ON p.id = t.proyecto_id AND p.usuario_id = t.usuario_id
                       WHERE t.id = nt.tarea_id
                         AND (t.usuario_id <> nt.usuario_id OR t.eliminado_en IS NOT NULL OR p.eliminado_en IS NOT NULL))
     ORDER BY nt.tarea_id) s) AS tarea_ids
FROM notas n;

CREATE VIEW partes_detalle AS
SELECT h.id, h.usuario_id, h.jornada_id, h.tarea_id, h.inicio_en, h.fin_en,
  h.intervalo_redondeo_minutos, h.modo_redondeo, h.descripcion, h.eliminado_en, h.creado_en,
  h.actualizado_en, h.version, t.proyecto_id, j.fecha, j.zona_horaria,
  h.inicio_en AS inicio_imputado_en, h.fin_en AS fin_imputado_en,
  (h.fin_en - h.inicio_en) AS duracion_real_segundos,
  CASE
    WHEN h.fin_en IS NULL THEN NULL
    WHEN h.intervalo_redondeo_minutos = 0 THEN h.fin_en - h.inicio_en
    ELSE ((h.fin_en - h.inicio_en + h.intervalo_redondeo_minutos * 60000000 - 1)
          / (h.intervalo_redondeo_minutos * 60000000)) * (h.intervalo_redondeo_minutos * 60000000)
  END AS duracion_imputada_segundos,
  t.odoo_id, t.odoo_url, h.imputado_en_odoo, h.imputacion_odoo_id
FROM partes_horas h
JOIN tareas t ON t.id = h.tarea_id
JOIN jornadas j ON j.id = h.jornada_id
WHERE h.eliminado_en IS NULL AND t.eliminado_en IS NULL;

CREATE VIEW resumen_jornadas AS
WITH objetivo AS (
  SELECT j.id,
    MAX(0, CASE
      WHEN EXISTS (SELECT 1 FROM ausencias a
                   WHERE a.usuario_id = j.usuario_id AND a.tipo <> 'asuntos_propios'
                     AND j.fecha >= a.inicio AND j.fecha <= a.fin) THEN 0
      ELSE j.minutos_objetivo - COALESCE((SELECT SUM(a.minutos) FROM ausencias a
                   WHERE a.usuario_id = j.usuario_id AND a.tipo = 'asuntos_propios' AND a.inicio = j.fecha), 0)
    END) AS minutos
  FROM jornadas j)
SELECT j.id AS jornada_id, j.usuario_id, j.fecha, j.zona_horaria, o.minutos AS minutos_objetivo,
  COALESCE(SUM(d.duracion_real_segundos), 0) AS segundos_reales,
  COALESCE(SUM(d.duracion_imputada_segundos), 0) AS segundos_imputados,
  COALESCE(SUM(d.duracion_imputada_segundos), 0) - o.minutos * 60000000 AS saldo_segundos,
  COUNT(d.id) FILTER (WHERE d.fin_en IS NULL) AS partes_en_curso
FROM jornadas j
JOIN objetivo o ON o.id = j.id
LEFT JOIN partes_detalle d ON d.jornada_id = j.id
GROUP BY j.id, o.minutos;

CREATE VIEW resumen_tareas AS
SELECT t.id AS tarea_id, t.usuario_id, t.proyecto_id,
  COALESCE(SUM(d.duracion_real_segundos), 0) AS segundos_reales,
  COALESCE(SUM(d.duracion_imputada_segundos), 0) AS segundos_imputados
FROM tareas t LEFT JOIN partes_detalle d ON d.tarea_id = t.id
WHERE t.eliminado_en IS NULL
GROUP BY t.id;

CREATE VIEW resumen_proyectos AS
SELECT p.id AS proyecto_id, p.usuario_id,
  COALESCE(SUM(t.segundos_reales), 0) AS segundos_reales,
  COALESCE(SUM(t.segundos_imputados), 0) AS segundos_imputados
FROM proyectos p LEFT JOIN resumen_tareas t ON t.proyecto_id = p.id
WHERE p.eliminado_en IS NULL
GROUP BY p.id;

CREATE VIEW resumen_semanas AS
SELECT usuario_id,
  date(fecha, '-' || ((CAST(strftime('%w', fecha) AS INTEGER) + 6) % 7) || ' days') AS lunes,
  SUM(minutos_objetivo) AS minutos_objetivo,
  SUM(segundos_reales) AS segundos_reales,
  SUM(segundos_imputados) AS segundos_imputados,
  SUM(saldo_segundos) AS saldo_segundos
FROM resumen_jornadas
GROUP BY usuario_id, lunes;
