use crate::api::health::Heartbeat;
use crate::api::{App, router};
use crate::config::{Config, Migration};
use crate::observe::Tracer;
use crate::observe::meters;
use crate::outside::changes::{Listener, News, Teller};
use crate::outside::embedding::Embedder;
use crate::outside::guard::allowance::Allowances;
use crate::outside::guard::breaker::Breakers;
use crate::outside::guard::spend::Booker;
use crate::outside::index::Index;
use crate::outside::office_key::OfficeKeys;
use crate::outside::provider::Provider;
use crate::read::attempt::{Hands, Office};
use crate::read::form::{Converters, Forms};
use crate::read::picture::Opened;
use crate::read::queue::Runner;
use crate::read::recut::Sweep;
use crate::read::understanding::{Limits, Understander};
use crate::storage::db::Db;
use crate::storage::erase;
use crate::storage::link::Signer;
use crate::storage::store::Store;
use futures::FutureExt;
use memory::{Budget, Cgroup, Pressure, Room};
use std::future::IntoFuture;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::{Notify, watch};
use tokio::task::{JoinError, JoinSet};
use tracing::{error, info, warn};

const LAST_TRACES_WITHIN: Duration = Duration::from_secs(10);
const DRAINED_WITHIN: Duration = Duration::from_secs(40);

enum Ended {
    Asked,
    Loop(Result<&'static str, JoinError>),
    Server(Result<std::io::Result<()>, JoinError>),
}

pub async fn migrate() -> Result<(), Box<dyn std::error::Error>> {
    let migration = Migration::from_env()?;
    Db::migrate(migration.database_url.exposed(), migration.runtime_role.as_deref()).await?;
    info!(granted_to = migration.runtime_role.as_deref(), "the schema is migrated");
    Ok(())
}

pub async fn serve() -> Result<(), Box<dyn std::error::Error>> {
    let meters = meters::install()?;
    let config = Config::from_env()?;
    let db = if config.migrates_at_start {
        Db::connect(config.database_url.exposed(), config.db_connections).await?
    } else {
        Db::reach(config.database_url.exposed(), config.db_connections).await?
    }
    .patient(config.patience);
    let store = Store::s3(&config.bucket, config.max_bytes)?;
    let forms = Forms::new(Converters {
        office: config.office_converter,
        drawing: config.drawing_converter,
        token: config.callback_token.clone(),
        at_once: config.converting_at_once,
    })?;
    let internal = |route: &str| config.web_app.as_ref().map(|web_app| web_app.join(route)).transpose();
    let (credentials, usage, allowance) =
        (internal("api/internal/llm-credential")?, internal("api/internal/usage")?, internal("api/internal/ingest-allowance")?);
    if usage.is_none() {
        warn!("FRONTEND_INTERNAL_URL is not set: model calls are not booked, no allowance is checked and every read uses the platform's key");
    }
    let office = match (credentials, allowance) {
        (Some(keys), Some(allowances)) => Some(Office {
            keys: OfficeKeys::new(keys, config.callback_token.clone(), config.office_reach)?,
            allowances: Allowances::new(allowances, config.callback_token.clone())?,
        }),
        _ => None,
    };
    let provider = Provider::new(config.calls_at_once)?.patient(config.patience).reaching(config.office_reach)?;
    let (tracer, tracing) = config.tracing.map(Tracer::start).transpose()?.unzip();
    let wake = Arc::new(Notify::new());
    let listeners = [(Listener::WebApp, config.changes_to.clone()), (Listener::AgentHost, config.agent_changes_to.clone())];
    let heard: Vec<_> = listeners.iter().filter(|(_, url)| url.is_some()).map(|_| Arc::new(Notify::new())).collect();
    let news = News::to(&heard);
    let breakers = Breakers::new(config.patience);
    let budget = Budget::of(&Cgroup::mounted(), config.max_bytes);
    let turns = std::thread::available_parallelism().map_or(1, usize::from);
    let room = Room::new(budget.work, turns).with_pressure(Pressure::new(Cgroup::mounted(), budget.high_water));
    info!(limit = budget.limit, files = budget.files, work = budget.work, high_water = budget.high_water, turns, "memory is shared out");
    let hands = Hands {
        db: db.clone(),
        store: store.clone(),
        embedder: Embedder::new(provider.clone(), config.embedding),
        index: Index::new(config.index)?,
        understander: Understander {
            asker: provider,
            models: config.models,
            limits: Limits { at_once: config.pages_at_once, ..Limits::default() },
            room: room.clone(),
        },
        tracer,
        forms: forms.clone(),
        office,
        books_usage: usage.is_some(),
        breakers: breakers.clone(),
        news,
    };
    let (stopping, stop) = watch::channel(false);
    let heartbeat = Heartbeat::default();
    let opened = Opened::default();
    let runner = Runner {
        hands: hands.clone(),
        wake: Arc::clone(&wake),
        at_once: config.at_once,
        claims: config.claims,
        lease: config.lease,
        deadline: config.read_deadline,
        patience: config.patience,
        heartbeat: heartbeat.clone(),
    };
    let mut running = JoinSet::new();
    running.spawn(runner.run(stop.clone()).map(|()| "the loop that claims work"));
    let sweep = Sweep { hands: hands.clone(), lease: config.lease, patience: config.patience };
    running.spawn(sweep.run(stop.clone()).map(|()| "the loop that cuts passages of an older cut again"));
    running.spawn(erase::forgotten(db.clone(), store.clone(), stop.clone()).map(|()| "the loop that erases forgotten files"));
    running.spawn(opened.clone().let_idle_files_go(stop.clone()).map(|()| "the loop that closes idle files"));
    running.spawn(meters::sample(db.clone(), breakers, meters.clone(), stop.clone()).map(|()| "the loop that samples the meters"));
    if let Some(route) = usage {
        running.spawn(Booker { db: db.clone(), route, token: config.callback_token.clone() }.run(stop.clone()).map(|()| "the loop that books usage"));
    }
    let told = listeners.into_iter().filter_map(|(listener, url)| url.map(|url| (listener, url)));
    for ((listener, url), news) in told.zip(heard) {
        let teller = Teller { db: db.clone(), listener, url, token: config.callback_token.clone(), news };
        running.spawn(teller.run(stop.clone()).map(|()| "a loop that tells a listener of changes"));
    }
    let signer = Signer::new(&config.bucket, &config.public_endpoint)?;
    let app = Arc::new(App {
        db,
        store,
        tenant_buckets: config.tenant_buckets.clone(),
        wake,
        caller_keys: config.caller_keys,
        max_bytes: config.max_bytes,
        forms,
        signer,
        opened,
        room,
        heartbeat,
        meters,
    });
    let listener = TcpListener::bind(config.listen).await?;
    info!(listen = %config.listen, claims = ?config.claims, "file service is up");
    let mut serving_until_stopped = stop.clone();
    let stopped = async move {
        let _ = serving_until_stopped.wait_for(|stopping| *stopping).await;
    };
    let mut server = tokio::spawn(axum::serve(listener, router(app)).with_graceful_shutdown(stopped).into_future());
    let ended = tokio::select! {
        signal = asked_to_stop() => match signal {
            Ok(()) => Ended::Asked,
            Err(error) => Ended::Server(Ok(Err(error))),
        },
        Some(ended) = running.join_next() => Ended::Loop(ended),
        served = &mut server => Ended::Server(served),
    };
    stopping.send_replace(true);
    let failed = match &ended {
        Ended::Asked => {
            info!("asked to stop: no more work is claimed, and what is being read is given back");
            false
        }
        Ended::Loop(Ok(name)) => {
            error!(task = name, "a background loop ended while the service ran: it stops so that it is started again");
            true
        }
        Ended::Loop(Err(error)) | Ended::Server(Err(error)) => {
            error!(%error, "a task of the service panicked or was cancelled: it stops so that it is started again");
            true
        }
        Ended::Server(Ok(served)) => {
            error!(error = ?served.as_ref().err(), "the server stopped by itself: the service stops so that it is started again");
            true
        }
    };
    let drained = tokio::time::timeout(DRAINED_WITHIN, async {
        if !matches!(ended, Ended::Server(_))
            && let Err(error) = server.await.map_err(|error| error.to_string()).and_then(|served| served.map_err(|error| error.to_string()))
        {
            warn!(%error, "the server did not stop cleanly");
        }
        while let Some(task) = running.join_next().await {
            if let Err(error) = task {
                warn!(%error, "a background loop did not stop cleanly");
            }
        }
    })
    .await;
    if drained.is_err() {
        warn!(within_seconds = DRAINED_WITHIN.as_secs(), "not every loop stopped in time; what they read is claimed again after its lease");
        running.abort_all();
    }
    if let Some(tracing) = tracing
        && tokio::time::timeout(LAST_TRACES_WITHIN, tracing).await.is_err()
    {
        warn!("the last traces were not sent before the service stopped");
    }
    if failed { Err("the service stopped because one of its parts failed".into()) } else { Ok(()) }
}

async fn asked_to_stop() -> std::io::Result<()> {
    let mut terminate = signal(SignalKind::terminate())?;
    tokio::select! {
        asked = tokio::signal::ctrl_c() => asked,
        _ = terminate.recv() => Ok(()),
    }
}
