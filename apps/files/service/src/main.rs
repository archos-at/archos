use service::allowance::Allowances;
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
use service::provider::Provider;
use service::runner::{self, Runner};
use service::spend::Booker;
use service::store::Store;
use service::tell::{Listener, News, Teller};
use service::understanding::{Limits, Understander};
use service::work::{Hands, Office};
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::{Notify, watch};
use tracing::{info, warn};

const LAST_TRACES_WITHIN: Duration = Duration::from_secs(10);

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt().json().init();
    let config = Config::from_env()?;
    let db = Db::connect(&config.database_url, config.db_connections).await?.patient(config.patience);
    let store = Store::s3(&config.bucket, config.max_bytes)?;
    let forms = Forms::new(Converters {
        office: config.office_converter,
        drawing: config.drawing_converter,
        token: config.token.clone(),
        at_once: config.converting_at_once,
    })?;
    let internal = |route: &str| config.web_app.as_ref().map(|web_app| web_app.join(route)).transpose();
    let (credentials, usage, allowance) =
        (internal("api/internal/llm-credential")?, internal("api/internal/usage")?, internal("api/internal/ingest-allowance")?);
    if usage.is_none() {
        warn!("FRONTEND_INTERNAL_URL is not set: model calls are not booked, no allowance is checked and every read uses the platform's key");
    }
    let office = match (credentials, allowance) {
        (Some(keys), Some(allowances)) => {
            Some(Office { keys: OfficeKeys::new(keys, config.token.clone())?, allowances: Allowances::new(allowances, config.token.clone())? })
        }
        _ => None,
    };
    let provider = Provider::new(config.calls_at_once)?.patient(config.patience);
    let (tracer, tracing) = config.tracing.map(Tracer::start).transpose()?.unzip();
    let wake = Arc::new(Notify::new());
    let listeners = [(Listener::WebApp, config.changes_to.clone()), (Listener::AgentHost, config.agent_changes_to.clone())];
    let heard: Vec<_> = listeners.iter().filter(|(_, url)| url.is_some()).map(|_| Arc::new(Notify::new())).collect();
    let news = News::to(&heard);
    let hands = Hands {
        db: db.clone(),
        store: store.clone(),
        embedder: Embedder::new(provider.clone(), config.embedding),
        index: Index::new(config.index)?,
        understander: Understander {
            asker: provider,
            models: config.models,
            limits: Limits { at_once: config.pages_at_once, slow_down: config.patience.waited(Limits::default().slow_down), ..Limits::default() },
        },
        tracer,
        forms: forms.clone(),
        office,
        breakers: Breakers::new(config.patience),
        news,
    };
    let (stopping, stop) = watch::channel(false);
    let runner = Runner { hands: hands.clone(), wake: Arc::clone(&wake), at_once: config.at_once, lease: config.lease, patience: config.patience };
    let mut running = vec![tokio::spawn(runner.run(stop.clone())), tokio::spawn(runner::erase(hands, stop.clone()))];
    if let Some(route) = usage {
        running.push(tokio::spawn(Booker { db: db.clone(), route, token: config.token.clone() }.run(stop.clone())));
    }
    let told = listeners.into_iter().filter_map(|(listener, url)| url.map(|url| (listener, url)));
    for ((listener, url), news) in told.zip(heard) {
        running.push(tokio::spawn(Teller { db: db.clone(), listener, url, token: config.token.clone(), news }.run(stop.clone())));
    }
    let signer = Signer::new(&config.bucket, &config.public_endpoint);
    let app = Arc::new(App {
        db,
        store,
        bucket: config.bucket.clone(),
        wake,
        callers: config.callers,
        max_bytes: config.max_bytes,
        forms,
        signer,
        opened: Opened::default(),
    });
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
    if let Some(tracing) = tracing
        && tokio::time::timeout(LAST_TRACES_WITHIN, tracing).await.is_err()
    {
        warn!("the last traces were not sent before the service stopped");
    }
    Ok(())
}
