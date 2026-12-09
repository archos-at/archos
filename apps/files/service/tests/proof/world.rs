use axum::extract::{DefaultBodyLimit, State};
use axum::http::{HeaderMap, StatusCode as Answered};
use axum::response::{IntoResponse, Response as Answer};
use axum::routing::post;
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use bytes::Bytes;
use futures::{StreamExt, TryStreamExt};
use object_store::ObjectStore;
use object_store::aws::AmazonS3Builder;
use qdrant_client::Qdrant;
use qdrant_client::qdrant::{PayloadIncludeSelector, ScrollPointsBuilder};
use reqwest::{Client, Method, RequestBuilder, Response, StatusCode};
use serde_json::{Value, json};
use service::outside::index::Collection;
use sha2::{Digest as _, Sha256};
use sqlx::{AssertSqlSafe, PgPool};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::{self, Display};
use std::io::Write;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU16, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex as Shared};
use std::time::{Duration, Instant};
use testing::provider;
use time::OffsetDateTime;
use tokio::net::TcpListener;
use tokio::process::{Child, Command};
use tokio::sync::{Mutex, MutexGuard};
use uuid::Uuid;

pub(crate) type Fallible<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub(crate) type Proof = Fallible<()>;

pub(crate) const TOKEN: &str = "proof-token";
pub(crate) const WEB: &str = "proof-web";
pub(crate) const HOME: &str = "project:proof";
const DENSE_SIZE: usize = 3072;
const SCROLLED_AT_ONCE: u32 = 2000;
const LOOK: Duration = Duration::from_millis(50);
const STARTUP: Duration = Duration::from_secs(30);
const STORE_STARTUP: Duration = Duration::from_secs(120);
const PAGES: [(&str, i32); 19] = [
    ("baubeschreibung-berlin", 17),
    ("bplan-bredenbek", 1),
    ("bplan-harsum", 1),
    ("bplan-scheessel", 1),
    ("brandschutz-bund", 128),
    ("brandschutz-hsd", 26),
    ("brandschutz-tuev", 1),
    ("geg", 89),
    ("hoai", 119),
    ("lv-swm", 27),
    ("plan-bauvorlagen-muenchen", 56),
    ("plan-hort-trebbin", 4),
    ("plan-kita-heilbronn", 2),
    ("plan-kita-muenster", 7),
    ("plan-schule-muenster", 1),
    ("raumkatalog-sachsen", 40),
    ("raumprogramm-berlin", 8),
    ("scan-paderborn-a", 3),
    ("scan-paderborn-b", 55),
];

static TURN: Mutex<()> = Mutex::const_new(());

fn setting(name: &str) -> Fallible<String> {
    std::env::var(name).map_err(|_| format!("{name} is not set: the proof needs its own stores, service/tests/proof.sh starts them").into())
}

#[derive(Debug, Clone)]
pub(crate) struct Sample {
    pub(crate) name: &'static str,
    pub(crate) pages: i32,
    pub(crate) bytes: Bytes,
}

fn read(pdfs: &Path, &(name, pages): &(&'static str, i32)) -> Fallible<Sample> {
    let path = pdfs.join(name).join("doc.pdf");
    let bytes = std::fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))?;
    Ok(Sample { name, pages, bytes: bytes.into() })
}

fn made(&(name, pages): &(&'static str, i32)) -> Sample {
    let written: Vec<String> = (1..=pages)
        .map(|page| format!("{name}\nSeite {page} von {pages}\nDie Waende sind aus Ziegel, die Decken aus Stahlbeton.\nRaum {page}.01 Buero"))
        .collect();
    let strokes = if name.contains("plan") { DRAWN_ON_A_PLAN } else { 0 };
    let shown: Vec<(&str, usize)> = written.iter().map(|text| (text.as_str(), strokes)).collect();
    Sample { name, pages, bytes: testing::pdf::of(&shown).into() }
}

#[derive(Debug, Clone)]
pub(crate) struct Sent {
    pub(crate) file: Uuid,
    pub(crate) document: Uuid,
    pub(crate) sample: Sample,
}

const SMALLER_IN_THE_GATE: usize = 8;
const LIGHT_PAGES: i32 = 20;
const DRAWN_ON_A_PLAN: usize = 3000;
const LIGHT_BYTES: usize = 4 << 20;
const PATIENCE_IN_THE_GATE: f64 = 0.02;

pub(crate) fn full_size() -> bool {
    std::env::var_os("FILES_PROOF_FULL").is_some()
}

pub(crate) fn sized(full: usize) -> usize {
    if full_size() { full } else { full.div_ceil(SMALLER_IN_THE_GATE) }
}

pub(crate) fn lasting(full: Duration) -> Duration {
    if full_size() { full } else { full.mul_f64(PATIENCE_IN_THE_GATE) }
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Settings {
    pub(crate) at_once: usize,
    pub(crate) lease: u64,
    pub(crate) max_bytes: u64,
    pub(crate) patience: f64,
}

impl Default for Settings {
    fn default() -> Self {
        Self { at_once: 8, lease: 30, max_bytes: 1 << 30, patience: if full_size() { 1.0 } else { PATIENCE_IN_THE_GATE } }
    }
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub(crate) struct Row {
    pub(crate) id: Uuid,
    pub(crate) org: String,
    pub(crate) file: Uuid,
    pub(crate) scope: String,
    pub(crate) name: String,
    pub(crate) folder: String,
    pub(crate) wanted: String,
    pub(crate) round: i32,
    pub(crate) gone: bool,
    pub(crate) asked: i64,
    pub(crate) done: i64,
    pub(crate) pages: Option<i32>,
    pub(crate) passages: Option<i32>,
    pub(crate) claim: i64,
    pub(crate) attempts: i16,
    pub(crate) active: bool,
    pub(crate) waiting: Option<String>,
    pub(crate) failed: Option<String>,
    pub(crate) revision: i64,
    pub(crate) told: i64,
    pub(crate) changed: OffsetDateTime,
    pub(crate) uploaded: OffsetDateTime,
    pub(crate) size: i64,
}

impl Row {
    pub(crate) fn settled(&self) -> bool {
        !self.gone && (self.failed.is_some() || self.done >= self.asked)
    }

    pub(crate) fn searchable(&self) -> bool {
        self.settled() && self.failed.is_none() && self.wanted == "searchable"
    }

    pub(crate) fn left(&self) -> bool {
        !self.settled()
    }

    pub(crate) fn waited(&self) -> f64 {
        (self.changed - self.uploaded).as_seconds_f64()
    }
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub(crate) struct Stored {
    pub(crate) id: Uuid,
    pub(crate) size: i64,
    pub(crate) key: String,
    pub(crate) gone: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Shown {
    pub(crate) points: u64,
    pub(crate) names: BTreeSet<String>,
}

pub(crate) type Index = HashMap<Uuid, BTreeMap<String, Shown>>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Trouble {
    None,
    Busy,
    WantsPayment,
    Broken,
}

impl Trouble {
    fn status(self) -> u16 {
        match self {
            Self::None => 0,
            Self::Busy => 429,
            Self::WantsPayment => 402,
            Self::Broken => 500,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub(crate) struct Outside {
    provider: Arc<AtomicU16>,
    listener: Arc<AtomicU16>,
    embedded: Arc<AtomicUsize>,
    pushes_refused: Arc<AtomicUsize>,
    heard: Arc<Shared<Vec<Value>>>,
}

impl Outside {
    pub(crate) fn provider(&self, trouble: Trouble) {
        self.provider.store(trouble.status(), Ordering::SeqCst);
    }

    pub(crate) fn listener(&self, trouble: Trouble) {
        self.listener.store(trouble.status(), Ordering::SeqCst);
    }

    pub(crate) fn embedded(&self) -> usize {
        self.embedded.load(Ordering::SeqCst)
    }

    pub(crate) fn pushes_refused(&self) -> usize {
        self.pushes_refused.load(Ordering::SeqCst)
    }

    pub(crate) fn heard(&self) -> Fallible<Vec<Value>> {
        Ok(self.heard.lock().map_err(|_| "the listener panicked")?.clone())
    }
}

fn refusal(code: u16) -> Option<Answer> {
    let status = Answered::from_u16(code).ok().filter(|_| code != 0)?;
    Some((status, Json(json!({ "error": { "message": "the stand-in refuses", "code": code } }))).into_response())
}

async fn embeddings(State(outside): State<Outside>, Json(body): Json<Value>) -> Answer {
    if let Some(refused) = refusal(outside.provider.load(Ordering::SeqCst)) {
        return refused;
    }
    let texts: Vec<&str> = body.get("input").and_then(Value::as_array).map(|texts| texts.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    outside.embedded.fetch_add(texts.len(), Ordering::SeqCst);
    let data: Vec<Value> = texts
        .iter()
        .enumerate()
        .map(|(index, text)| {
            let seed = Sha256::digest(text.as_bytes());
            let bytes: Vec<u8> = seed.iter().cycle().take(DENSE_SIZE).flat_map(|byte| (f32::from(*byte) - 127.5).to_le_bytes()).collect();
            json!({ "object": "embedding", "index": index, "embedding": STANDARD.encode(bytes) })
        })
        .collect();
    Json(json!({ "object": "list", "model": body.get("model"), "data": data, "usage": { "total_tokens": texts.len(), "cost": 0.0 } })).into_response()
}

async fn completions(State(outside): State<Outside>, Json(body): Json<Value>) -> Answer {
    let refused = refusal(outside.provider.load(Ordering::SeqCst));
    refused.unwrap_or_else(|| Json(provider::chat(&provider::content(&body), "stop")).into_response())
}

async fn decisions(State(outside): State<Outside>) -> Answer {
    let refused = refusal(outside.provider.load(Ordering::SeqCst));
    refused.unwrap_or_else(|| Json(provider::decision(&provider::sees_a_drawing())).into_response())
}

async fn changed(State(outside): State<Outside>, headers: HeaderMap, Json(body): Json<Value>) -> Answer {
    if headers.get("x-internal-token").and_then(|shown| shown.to_str().ok()) != Some(TOKEN) {
        return Answered::UNAUTHORIZED.into_response();
    }
    if let Some(refused) = refusal(outside.listener.load(Ordering::SeqCst)) {
        outside.pushes_refused.fetch_add(1, Ordering::SeqCst);
        return refused;
    }
    if let (Ok(mut heard), Some(documents)) = (outside.heard.lock(), body.get("documents").and_then(Value::as_array)) {
        heard.extend(documents.iter().cloned());
    }
    Answered::NO_CONTENT.into_response()
}

pub(crate) struct World {
    _turn: MutexGuard<'static, ()>,
    scenario: &'static str,
    db: PgPool,
    database_url: String,
    endpoint: String,
    bucket: String,
    index_url: String,
    cache_url: String,
    provider_at: String,
    listener_at: SocketAddr,
    objects: Box<dyn ObjectStore>,
    qdrant: Qdrant,
    pub(crate) http: Client,
    pub(crate) outside: Outside,
    out: PathBuf,
    pub(crate) corpus: Vec<Sample>,
}

impl fmt::Debug for World {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.debug_struct("World").field("scenario", &self.scenario).finish_non_exhaustive()
    }
}

#[derive(Debug)]
pub(crate) struct Service {
    child: Child,
    settings: Vec<(&'static str, String)>,
    log: PathBuf,
    pub(crate) base: String,
}

#[derive(Debug, Clone)]
pub(crate) struct Desk {
    http: Client,
    base: String,
    pub(crate) org: &'static str,
}

impl World {
    pub(crate) async fn open(scenario: &'static str) -> Fallible<Self> {
        let world = Self::deaf(scenario).await?;
        world.hear().await?;
        Ok(world)
    }

    pub(crate) async fn deaf(scenario: &'static str) -> Fallible<Self> {
        let turn = TURN.lock().await;
        let control_url = setting("FILES_PROOF_DATABASE_URL")?;
        let endpoint = setting("FILES_PROOF_S3_ENDPOINT")?;
        let index_url = setting("FILES_PROOF_QDRANT_URL")?;
        let cache_url = setting("FILES_PROOF_REDIS_URL")?;
        let out = PathBuf::from(setting("FILES_PROOF_OUT")?).join(scenario);
        let (server, _) = control_url.rsplit_once('/').ok_or("FILES_PROOF_DATABASE_URL names no database")?;
        let database = format!("proof_{scenario}");
        let control = PgPool::connect(&control_url).await?;
        sqlx::query(AssertSqlSafe(format!("DROP DATABASE IF EXISTS {database} WITH (FORCE)"))).execute(&control).await?;
        sqlx::query(AssertSqlSafe(format!("CREATE DATABASE {database}"))).execute(&control).await?;
        let database_url = format!("{server}/{database}");
        let bucket = format!("{}-{}", database.replace('_', "-"), Uuid::new_v4().simple());
        let http = Client::new();
        storage("start").await?;
        index("start").await?;
        let asked = Instant::now();
        while !http.put(format!("{endpoint}/{bucket}")).send().await.is_ok_and(|answer| answer.status().is_success()) {
            assert!(asked.elapsed() < STORE_STARTUP, "the object store at {endpoint} does not answer");
            tokio::time::sleep(LOOK).await;
        }
        let objects = AmazonS3Builder::new()
            .with_endpoint(&endpoint)
            .with_bucket_name(&bucket)
            .with_region("us-east-1")
            .with_access_key_id("proof")
            .with_secret_access_key("proof")
            .with_allow_http(true)
            .with_virtual_hosted_style_request(false)
            .build()?;
        let qdrant = Qdrant::from_url(&index_url).skip_compatibility_check().build()?;
        let _ = std::fs::remove_dir_all(&out);
        std::fs::create_dir_all(&out)?;
        let corpus = match std::env::var_os("FILES_PROOF_PDFS") {
            Some(pdfs) => PAGES.iter().map(|sample| read(Path::new(&pdfs), sample)).collect::<Fallible<Vec<_>>>()?,
            None => PAGES.iter().map(made).collect(),
        };
        let db = PgPool::connect_lazy(&database_url)?;
        let outside = Outside::default();
        let provider = TcpListener::bind("127.0.0.1:0").await?;
        let provider_at = format!("http://{}/api/v1", provider.local_addr()?);
        let routes = Router::new()
            .route("/api/v1/embeddings", post(embeddings))
            .route("/api/v1/chat/completions", post(completions))
            .route("/api/alpha/decisions", post(decisions))
            .layer(DefaultBodyLimit::disable())
            .with_state(outside.clone());
        tokio::spawn(async move { axum::serve(provider, routes).await });
        let listener_at = std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?;
        let world = Self {
            _turn: turn,
            scenario,
            db,
            database_url,
            endpoint,
            bucket,
            index_url,
            cache_url,
            provider_at,
            listener_at,
            objects: Box::new(objects),
            qdrant,
            http,
            outside,
            out,
            corpus,
        };
        let asked = Instant::now();
        while !world.index_answers().await {
            assert!(asked.elapsed() < STORE_STARTUP, "the index at {} does not answer", world.index_url);
            tokio::time::sleep(LOOK).await;
        }
        world.forget_collections().await?;
        Ok(world)
    }

    pub(crate) async fn hear(&self) -> Proof {
        let listener = TcpListener::bind(self.listener_at).await?;
        let routes = Router::new().route("/changed", post(changed)).with_state(self.outside.clone());
        tokio::spawn(async move { axum::serve(listener, routes).await });
        Ok(())
    }

    pub(crate) async fn start(&self, instance: &str, settings: Settings) -> Fallible<Service> {
        let port = std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port();
        let settings = vec![
            ("FILES_DATABASE_URL", self.database_url.clone()),
            ("FILES_CALLBACK_TOKEN", TOKEN.to_owned()),
            ("FILES_WEB_TOKEN", WEB.to_owned()),
            ("FILES_AGENT_TOKEN", "proof-agent".to_owned()),
            ("FILES_CALLER_KEY", testing::CALLER_KEY.to_owned()),
            ("FILES_S3_ENDPOINT", self.endpoint.clone()),
            ("FILES_S3_BUCKET", self.bucket.clone()),
            ("FILES_S3_ACCESS_KEY", "proof".to_owned()),
            ("FILES_S3_SECRET_KEY", "proof".to_owned()),
            ("FILES_LISTEN", format!("127.0.0.1:{port}")),
            ("FILES_AT_ONCE", settings.at_once.to_string()),
            ("FILES_LEASE_SECONDS", settings.lease.to_string()),
            ("FILES_MAX_BYTES", settings.max_bytes.to_string()),
            ("FILES_PATIENCE", settings.patience.to_string()),
            ("QDRANT_GRPC_URL", self.index_url.clone()),
            ("REDIS_URL", self.cache_url.clone()),
            ("EMBED_BASE_URL", self.provider_at.clone()),
            ("OPENROUTER_API_KEY", "proof-key".to_owned()),
            ("VLM_BASE_URL", self.provider_at.clone()),
            ("DECISIONS_URL", self.provider_at.replace("/api/v1", "/api/alpha/decisions")),
            ("FILES_CHANGES_URL", format!("http://{}/changed", self.listener_at)),
        ];
        let log = self.out.join(format!("{instance}.log"));
        let child = launch(&settings, &log)?;
        let mut service = Service { child, settings, log, base: format!("http://127.0.0.1:{port}") };
        service.answers(&self.http).await?;
        Ok(service)
    }

    pub(crate) fn desk(&self, service: &Service, org: &'static str) -> Desk {
        Desk { http: self.http.clone(), base: service.base.clone(), org }
    }

    pub(crate) fn sample(&self, name: &str) -> Fallible<&Sample> {
        self.corpus.iter().find(|sample| sample.name == name).ok_or_else(|| format!("no test file named {name}").into())
    }

    pub(crate) fn cycle(&self, count: usize) -> Vec<Sent> {
        let light = |sample: &&Sample| full_size() || (sample.pages <= LIGHT_PAGES && sample.bytes.len() <= LIGHT_BYTES);
        let samples: Vec<&Sample> = self.corpus.iter().filter(light).collect();
        samples.into_iter().cycle().take(count).map(|sample| Sent { file: Uuid::new_v4(), document: Uuid::new_v4(), sample: sample.clone() }).collect()
    }

    pub(crate) fn copies(&self, name: &str, count: usize) -> Fallible<Vec<Sent>> {
        let sample = self.sample(name)?;
        Ok((0..count).map(|_| Sent { file: Uuid::new_v4(), document: Uuid::new_v4(), sample: sample.clone() }).collect())
    }

    pub(crate) async fn documents(&self) -> Fallible<Vec<Row>> {
        let rows =
            "SELECT d.id, d.org, d.file, d.scope, d.name, d.folder, d.wanted, d.round, d.gone, d.asked, d.done, d.pages, d.passages, d.claim, d.attempts,
                           coalesce(d.lease_until > now(), false) AS active, d.waiting, d.failed, d.revision, d.told, d.changed, f.created AS uploaded, f.size
                    FROM files.document d JOIN files.file f ON f.id = d.file ORDER BY f.created, d.created";
        Ok(sqlx::query_as::<_, Row>(rows).fetch_all(&self.db).await?)
    }

    pub(crate) async fn stored(&self) -> Fallible<Vec<Stored>> {
        Ok(sqlx::query_as::<_, Stored>("SELECT id, size, key, gone FROM files.file ORDER BY created").fetch_all(&self.db).await?)
    }

    pub(crate) async fn count(&self, of: &'static str) -> Fallible<i64> {
        Ok(sqlx::query_scalar(AssertSqlSafe(format!("SELECT count(*) FROM {of}"))).fetch_one(&self.db).await?)
    }

    pub(crate) async fn in_flight(&self) -> Fallible<Vec<Uuid>> {
        Ok(sqlx::query_scalar("SELECT id FROM files.document WHERE lease_until > now()").fetch_all(&self.db).await?)
    }

    pub(crate) async fn claim_in_flight(&self, document: Uuid) -> Fallible<Option<i64>> {
        Ok(sqlx::query_scalar("SELECT claim FROM files.document WHERE id = $1 AND lease_until > now()").bind(document).fetch_optional(&self.db).await?)
    }

    pub(crate) async fn all_done(&self, documents: &[Uuid]) -> Fallible<bool> {
        let done = "SELECT count(*) FROM files.document WHERE id = ANY($1) AND done = asked";
        Ok(sqlx::query_scalar::<_, i64>(done).bind(documents).fetch_one(&self.db).await? == documents.len() as i64)
    }

    pub(crate) async fn forgotten_in_flight(&self, document: Uuid) -> Fallible<bool> {
        let caught = "SELECT count(*) FROM files.document WHERE id = $1 AND gone AND lease_until > now()";
        Ok(sqlx::query_scalar::<_, i64>(caught).bind(document).fetch_one(&self.db).await? == 1)
    }

    pub(crate) async fn page_texts_without_a_file(&self) -> Fallible<i64> {
        self.count("files.page p WHERE NOT EXISTS (SELECT 1 FROM files.file f WHERE f.id = p.file AND NOT f.gone)").await
    }

    pub(crate) async fn until(&self, what: &str, limit: Duration, mut reached: impl FnMut(&[Row]) -> bool) -> Fallible<Vec<Row>> {
        let started = Instant::now();
        loop {
            let rows = self.documents().await?;
            if reached(&rows) {
                return Ok(rows);
            }
            if started.elapsed() > limit {
                return Err(format!("{what} was not reached within {limit:?}: {:?}", census(&rows)).into());
            }
            tokio::time::sleep(LOOK).await;
        }
    }

    pub(crate) async fn until_settled(&self, expected: usize, limit: Duration) -> Fallible<Vec<Row>> {
        self.until("every document settled", limit, |rows| rows.len() >= expected && rows.iter().all(Row::settled)).await
    }

    pub(crate) async fn until_told(&self, limit: Duration) -> Fallible<Vec<Row>> {
        self.until("the listener was told every last revision", limit, |rows| rows.iter().all(|row| row.told >= row.revision)).await
    }

    pub(crate) async fn keys(&self) -> Fallible<Vec<String>> {
        Ok(self.objects.list(None).map_ok(|object| object.location.to_string()).try_collect().await?)
    }

    pub(crate) async fn open_uploads(&self) -> Fallible<usize> {
        let listing = self.http.get(format!("{}/{}?uploads", self.endpoint, self.bucket)).send().await?.error_for_status()?.text().await?;
        Ok(listing.matches("<UploadId>").count())
    }

    pub(crate) async fn shown(&self) -> Fallible<Index> {
        let alias = Collection::Office.alias();
        let mut index = Index::new();
        if !self.qdrant.list_aliases().await?.aliases.iter().any(|known| known.alias_name == alias) {
            return Ok(index);
        }
        let fields = ["scope", "document_id", "file_name"].map(str::to_owned).to_vec();
        let mut from = None;
        loop {
            let mut page =
                ScrollPointsBuilder::new(alias).limit(SCROLLED_AT_ONCE).with_payload(PayloadIncludeSelector { fields: fields.clone() }).with_vectors(false);
            if let Some(from) = from.take() {
                page = page.offset(from);
            }
            let found = self.qdrant.scroll(page).await?;
            for point in &found.result {
                let said = |name: &str| point.payload.get(name).and_then(|value| value.as_str()).map(ToOwned::to_owned).unwrap_or_default();
                let shown: &mut Shown = index.entry(said("document_id").parse()?).or_default().entry(said("scope")).or_default();
                shown.points += 1;
                shown.names.insert(said("file_name"));
            }
            match found.next_page_offset {
                Some(next) => from = Some(next),
                None => return Ok(index),
            }
        }
    }

    pub(crate) async fn all_searchable(&self, expected: &HashMap<Uuid, i32>) -> Fallible<Vec<Row>> {
        let mut rows = self.documents().await?;
        rows.retain(|row| expected.contains_key(&row.id));
        assert_eq!(rows.len(), expected.len(), "one row per declared document");
        for row in &rows {
            let healthy = row.searchable() && row.waiting.is_none() && row.attempts == 0 && !row.active;
            assert!(healthy, "{} is not cleanly searchable: {row:?}", row.name);
            assert_eq!(row.pages, expected.get(&row.id).copied(), "page count of {}", row.name);
        }
        let pages_kept = "files.file f WHERE NOT f.gone AND coalesce(f.pages, 0) <> (SELECT count(*) FROM files.page p WHERE p.file = f.id)";
        assert_eq!(self.count(pages_kept).await?, 0, "every read file keeps exactly its pages");
        assert_eq!(self.count("files.document WHERE lease_until IS NOT NULL").await?, 0, "no lease is left");
        assert_eq!(self.page_texts_without_a_file().await?, 0, "page texts belong to stored files only");
        Ok(rows)
    }

    pub(crate) async fn index_shows_exactly(&self, rows: &[Row]) -> Fallible<u64> {
        let shown = self.shown().await?;
        let mut points = 0;
        for row in rows {
            let wanted = u64::try_from(row.passages.unwrap_or(0)).unwrap_or(0);
            let mut expected = BTreeMap::new();
            if row.searchable() && wanted > 0 {
                expected.insert(row.scope.clone(), Shown { points: wanted, names: BTreeSet::from([row.name.clone()]) });
            }
            assert_eq!(shown.get(&row.id).cloned().unwrap_or_default(), expected, "what the index shows of {} ({})", row.name, row.id);
            points += expected.values().map(|shown| shown.points).sum::<u64>();
        }
        let strangers: Vec<&Uuid> = shown.keys().filter(|document| !rows.iter().any(|row| row.id == **document)).collect();
        assert!(strangers.is_empty(), "the index shows documents that have no row: {strangers:?}");
        Ok(points)
    }

    pub(crate) async fn store_holds_exactly_the_files(&self) -> Proof {
        let stored = self.stored().await?;
        assert!(stored.iter().all(|file| !file.gone), "no forgotten file is left to erase");
        let mut named: Vec<String> = stored.into_iter().map(|file| file.key).collect();
        let mut kept = self.keys().await?;
        named.sort();
        kept.sort();
        assert_eq!(kept, named, "the store holds exactly the objects the rows name");
        assert_eq!(self.open_uploads().await?, 0, "no multipart upload is left open");
        Ok(())
    }

    pub(crate) fn heard_every_last_revision(&self, rows: &[Row]) -> Proof {
        let heard = self.outside.heard()?;
        let mut last: HashMap<String, &Value> = HashMap::new();
        for told in &heard {
            let id = text_of(told, "id");
            let before = last.insert(id.clone(), told).map_or(0, |before| number_of(before, "revision"));
            assert!(before <= number_of(told, "revision"), "the listener heard revision {} of {id} after {before}", number_of(told, "revision"));
        }
        for row in rows {
            let told = last.get(&row.id.to_string()).ok_or_else(|| format!("the listener never heard of {}", row.id))?;
            let said = (number_of(told, "revision"), text_of(told, "scope"), text_of(told, "name"), text_of(told, "wanted"), number_of(told, "round"));
            assert_eq!(
                said,
                (row.revision, row.scope.clone(), row.name.clone(), row.wanted.clone(), i64::from(row.round)),
                "the last state the listener heard of {}",
                row.id
            );
            let state = match (&row.failed, row.wanted.as_str()) {
                (Some(_), _) => "failed",
                (None, "kept") => "kept",
                (None, _) => "searchable",
            };
            assert_eq!(text_of(told, "state"), state, "the last state the listener heard of {}: {told}", row.id);
        }
        Ok(())
    }

    pub(crate) async fn storage_answers(&self) -> bool {
        let listing = self.http.get(format!("{}/{}?list-type=2&max-keys=1", self.endpoint, self.bucket)).send().await;
        listing.is_ok_and(|answer| answer.status().is_success())
    }

    pub(crate) async fn index_answers(&self) -> bool {
        self.qdrant.list_aliases().await.is_ok()
    }

    pub(crate) async fn forget_collections(&self) -> Proof {
        for alias in self.qdrant.list_aliases().await?.aliases {
            if Collection::ALL.iter().any(|collection| collection.alias() == alias.alias_name) {
                self.qdrant.delete_collection(alias.collection_name).await?;
            }
        }
        Ok(())
    }

    pub(crate) fn settlements(&self) -> Fallible<HashMap<Uuid, Vec<String>>> {
        let mut settlements: HashMap<Uuid, Vec<String>> = HashMap::new();
        for entry in std::fs::read_dir(&self.out)? {
            let path = entry?.path();
            let instance = path.file_stem().and_then(|stem| stem.to_str()).unwrap_or_default().to_owned();
            for line in std::fs::read_to_string(&path)?.lines() {
                let Ok(event) = serde_json::from_str::<Value>(line) else { continue };
                let field = |name: &str| event.pointer(&format!("/fields/{name}")).and_then(Value::as_str);
                if let (Some("work settled"), Some(document), Some(outcome)) = (field("message"), field("document"), field("outcome")) {
                    settlements.entry(document.parse()?).or_default().push(format!("{instance}: {outcome}"));
                }
            }
        }
        Ok(settlements)
    }

    pub(crate) fn note(&self, what: &str, value: impl Display) -> Proof {
        println!("{}\t{what}\t{value}", self.scenario);
        let mut numbers = std::fs::OpenOptions::new().create(true).append(true).open(self.out.join("numbers.tsv"))?;
        Ok(writeln!(numbers, "{}\t{what}\t{value}", self.scenario)?)
    }

    pub(crate) async fn close(self) -> Proof {
        self.forget_collections().await?;
        let kept = self.objects.list(None).map_ok(|object| object.location).boxed();
        self.objects.delete_stream(kept).try_collect::<Vec<_>>().await?;
        self.http.delete(format!("{}/{}", self.endpoint, self.bucket)).send().await?;
        Ok(())
    }
}

async fn docker(action: &str, container: &str) -> Proof {
    let container = setting(container)?;
    let done = Command::new("docker").args([action, &container]).output().await?;
    assert!(done.status.success(), "docker {action} {container}: {}", String::from_utf8_lossy(&done.stderr));
    Ok(())
}

pub(crate) async fn storage(action: &str) -> Proof {
    docker(action, "FILES_PROOF_S3_CONTAINER").await
}

pub(crate) async fn index(action: &str) -> Proof {
    docker(action, "FILES_PROOF_QDRANT_CONTAINER").await
}

pub(crate) fn searchable(file: Uuid, scope: &str, name: &str) -> Value {
    json!({ "file": file, "scope": scope, "name": name, "wanted": "searchable", "reading": { "screening": { "check": "off" } } })
}

pub(crate) fn text_of(value: &Value, name: &str) -> String {
    value.get(name).and_then(Value::as_str).unwrap_or_default().to_owned()
}

pub(crate) fn number_of(value: &Value, name: &str) -> i64 {
    value.get(name).and_then(Value::as_i64).unwrap_or(-1)
}

pub(crate) fn census(rows: &[Row]) -> BTreeMap<String, usize> {
    let mut census = BTreeMap::new();
    for row in rows {
        let kind = format!("settled={} active={} gone={} waiting={:?} failed={:?}", row.settled(), row.active, row.gone, row.waiting, row.failed);
        *census.entry(kind).or_default() += 1;
    }
    census
}

pub(crate) fn seconds(from: Instant) -> String {
    format!("{:.2}", from.elapsed().as_secs_f64())
}

pub(crate) fn share(sorted: &[f64], share: f64) -> f64 {
    let at = ((sorted.len() as f64 * share).ceil() as usize).clamp(1, sorted.len().max(1)) - 1;
    sorted.get(at).copied().unwrap_or_default()
}

pub(crate) fn sorted(mut numbers: Vec<f64>) -> Vec<f64> {
    numbers.sort_by(f64::total_cmp);
    numbers
}

fn launch(settings: &[(&'static str, String)], log: &PathBuf) -> Fallible<Child> {
    let out = std::fs::OpenOptions::new().create(true).append(true).open(log)?;
    let mut command = Command::new(env!("CARGO_BIN_EXE_files"));
    command.env_clear().envs(settings.iter().cloned()).stdout(out.try_clone()?).stderr(out).kill_on_drop(true);
    Ok(command.spawn()?)
}

impl Service {
    async fn answers(&mut self, http: &Client) -> Proof {
        let started = Instant::now();
        loop {
            if let Ok(answer) = http.get(format!("{}/readyz", self.base)).send().await
                && answer.status() == StatusCode::NO_CONTENT
            {
                return Ok(());
            }
            if self.child.try_wait()?.is_some() || started.elapsed() > STARTUP {
                return Err(format!("the service did not come up, see {}", self.log.display()).into());
            }
            tokio::time::sleep(LOOK).await;
        }
    }

    pub(crate) async fn kill(&mut self) -> Proof {
        Ok(self.child.kill().await?)
    }

    pub(crate) async fn revive(&mut self, http: &Client) -> Proof {
        self.child = launch(&self.settings, &self.log)?;
        self.answers(http).await
    }

    pub(crate) fn peak_megabytes(&self) -> Fallible<u64> {
        let pid = self.child.id().ok_or("the service is not running")?;
        let status = std::fs::read_to_string(format!("/proc/{pid}/status"))?;
        let peak = status.lines().find_map(|line| line.strip_prefix("VmHWM:")).ok_or("no VmHWM in the process status")?;
        Ok(peak.trim().trim_end_matches("kB").trim().parse::<u64>()? / 1024)
    }
}

impl Desk {
    pub(crate) fn scope(&self) -> String {
        format!("proj_{}", self.org)
    }

    pub(crate) fn ask(&self, method: Method, path: &str) -> RequestBuilder {
        self.http.request(method, format!("{}{path}", self.base)).header("x-internal-token", WEB).header("x-organization-id", self.org)
    }

    pub(crate) async fn upload(&self, file: Uuid, more: &str, body: Bytes) -> Fallible<Response> {
        self.keep(file, HOME, more, body).await
    }

    pub(crate) async fn keep(&self, file: Uuid, home: &str, more: &str, body: Bytes) -> Fallible<Response> {
        Ok(self.ask(Method::PUT, &format!("/v1/files/{file}?home={home}{more}")).header("content-type", "application/pdf").body(body).send().await?)
    }

    pub(crate) async fn declare(&self, document: Uuid, declared: &Value) -> Fallible<(StatusCode, Value)> {
        let answer = self.ask(Method::PUT, &format!("/v1/documents/{document}")).json(declared).send().await?;
        let status = answer.status();
        Ok((status, serde_json::from_slice(&answer.bytes().await?).unwrap_or(Value::Null)))
    }

    pub(crate) async fn send(&self, file: Uuid, document: Uuid, name: &str, body: Bytes) -> Proof {
        let stored = self.upload(file, "", body).await?;
        if stored.status() != StatusCode::CREATED {
            return Err(format!("upload of {name} answered {}: {}", stored.status(), stored.text().await?).into());
        }
        match self.declare(document, &searchable(file, &self.scope(), name)).await? {
            (StatusCode::OK, _) => Ok(()),
            (other, said) => Err(format!("declaring {name} answered {other}: {said}").into()),
        }
    }

    pub(crate) async fn send_all(&self, files: &[Sent], at_once: usize) -> Fallible<HashMap<Uuid, i32>> {
        let sending = files.iter().map(|sent| async move {
            self.send(sent.file, sent.document, sent.sample.name, sent.sample.bytes.clone()).await?;
            Ok::<_, Box<dyn std::error::Error + Send + Sync>>((sent.document, sent.sample.pages))
        });
        futures::stream::iter(sending).buffer_unordered(at_once).try_collect().await
    }

    async fn answered(&self, request: RequestBuilder) -> Fallible<(StatusCode, Value)> {
        let answer = request.send().await?;
        let status = answer.status();
        Ok((status, serde_json::from_slice(&answer.bytes().await?).unwrap_or(Value::Null)))
    }

    pub(crate) async fn seen(&self, document: Uuid) -> Fallible<(StatusCode, Value)> {
        self.answered(self.ask(Method::GET, &format!("/v1/documents/{document}"))).await
    }

    pub(crate) async fn file(&self, file: Uuid) -> Fallible<(StatusCode, Value)> {
        self.answered(self.ask(Method::GET, &format!("/v1/files/{file}"))).await
    }

    pub(crate) async fn usage(&self) -> Fallible<i64> {
        Ok(number_of(&self.answered(self.ask(Method::GET, "/v1/usage")).await?.1, "bytes"))
    }

    pub(crate) async fn forget(&self, file: Uuid) -> Fallible<StatusCode> {
        Ok(self.ask(Method::DELETE, &format!("/v1/files/{file}")).send().await?.status())
    }

    pub(crate) async fn forget_home(&self, home: &str) -> Fallible<StatusCode> {
        Ok(self.ask(Method::DELETE, &format!("/v1/homes/{home}")).send().await?.status())
    }

    pub(crate) async fn page(&self, file: Uuid, number: i32) -> Fallible<StatusCode> {
        Ok(self.ask(Method::GET, &format!("/v1/files/{file}/pages/{number}")).send().await?.status())
    }

    pub(crate) async fn bytes(&self, file: Uuid) -> Fallible<Bytes> {
        Ok(self.ask(Method::GET, &format!("/v1/files/{file}/bytes")).send().await?.error_for_status()?.bytes().await?)
    }
}
