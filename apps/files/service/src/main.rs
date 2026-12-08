use service::breaker::Breakers;
use service::config::Config;
use service::db::Db;
use service::embedding::Embedder;
use service::form::{Converters, Forms};
use service::http::{App, router};
use service::index::Index;
use service::key::OfficeKeys;
use service::link::Signer;
use service::observe::Tracer;
use service::picture::Opened;
use service::runner::{self, Runner};
use service::spend::Booker;
use service::store::Store;
use service::tell::Teller;
use service::understanding::model::Asker;
use service::understanding::{Limits, Understander};
use service::work::Hands;
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::{Notify, watch};
use tracing::{info, warn};

const SPARE_CONNECTIONS: u32 = 4;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt().json().init();
    let config = Config::from_env()?;
    let db = Db::connect(&config.database_url, config.at_once as u32 + SPARE_CONNECTIONS).await?;
    let store = Store::s3(&config.bucket, config.max_bytes)?;
    let forms = Forms::new(Converters { office: config.office_converter, drawing: config.drawing_converter, token: config.token.clone() })?;
    let internal = |route: &str| config.web_app.as_ref().map(|web_app| web_app.join(route)).transpose();
    let (credentials, usage) = (internal("api/internal/llm-credential")?, internal("api/internal/usage")?);
    if usage.is_none() {
        warn!("FRONTEND_INTERNAL_URL is not set: model calls are not booked and every read uses the platform's key");
    }
    let hands = Hands {
        db: db.clone(),
        store: store.clone(),
        embedder: Embedder::new(config.embedding)?,
        index: Index::new(config.index)?,
        understander: Understander { asker: Asker::new()?, models: config.models, limits: Limits::default() },
        tracer: config.tracing.map(Tracer::new).transpose()?,
        forms: forms.clone(),
        office: credentials.map(|route| OfficeKeys::new(route, config.token.clone())).transpose()?,
        breakers: Breakers::default(),
    };
    let (wake, news) = (Arc::new(Notify::new()), Arc::new(Notify::new()));
    let (stopping, stop) = watch::channel(false);
    let runner = Runner { hands: hands.clone(), wake: Arc::clone(&wake), news: Arc::clone(&news), at_once: config.at_once, lease: config.lease };
    let mut running = vec![tokio::spawn(runner.run(stop.clone())), tokio::spawn(runner::erase(hands, stop.clone()))];
    if let Some(route) = usage {
        running.push(tokio::spawn(Booker { db: db.clone(), route, token: config.token.clone() }.run(stop.clone())));
    }
    if let Some(listener) = config.changes_to {
        running.push(tokio::spawn(Teller { db: db.clone(), listener, token: config.token.clone(), news }.run(stop)));
    }
    let signer = Signer::new(&config.bucket, &config.public_endpoint);
    let app = Arc::new(App { db, store, wake, token: config.token, max_bytes: config.max_bytes, forms, signer, opened: Opened::default() });
    let listener = TcpListener::bind(config.listen).await?;
    info!(listen = %config.listen, "file service is up");
    let mut terminate = signal(SignalKind::terminate())?;
    let asked_to_stop = async move {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = terminate.recv() => {}
        }
        info!("asked to stop: no more work is claimed, and what is being read is given back");
        stopping.send_replace(true);
    };
    axum::serve(listener, router(app)).with_graceful_shutdown(asked_to_stop).await?;
    for task in running {
        task.await?;
    }
    Ok(())
}
