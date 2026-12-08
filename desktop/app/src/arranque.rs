//! Arranque de la app: datos, puerto, servidor en proceso, bandeja y ventana.
//!
//! Es el mismo código que `chambapp-servidor` (la librería `chambapp-server` y el núcleo), pero
//! dentro del proceso de la ventana y con diálogos en lugar de mensajes por consola.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use anyhow::{Context, Result};
use chambapp_core::BaseDatos;
use chambapp_core::datos::{DirectorioDatos, ErrorDatos};
use chambapp_core::reloj::{GeneradorAleatorio, RelojSistema};
use chambapp_server::config;
use chambapp_server::estaticos::Estaticos;
use chambapp_server::reglas::PUERTO_POR_DEFECTO;
use chambapp_server::{ConfigServidor, ErrorServidor, enlazar, servir};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::MessageDialogKind;
use tokio::sync::oneshot;

use crate::estado::{Estado, Rutas, bloquear};
use crate::{dialogos, menus, puerto, sonda, ventana};

/// Cada cuánto se refresca la bandeja y el estado de notificaciones.
const PERIODO: Duration = Duration::from_secs(30);

/// Lanza el arranque; cualquier fallo se muestra en un diálogo y termina la app.
pub async fn arrancar(app: AppHandle, registros: PathBuf) {
    match preparar(&app, registros).await {
        // `Ok(false)`: ya se ha pedido la salida.
        Ok(_) => {}
        Err(e) => {
            tracing::error!("no se puede arrancar: {e:#}");
            dialogos::mensaje(
                &app,
                "Chambapp no puede arrancar",
                &format!("{e:#}"),
                MessageDialogKind::Error,
            )
            .await;
            app.exit(1);
        }
    }
}

/// Web que sirve el servidor: la incrustada; sin ella (compilación de desarrollo), la carpeta
/// de `CHAMBAPP_DIST`. El `Result` solo se usa sin `incrustar`.
#[cfg_attr(feature = "incrustar", allow(clippy::unnecessary_wraps))]
fn fuente_estaticos() -> Result<Arc<dyn Estaticos>> {
    #[cfg(feature = "incrustar")]
    {
        Ok(Arc::new(chambapp_server::estaticos::Incrustados))
    }
    #[cfg(not(feature = "incrustar"))]
    {
        let Some(dist) = std::env::var_os("CHAMBAPP_DIST").map(PathBuf::from) else {
            anyhow::bail!(
                "esta compilación no lleva la web incrustada. Para desarrollo define \
                 CHAMBAPP_DIST con la carpeta dist/ (node tools/build-local-web.mjs)."
            );
        };
        if !dist.join("index.html").is_file() {
            anyhow::bail!("{} no contiene index.html", dist.display());
        }
        Ok(Arc::new(chambapp_server::estaticos::DirEstaticos::new(
            dist,
        )))
    }
}

/// `Ok(false)`: se ha pedido la salida (sin error).
async fn preparar(app: &AppHandle, dir_registros: PathBuf) -> Result<bool> {
    let estado = app.state::<Estado>();
    let directorios = config::directorios_app();
    let dir_config = directorios.as_ref().map(|d| d.config_dir().to_path_buf());
    let ruta_datos = directorios
        .as_ref()
        .map(|d| d.data_dir().to_path_buf())
        .context("no se encuentra el directorio de datos de la app")?;
    let configurado = config::puerto_configurado(dir_config.as_deref())?;
    let mut puerto = configurado.unwrap_or(PUERTO_POR_DEFECTO);
    let estaticos = fuente_estaticos()?;

    // Un solo proceso por directorio de datos. Si otra Chambapp ya está abierta, el plugin de
    // instancia única la habrá enfocado antes; aquí llega quien tiene los datos sin ser la app
    // (por ejemplo `chambapp-servidor`).
    let datos = match DirectorioDatos::abrir(&ruta_datos) {
        Ok(d) => d,
        Err(ErrorDatos::YaAbierto { ruta }) => {
            tracing::warn!("los datos ya están abiertos: {}", ruta.display());
            ventana::traer_al_frente(app);
            dialogos::mensaje(
                app,
                "Chambapp ya está abierto",
                &format!(
                    "Chambapp ya está abierto con estos datos ({}).\n\nUsa la ventana que ya está \
                     abierta. Si lo tiene abierto otro programa (por ejemplo chambapp-servidor), \
                     ciérralo antes de abrir la app.",
                    ruta.display()
                ),
                MessageDialogKind::Info,
            )
            .await;
            app.exit(0);
            return Ok(false);
        }
        Err(e) => return Err(e).context("no se puede abrir el directorio de datos"),
    };
    tracing::info!("datos en {}", datos.ruta().display());
    if !datos.bajo_perfil_usuario() {
        tracing::warn!("el directorio de datos está fuera de tu perfil: comprueba los permisos");
    }
    let nucleo = BaseDatos::abrir(&datos, Arc::new(RelojSistema), Arc::new(GeneradorAleatorio))
        .context("no se puede abrir la base de datos")?;
    if let Some(copia) = &nucleo.migracion().instantanea {
        tracing::info!("esquema migrado; instantánea previa en {}", copia.display());
    }
    let nucleo = Arc::new(nucleo);

    // Puerto: si está ocupado, ¿otra instalación de Chambapp o cualquier otra cosa?
    let listener = loop {
        match enlazar(puerto).await {
            Ok(l) => break l,
            Err(ErrorServidor::Enlazar { fuente, .. }) => {
                tracing::warn!("el puerto {puerto} no está disponible: {fuente}");
                let otra = sonda::es_otra_instalacion(puerto).await;
                let motivo = if otra {
                    format!(
                        "Ya hay otra instalación de Chambapp respondiendo en el puerto {puerto} \
                         (probablemente la edición Docker: docker compose down la detiene). \
                         Puedes detenerla y volver a abrir Chambapp, o elegir otro puerto aquí."
                    )
                } else {
                    format!(
                        "Otro programa usa el puerto {puerto} ({fuente}). Elige otro puerto \
                         para Chambapp."
                    )
                };
                if otra {
                    let seguir = dialogos::preguntar(
                        app,
                        "Chambapp: el puerto está ocupado por otra instalación",
                        &motivo,
                        "Elegir otro puerto",
                        "Salir",
                    )
                    .await;
                    if !seguir {
                        app.exit(0);
                        return Ok(false);
                    }
                }
                let Some(nuevo) = puerto::pedir(app, puerto, &motivo).await else {
                    app.exit(0);
                    return Ok(false);
                };
                puerto = nuevo;
            }
            Err(e) => return Err(e.into()),
        }
    };
    if puerto != configurado.unwrap_or(PUERTO_POR_DEFECTO) {
        persistir_puerto(dir_config.as_deref(), puerto);
    }

    // Servidor en proceso.
    let (tx_apagado, rx_apagado) = oneshot::channel::<()>();
    let servidor = servir(
        listener,
        ConfigServidor {
            puerto,
            estaticos: estaticos.clone(),
            nucleo: Some(nucleo.clone()),
            emisor: estado.emisor.clone(),
        },
        async move {
            let _ = rx_apagado.await;
        },
    );
    let app_servidor = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = servidor.await {
            tracing::error!("el servidor se ha detenido con error: {e}");
            dialogos::mensaje(
                &app_servidor,
                "Chambapp: el servidor se ha detenido",
                &e.to_string(),
                MessageDialogKind::Error,
            )
            .await;
            app_servidor.exit(1);
        }
    });

    estado.puerto.store(puerto, Ordering::SeqCst);
    *bloquear(&estado.estaticos) = Some(estaticos);
    *bloquear(&estado.nucleo) = Some(nucleo);
    *bloquear(&estado.cerrojo) = Some(datos);
    *bloquear(&estado.apagado) = Some(tx_apagado);
    *bloquear(&estado.rutas) = Some(Rutas {
        datos: ruta_datos,
        registros: dir_registros,
    });

    let bandeja = menus::crear_bandeja(app);
    let oculta = bandeja && std::env::args().any(|a| a == ventana::ARG_EN_BANDEJA);
    ventana::crear_principal(app, puerto, oculta).context("no se puede crear la ventana")?;
    ventana::actualizar_emisor(app);

    let app_periodica = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            menus::actualizar_tarea(&app_periodica).await;
            ventana::actualizar_emisor(&app_periodica);
            tokio::time::sleep(PERIODO).await;
        }
    });
    Ok(true)
}

/// Guarda el puerto elegido en `config.toml` para los próximos arranques.
fn persistir_puerto(dir_config: Option<&Path>, puerto: u16) {
    let Some(dir) = dir_config else {
        return;
    };
    match config::guardar_puerto(dir, puerto) {
        Ok(()) => tracing::info!("puerto {puerto} guardado en {}", dir.display()),
        Err(e) => tracing::warn!("no se puede guardar el puerto en config.toml: {e:#}"),
    }
}
