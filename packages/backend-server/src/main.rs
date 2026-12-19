pub mod embeddings;
pub mod server;

use crate::embeddings::model::EmbeddingModelMode;
use crate::server::LocalAIServer;
use std::io::Write;
use std::path::Path;
use std::str::FromStr;
use tracing::info;
use tracing::level_filters::LevelFilter;
use tracing_subscriber::EnvFilter;

#[derive(thiserror::Error, Debug)]
pub enum BackendError {
    #[error("IO error: {0}")]
    IOError(#[from] std::io::Error),
    #[error("Cxx exception: {0}")]
    CxxError(#[from] cxx::Exception),
    #[error("Serde json error: {0}")]
    SerdeJsonError(#[from] serde_json::Error),
    #[error("Mspc send error: {0}")]
    MspcSendError(#[from] std::sync::mpsc::SendError<crate::server::message::Message>),
    #[error("Mspc recv error: {0}")]
    MspcRecvError(#[from] std::sync::mpsc::RecvError),
    #[error("Generic error: {0}")]
    GenericError(String),
}

pub type BackendResult<T> = Result<T, BackendError>;

/// Stops the server when the app that started it is gone (killed, crashed, or quit without
/// stopping us). On Unix an orphaned process is re-parented, so a changed parent id means the
/// app has exited. Windows keeps the old behaviour.
#[cfg(unix)]
fn exit_when_parent_exits() {
    let parent = std::os::unix::process::parent_id();
    if parent <= 1 {
        return;
    }
    let spawned = std::thread::Builder::new()
        .name("parent-watch".into())
        .spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_secs(2));
            if std::os::unix::process::parent_id() != parent {
                // The app's end of stdout/stderr is gone too: a failed write must not panic.
                let _ = writeln!(std::io::stderr(), "parent process {parent} exited, shutting down");
                std::process::exit(0);
            }
        });
    if let Err(err) = spawned {
        let _ = writeln!(std::io::stderr(), "failed to start parent watch: {err:?}");
    }
}

#[cfg(not(unix))]
fn exit_when_parent_exits() {}

// TODO: handle kill signal gracefully
fn main() {
    tracing_subscriber::fmt()
        .compact()
        .with_target(false)
        .with_line_number(true)
        .with_thread_names(true)
        .with_env_filter(
            EnvFilter::builder()
                .with_default_directive(LevelFilter::INFO.into())
                .from_env_lossy(),
        )
        .try_init()
        .map_err(|err| eprintln!("failed to init tracing: {:?}", err))
        .ok();

    let args: Vec<String> = std::env::args().collect();
    if args.len() != 4 {
        eprintln!(
            "Usage: {} <root_path> <local_llm_mode> <embedding_model_mode>",
            args[0]
        );
        std::process::exit(1);
    }

    let root_path = Path::new(&args[1]);
    let socket_path = Path::join(root_path, "sffs-ai.sock");
    let index_path = Path::join(root_path, "index.usearch");
    let model_cache_dir = Path::join(root_path, "fastembed-cache");
    let local_llm_mode = match args[2].as_str() {
        "true" => true,
        "false" => false,
        _ => {
            eprintln!(
                "Bad local_llm_mode: {:#?}, only allowed 'true' or 'false'",
                args[2]
            );
            std::process::exit(1);
        }
    };
    let embedding_model_mode: EmbeddingModelMode = match EmbeddingModelMode::from_str(&args[3]) {
        Ok(mode) => mode,
        Err(e) => {
            eprintln!("Bad embedding_model_mode: {:#?}, error: {:#?}", args[3], e);
            std::process::exit(1);
        }
    };

    info!(
        "started with socket_path: {:#?}, local_llm_mode: {:#?}",
        socket_path, local_llm_mode
    );
    let server = LocalAIServer::new(
        &socket_path,
        &index_path,
        &model_cache_dir,
        local_llm_mode,
        embedding_model_mode,
    )
    .expect("failed to create new server");

    exit_when_parent_exits();

    // Machine-readable readiness contract consumed by the Electron manager.
    println!("NITOREL_BACKEND_READY_V1");
    std::io::stdout().flush().expect("failed to flush backend readiness");
    server.listen();
}
