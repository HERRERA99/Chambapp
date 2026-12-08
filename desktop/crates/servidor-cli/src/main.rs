//! `chambapp-servidor`: Chambapp escritorio sin ventana.
//!
//! Abre el directorio de datos (con su cerrojo de propietario único) y sirve la
//! web local en `127.0.0.1:<puerto>`. Sirve para CI, pruebas extremo a extremo y
//! entornos sin interfaz gráfica (por ejemplo WSL sin WSLg).

use std::path::PathBuf;
use std::sync::Arc;

use anyhow::{Context, Result, bail};
use chambapp_core::BaseDatos;
use chambapp_core::datos::DirectorioDatos;
use chambapp_core::reloj::{GeneradorAleatorio, RelojSistema};
use chambapp_server::config;
use chambapp_server::estaticos::{DirEstaticos, Estaticos};
use chambapp_server::{ConfigServidor, enlazar, servir};
use clap::Parser;
use tracing_subscriber::EnvFilter;

/// Servidor local de Chambapp (solo escucha en 127.0.0.1).
#[derive(Debug, Parser)]
#[command(name = "chambapp-servidor", version, about)]
struct Argumentos {
    /// Puerto de escucha. Por defecto, el de `config.toml` o 47800.
    #[arg(long, value_parser = clap::value_parser!(u16).range(1..))]
    puerto: Option<u16>,
    /// Directorio de datos. Por defecto, el de la app en el sistema.
    #[arg(long, value_name = "DIR", global = true)]
    datos: Option<PathBuf>,
    /// Carpeta con la web ya construida (`dist/`); para desarrollo.
    #[arg(long, value_name = "DIR")]
    dist: Option<PathBuf>,
    /// Herramientas solo para pruebas (feature `fixtures`).
    #[cfg(feature = "fixtures")]
    #[command(subcommand)]
    orden: Option<Orden>,
}

/// Subcomandos de pruebas. No existen en las builds que se distribuyen.
#[cfg(feature = "fixtures")]
#[derive(Debug, clap::Subcommand)]
enum Orden {
    /// Cargador de fixtures (formato de copia `chambapp-servidor-datos` v1).
    Fixture {
        #[command(subcommand)]
        accion: AccionFixture,
    },
}

#[cfg(feature = "fixtures")]
#[derive(Debug, clap::Subcommand)]
enum AccionFixture {
    /// Reemplaza los datos del directorio (`--datos`) por los de la copia. El directorio debe
    /// estar FUERA DE USO: se toma su cerrojo exclusivo y, si lo tiene otro proceso, falla.
    Cargar {
        /// Copia JSON (`chambapp_copia_exportar`).
        copia: PathBuf,
    },
}

fn fuente_estaticos(dist: Option<PathBuf>) -> Result<Arc<dyn Estaticos>> {
    if let Some(dist) = dist {
        if !dist.join("index.html").is_file() {
            bail!(
                "{} no contiene index.html (¿has construido la web?)",
                dist.display()
            );
        }
        return Ok(Arc::new(DirEstaticos::new(dist)));
    }
    #[cfg(feature = "incrustar")]
    {
        Ok(Arc::new(chambapp_server::estaticos::Incrustados))
    }
    #[cfg(not(feature = "incrustar"))]
    {
        bail!("este binario no lleva la web incrustada: indica --dist <carpeta>")
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();
    let args = Argumentos::parse();

    let directorios = config::directorios_app();
    let puerto = match args.puerto {
        Some(p) => p,
        None => config::puerto_configurado(
            directorios
                .as_ref()
                .map(directories::ProjectDirs::config_dir),
        )?
        .unwrap_or(chambapp_server::reglas::PUERTO_POR_DEFECTO),
    };
    let ruta_datos = match (args.datos, &directorios) {
        (Some(ruta), _) => ruta,
        (None, Some(d)) => d.data_dir().to_path_buf(),
        (None, None) => bail!("no se encuentra el directorio de datos: indica --datos <dir>"),
    };

    #[cfg(feature = "fixtures")]
    if let Some(Orden::Fixture {
        accion: AccionFixture::Cargar { copia },
    }) = &args.orden
    {
        let resumen = chambapp_core::fixture::cargar_fichero(&ruta_datos, copia)
            .context("no se pudo cargar el fixture")?;
        for (tabla, filas) in resumen {
            println!("{tabla}: {filas}");
        }
        return Ok(());
    }

    let estaticos = fuente_estaticos(args.dist)?;
    // El cerrojo se toma antes de abrir el puerto y se mantiene hasta salir.
    let datos = DirectorioDatos::abrir(&ruta_datos)?;
    tracing::info!("datos en {}", datos.ruta().display());
    if !datos.bajo_perfil_usuario() {
        tracing::warn!(
            "el directorio de datos está fuera de tu perfil: comprueba que solo tú tienes acceso"
        );
    }

    // Permisos ya comprobados arriba; ahora la base (migra con instantánea si hace falta).
    let nucleo = BaseDatos::abrir(&datos, Arc::new(RelojSistema), Arc::new(GeneradorAleatorio))
        .context("no se puede abrir la base de datos")?;
    let migracion = nucleo.migracion();
    if let Some(copia) = &migracion.instantanea {
        tracing::info!(
            "esquema migrado de v{} a v{}; instantánea previa en {}",
            migracion.desde,
            migracion.hasta,
            copia.display()
        );
    }
    let nucleo = Arc::new(nucleo);

    let listener = enlazar(puerto).await?;
    let apagado = async {
        if tokio::signal::ctrl_c().await.is_err() {
            // Sin señal disponible: no se apaga nunca por sí solo.
            std::future::pending::<()>().await;
        }
        tracing::info!("apagando");
    };
    servir(
        listener,
        ConfigServidor {
            puerto,
            estaticos,
            nucleo: Some(nucleo),
            emisor: chambapp_server::EmisorRecordatorios::default(),
        },
        apagado,
    )
    .await
    .context("el servidor se ha detenido con error")?;
    drop(datos);
    Ok(())
}
