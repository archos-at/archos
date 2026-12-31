use super::{Listener, Teller};
use crate::api::wire::{Reading, Screening};
use crate::config::Patience;
use crate::domain::{Admission, Admitted, Declaration, Digest, DocumentId, FileId, Home, Org, Scope, Wanted};
use crate::storage::db::Db;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode as Answered};
use axum::routing::post;
use axum::{Json, Router};
use serde_json::{Value, json};
use sqlx::{AssertSqlSafe, PgPool};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use tokio::sync::{Notify, watch};
use uuid::Uuid;

type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

const TOKEN: &str = "tell-token";
const ORG: &str = "org_tell";
const OTHER_ORG: &str = "org_tell_other";
const PATIENCE: Duration = Duration::from_secs(20);

fn setting(name: &str) -> Fallible<String> {
    std::env::var(name).map_err(|_| format!("{name} is not set: task files:stores:up starts the test stores and task files:test:index sets the names").into())
}

type Heard = Vec<(Option<String>, String)>;

#[derive(Clone, Default)]
struct Ear {
    heard: Arc<Mutex<Heard>>,
    down: Arc<AtomicBool>,
    refusing: Arc<Mutex<HashSet<String>>>,
    choking_on: Arc<Mutex<HashSet<String>>>,
}

impl Ear {
    fn heard(&self, id: DocumentId) -> Vec<Option<String>> {
        let id = id.0.to_string();
        self.heard.lock().map(|heard| heard.iter().filter(|(_, told)| *told == id).map(|(org, _)| org.clone()).collect()).unwrap_or_default()
    }

    fn refuse(&self, id: DocumentId, refusing: bool) {
        if let Ok(mut refused) = self.refusing.lock() {
            if refusing {
                refused.insert(id.0.to_string())
            } else {
                refused.remove(&id.0.to_string())
            };
        }
    }

    fn choke_on(&self, id: DocumentId) {
        if let Ok(mut choking) = self.choking_on.lock() {
            choking.insert(id.0.to_string());
        }
    }
}

async fn changed(State(ear): State<Ear>, headers: HeaderMap, Json(body): Json<Value>) -> (Answered, Json<Value>) {
    if headers.get("x-internal-token").and_then(|shown| shown.to_str().ok()) != Some(TOKEN) {
        return (Answered::UNAUTHORIZED, Json(json!({})));
    }
    if ear.down.load(Ordering::SeqCst) {
        return (Answered::SERVICE_UNAVAILABLE, Json(json!({})));
    }
    let ids: Vec<String> = body
        .get("documents")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|told| told.get("id").and_then(Value::as_str).map(str::to_owned))
        .collect();
    if ear.choking_on.lock().is_ok_and(|choking| ids.iter().any(|id| choking.contains(id))) {
        return (Answered::UNPROCESSABLE_ENTITY, Json(json!({ "detail": "a document does not fit the schema" })));
    }
    let org = headers.get("x-organization-id").and_then(|org| org.to_str().ok()).map(str::to_owned);
    let refused: Vec<String> = ear.refusing.lock().map(|refusing| ids.iter().filter(|id| refusing.contains(*id)).cloned().collect()).unwrap_or_default();
    if let Ok(mut heard) = ear.heard.lock() {
        heard.extend(ids.iter().filter(|id| !refused.contains(id)).map(|id| (org.clone(), id.clone())));
    }
    (Answered::OK, Json(json!({ "refused": refused })))
}

struct World {
    db: Db,
    pool: PgPool,
    web_app: Ear,
    agent_host: Ear,
    stopping: watch::Sender<bool>,
}

impl World {
    async fn open() -> Fallible<Self> {
        let control_url = setting("FILES_FLOW_DATABASE_URL")?;
        let (server, _) = control_url.rsplit_once('/').ok_or("FILES_FLOW_DATABASE_URL names no database")?;
        let run = Uuid::new_v4().simple().to_string();
        let control = PgPool::connect(&control_url).await?;
        sqlx::query(AssertSqlSafe(format!("CREATE DATABASE tell_{run}"))).execute(&control).await?;
        control.close().await;
        let url = format!("{server}/tell_{run}");
        let db = Db::connect(&url, 4).await?.patient(Patience::share(0.01).ok_or("a share of patience")?);
        let (web_app, agent_host) = (Ear::default(), Ear::default());
        let (stopping, stop) = watch::channel(false);
        for (listener, ear) in [(Listener::WebApp, &web_app), (Listener::AgentHost, &agent_host)] {
            let bound = TcpListener::bind("127.0.0.1:0").await?;
            let url = format!("http://{}/changed", bound.local_addr()?).parse()?;
            let routes = Router::new().route("/changed", post(changed)).with_state(ear.clone());
            tokio::spawn(async move { axum::serve(bound, routes).await });
            let teller = Teller { db: db.clone(), listener, url, token: TOKEN.into(), news: Arc::new(Notify::new()) };
            tokio::spawn(teller.run(stop.clone()));
        }
        Ok(Self { db, pool: PgPool::connect(&url).await?, web_app, agent_host, stopping })
    }

    async fn declared(&self, org: &str, name: &str) -> Fallible<DocumentId> {
        self.declared_as(org, name, DocumentId(Uuid::new_v4())).await
    }

    async fn declared_as(&self, org: &str, name: &str, id: DocumentId) -> Fallible<DocumentId> {
        let file = FileId(Uuid::new_v4());
        let admission = Admission {
            id: file,
            org: Org::parse(org)?,
            home: Home::parse("project:one")?,
            media: "application/pdf".to_owned(),
            size: 4,
            sha256: Digest(vec![0; 32]),
            key: format!("{org}/{}", file.0),
            limit: None,
        };
        if !matches!(self.db.admit(&admission).await?, Admitted::New(_)) {
            return Err("the file was not admitted".into());
        }
        let declaration = Declaration {
            id,
            file,
            scope: Scope::parse("proj_one")?,
            name: name.to_owned(),
            folder: String::new(),
            wanted: Wanted::Searchable,
            round: 0,
            reading: Reading { priority: Default::default(), facts: Default::default(), screening: Screening::Off },
        };
        match self.db.declare_all(&Org::parse(org)?, std::slice::from_ref(&declaration)).await? {
            Ok(documents) if !documents.is_empty() => Ok(id),
            declared => Err(format!("the document was not declared: {declared:?}").into()),
        }
    }

    async fn refusals(&self, listener: Listener, id: DocumentId) -> Fallible<i32> {
        let refusals = sqlx::query_scalar("SELECT refusals FROM files.refused WHERE listener = $1 AND id = $2").bind(listener.name()).bind(id.0);
        Ok(refusals.fetch_optional(&self.pool).await?.unwrap_or(0))
    }

    async fn until(&self, what: &str, holds: impl AsyncFn() -> Fallible<bool>) -> Fallible<()> {
        let started = Instant::now();
        while !holds().await? {
            if started.elapsed() > PATIENCE {
                return Err(format!("{what}: not within {PATIENCE:?}").into());
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        Ok(())
    }
}

impl Drop for World {
    fn drop(&mut self) {
        self.stopping.send_replace(true);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_tell_each_listener_hears_on_its_own_and_the_agent_host_by_office() -> Fallible<()> {
    let world = World::open().await?;
    world.web_app.down.store(true, Ordering::SeqCst);
    let (plan, elsewhere) = (world.declared(ORG, "Plan.pdf").await?, world.declared(OTHER_ORG, "Bescheid.pdf").await?);

    world
        .until("the agent host heard both while the web app was down", async || {
            Ok(!world.agent_host.heard(plan).is_empty() && !world.agent_host.heard(elsewhere).is_empty())
        })
        .await?;
    assert_eq!(world.agent_host.heard(plan), [Some(ORG.to_owned())], "the agent host is told each office's documents under that office");
    assert_eq!(world.agent_host.heard(elsewhere), [Some(OTHER_ORG.to_owned())]);
    assert!(world.web_app.heard(plan).is_empty());

    world.web_app.down.store(false, Ordering::SeqCst);
    world
        .until("the web app heard both once it was back", async || Ok(!world.web_app.heard(plan).is_empty() && !world.web_app.heard(elsewhere).is_empty()))
        .await?;
    assert_eq!(world.web_app.heard(plan), [None], "the web app is told every office at once and finds the office itself");
    assert_eq!(world.agent_host.heard(plan).len(), 1, "the agent host was not told again for the web app's outage");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_tell_a_refused_document_waits_alone_and_is_told_again() -> Fallible<()> {
    let world = World::open().await?;
    let refused = DocumentId(Uuid::new_v4());
    world.web_app.refuse(refused, true);
    world.declared_as(ORG, "Unbekannt.pdf", refused).await?;
    let others = [world.declared(ORG, "A.pdf").await?, world.declared(ORG, "B.pdf").await?];

    world.until("the web app refused the document twice", async || Ok(world.refusals(Listener::WebApp, refused).await? >= 2)).await?;
    world.until("the documents beside it were heard", async || Ok(others.iter().all(|other| !world.web_app.heard(*other).is_empty()))).await?;
    for other in others {
        assert_eq!(world.web_app.heard(other).len(), 1, "a document beside a refused one is heard once and not held back");
    }
    assert!(world.web_app.heard(refused).is_empty());
    assert_eq!(world.refusals(Listener::AgentHost, refused).await?, 0, "a refusal is the web app's alone");

    world.web_app.refuse(refused, false);
    world.until("the web app heard the refused document once it took it", async || Ok(!world.web_app.heard(refused).is_empty())).await?;
    world.until("its refusals are forgotten", async || Ok(world.refusals(Listener::WebApp, refused).await? == 0)).await?;
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_tell_a_batch_refused_whole_is_told_one_by_one_and_only_the_poison_waits() -> Fallible<()> {
    let world = World::open().await?;
    let poison = DocumentId(Uuid::new_v4());
    world.web_app.choke_on(poison);
    world.declared_as(ORG, "Neu.pdf", poison).await?;
    let others = [world.declared(ORG, "A.pdf").await?, world.declared(ORG, "B.pdf").await?];
    let after = world.declared(ORG, "C.pdf").await?;

    world.until("the poison was refused on its own", async || Ok(world.refusals(Listener::WebApp, poison).await? >= 1)).await?;
    world.until("every other document was heard", async || Ok(others.iter().chain([&after]).all(|other| !world.web_app.heard(*other).is_empty()))).await?;
    world.until("the agent host took what the web app choked on", async || Ok(!world.agent_host.heard(poison).is_empty())).await?;
    assert!(world.web_app.heard(poison).is_empty());
    Ok(())
}
