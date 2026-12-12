use clap::{Parser, Subcommand};
use tracing_subscriber::EnvFilter;

const DEFAULT_LOG: &str = "info";

#[derive(Parser)]
#[command(about = "Reads, keeps and serves the files of every office")]
struct Cli {
    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Subcommand)]
enum Command {
    /// Migrate the schema as its owner, grant the runtime role its rights, and exit
    Migrate,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt().json().with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(DEFAULT_LOG))).init();
    match Cli::parse().command {
        Some(Command::Migrate) => service::migrate().await,
        None => service::serve().await,
    }
}
