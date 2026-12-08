use service::config::Config;
use service::db::Db;
use service::embedding::Embedder;
use service::http::{App, router};
use service::index::Index;
use service::observe::Tracer;
use service::runner::{self, Runner};
use service::store::Store;
use service::tell::Teller;
use service::understanding::model::Asker;
use service::understanding::{Limits, Understander};
use service::work::Hands;
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::{Notify, watch};
use tracing::info;

const SPARE_CONNECTIONS: u32 = 4;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt().json().init();
    let config = Config::from_env()?;
    let db = Db::connect(&config.database_url, config.at_once as u32 + SPARE_CONNECTIONS).await?;
    let store = Store::s3(&config.bucket)?;
    let hands = Hands {
        db: db.clone(),
        store: store.clone(),
        embedder: Embedder::new(config.embedding)?,
        index: Index::new(config.index)?,
        understander: Understander { asker: Asker::new()?, models: config.models, limits: Limits::default() },
        tracer: config.tracing.map(Tracer::new).transpose()?,
    };
    let (wake, news) = (Arc::new(Notify::new()), Arc::new(Notify::new()));
    let (stopping, stop) = watch::channel(false);
    let runner = Runner { hands: hands.clone(), wake: Arc::clone(&wake), news: Arc::clone(&news), at_once: config.at_once, lease: config.lease };
    let mut running = vec![tokio::spawn(runner.run(stop.clone())), tokio::spawn(runner::erase(hands, stop.clone()))];
    if let Some(listener) = config.changes_to {
        running.push(tokio::spawn(Teller { db: db.clone(), listener, token: config.token.clone(), news }.run(stop)));
    }
    let app = Arc::new(App { db, store, wake, token: config.token, max_bytes: config.max_bytes });
    let listener = TcpListener::bind(config.listen).await?;
    info!(listen = %config.listen, "file service is up");
    let mut terminate = signal(SignalKind::terminate())?;
    let asked_to_stop = async move {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = terminate.recv() => {}
        }
    };
    axum::serve(listener, router(app)).with_graceful_shutdown(asked_to_stop).await?;
    stopping.send(true)?;
    for task in running {
        task.await?;
    }
    Ok(())
}
