use axum::body::Bytes;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, StatusCode as Answered};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use qdrant_client::qdrant::{Condition, Filter, ScrollPointsBuilder, SetPayloadPointsBuilder};
use qdrant_client::{Payload, Qdrant};
use reader::Raster;
use reqwest::{Client, Method, RequestBuilder, StatusCode};
use serde_json::{Value, json};
use service::Collection;
use sha2::{Digest as _, Sha256};
use sqlx::{AssertSqlSafe, PgPool};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{Cursor, Read};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use tokio::process::{Child, Command};
use tokio::sync::Mutex as Turn;
use uuid::Uuid;

use service::{SCORES_PATH, SPANS_PATH};
use testing::{pdf, provider, trace_store};

type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

const TOKEN: &str = "delivery-token";
const PLATFORM_KEY: &str = "delivery-platform-key";
const OFFICE_KEY: &str = "sk-office-7f3a9c2e5b1d4e8a";
const ORG: &str = "org_delivery";
const OTHER_ORG: &str = "org_elsewhere";
const OWN_KEY_ORG: &str = "org_ownkey";
const KEY_DOWN_ORG: &str = "org_keydown";
const SPENT_ORG: &str = "org_spent";
const HELD_KEY_ORG: &str = "org_heldkey";
const SPENT_KEY_ORG: &str = "org_spentkey";
const HELD_KEY: &str = "sk-held-b81d0e44c2a94f17";
const SPENT_KEY: &str = "sk-held-5c02a7f9e13b4d68";
const AT_OPENROUTER: [(&str, &str); 5] = [
    ("EMBED_BASE_URL", "http://openrouter.ai:9/api/v1"),
    ("VLM_BASE_URL", "http://openrouter.ai:9/api/v1"),
    ("DECISIONS_URL", "http://openrouter.ai:9/api/alpha/decisions"),
    ("HTTP_PROXY", OUTSIDE),
    ("NO_PROXY", "127.0.0.1,localhost"),
];
const PLATFORM: &str = "platform";
const BASE_CORPUS: &str = "base_corpus";
const OLDER_CUT: &str = "UPDATE files.document SET shown_cut = shown_cut - 1 WHERE id = $1 RETURNING shown_cut";
const SHOWN_CUT: &str = "SELECT shown_cut FROM files.document WHERE id = $1";
const TRACE_PUBLIC_KEY: &str = "pk-delivery";
const TRACE_SECRET_KEY: &str = "sk-delivery-trace";
const OUTSIDE: &str = "{outside}";
const A_MODEL_THINKS: Duration = Duration::from_millis(40);
const A_TRACE_MAY_TAKE: Duration = Duration::from_secs(10);
const DENSE_SIZE: usize = 3072;
const LOOK: Duration = Duration::from_millis(20);
const PATIENCE: Duration = Duration::from_secs(30);
const A_CONVERSION_TAKES: Duration = Duration::from_millis(400);
static ONE_INDEX_AT_A_TIME: Turn<()> = Turn::const_new(());
const XLSX: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DOCX: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const PAGES: [(&str, usize); 3] = [
    ("1 Baubeschreibung\nDas Gebaeude hat drei Geschosse und einen Keller.", 0),
    ("2 Tragwerk\nDie Decken sind aus Stahlbeton, die Waende aus Ziegel.", 0),
    ("Grundriss Erdgeschoss", 2000),
];

fn setting(name: &str) -> Fallible<String> {
    std::env::var(name).map_err(|_| {
        format!("{name} is not set: the delivery flow needs the test stores, task files:stores:up starts them and task files:test:index sets the names").into()
    })
}

fn converted() -> Vec<u8> {
    pdf::of(&[("Bericht Seite eins", 0), ("Bericht Seite zwei", 0)])
}

#[derive(Clone, Default)]
struct Outside {
    generations: Arc<AtomicUsize>,
    converted: Arc<AtomicUsize>,
    drawings: Arc<AtomicUsize>,
    keys_asked: Arc<AtomicUsize>,
    asked: Arc<Mutex<Vec<(String, String, String)>>>,
    posted: Arc<Mutex<Vec<Value>>>,
    told: Arc<Mutex<Vec<Value>>>,
    at_once: Arc<Mutex<HashMap<String, (usize, usize)>>>,
    key_down: Arc<AtomicBool>,
    key_spent: Arc<AtomicBool>,
    turned_away: Arc<AtomicUsize>,
    traced: Arc<Mutex<Vec<Value>>>,
    scored: Arc<Mutex<Vec<Value>>>,
    refused: Arc<AtomicUsize>,
    trace_posts: Arc<AtomicUsize>,
    describes_after_the_look_is_traced: Arc<AtomicBool>,
    described_before_the_look_was_traced: Arc<AtomicBool>,
}

impl Outside {
    fn generation(&self, route: &str, headers: &HeaderMap) -> String {
        let generation = format!("gen-delivery-{}", self.generations.fetch_add(1, Ordering::SeqCst));
        let shown = headers.get("authorization").and_then(|value| value.to_str().ok()).unwrap_or_default().to_owned();
        if let Ok(mut asked) = self.asked.lock() {
            asked.push((route.to_owned(), shown, generation.clone()));
        }
        generation
    }

    fn asked(&self) -> Vec<(String, String, String)> {
        self.asked.lock().map(|asked| asked.clone()).unwrap_or_default()
    }

    fn posted(&self) -> Vec<Value> {
        self.posted.lock().map(|posted| posted.clone()).unwrap_or_default()
    }

    fn booked(&self, org: &str) -> BTreeMap<String, Vec<Value>> {
        let mut booked: BTreeMap<String, Vec<Value>> = BTreeMap::new();
        for batch in self.posted().into_iter().filter(|batch| batch.get("organizationId") == Some(&json!(org))) {
            for event in batch.get("events").and_then(Value::as_array).cloned().unwrap_or_default() {
                let generation = event.get("generationId").and_then(Value::as_str).unwrap_or_default().to_owned();
                booked.entry(generation).or_default().push(json!({ "jobId": batch.get("jobId"), "activity": batch.get("activity"), "event": event }));
            }
        }
        booked
    }

    fn traced(&self) -> Vec<Value> {
        self.traced.lock().map(|traced| traced.clone()).unwrap_or_default()
    }

    fn scored(&self) -> Vec<Value> {
        self.scored.lock().map(|scored| scored.clone()).unwrap_or_default()
    }

    fn most_at_once(&self, key: &str) -> usize {
        self.at_once.lock().map_or(0, |at_once| at_once.get(&format!("Bearer {key}")).map_or(0, |(_, most)| *most))
    }

    async fn thinks(&self, headers: &HeaderMap) {
        let shown = headers.get("authorization").and_then(|value| value.to_str().ok()).unwrap_or_default().to_owned();
        if let Ok(mut at_once) = self.at_once.lock() {
            let (now, most) = at_once.entry(shown.clone()).or_default();
            *now += 1;
            *most = (*most).max(*now);
        }
        tokio::time::sleep(A_MODEL_THINKS).await;
        if let Ok(mut at_once) = self.at_once.lock() {
            at_once.entry(shown).and_modify(|(now, _)| *now -= 1);
        }
    }

    async fn described(&self, body: &Value) {
        let describes = body.pointer("/response_format/json_schema/name") == Some(&json!("depiction"));
        if !(describes && self.describes_after_the_look_is_traced.load(Ordering::SeqCst)) {
            return;
        }
        let started = Instant::now();
        while !self.traced().iter().any(|span| span.get("name") == Some(&json!("file.look"))) {
            if started.elapsed() > A_TRACE_MAY_TAKE {
                self.described_before_the_look_was_traced.store(true, Ordering::SeqCst);
                return;
            }
            tokio::time::sleep(LOOK).await;
        }
    }
}

fn with_id(mut answer: Value, id: String) -> Value {
    if let Some(fields) = answer.as_object_mut() {
        fields.insert("id".to_owned(), Value::String(id));
    }
    answer
}

async fn completions(State(outside): State<Outside>, headers: HeaderMap, Json(body): Json<Value>) -> Json<Value> {
    outside.thinks(&headers).await;
    outside.described(&body).await;
    Json(with_id(provider::chat(&provider::content(&body), "stop"), outside.generation("platform", &headers)))
}

async fn office_completions(State(outside): State<Outside>, headers: HeaderMap, Json(body): Json<Value>) -> Json<Value> {
    outside.thinks(&headers).await;
    Json(with_id(provider::chat(&provider::content(&body), "stop"), outside.generation("office", &headers)))
}

async fn decisions(State(outside): State<Outside>, headers: HeaderMap) -> Json<Value> {
    outside.thinks(&headers).await;
    Json(with_id(provider::decision(&provider::sees_a_drawing()), outside.generation("decisions", &headers)))
}

async fn embeddings(State(outside): State<Outside>, headers: HeaderMap, Json(body): Json<Value>) -> Json<Value> {
    outside.thinks(&headers).await;
    let texts: Vec<&str> = body.get("input").and_then(Value::as_array).map(|texts| texts.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    let data: Vec<Value> = texts
        .iter()
        .enumerate()
        .map(|(index, text)| {
            let seed = Sha256::digest(text.as_bytes());
            let bytes: Vec<u8> = seed.iter().cycle().take(DENSE_SIZE).flat_map(|byte| (f32::from(*byte) - 127.5).to_le_bytes()).collect();
            json!({ "object": "embedding", "index": index, "embedding": STANDARD.encode(bytes) })
        })
        .collect();
    let id = outside.generation("embeddings", &headers);
    Json(json!({ "id": id, "object": "list", "model": body.get("model"), "data": data, "usage": { "total_tokens": texts.len(), "cost": 0.00001 } }))
}

async fn convert_office(State(outside): State<Outside>, body: Bytes) -> (Answered, Vec<u8>) {
    outside.converted.fetch_add(1, Ordering::SeqCst);
    tokio::time::sleep(A_CONVERSION_TAKES).await;
    let named = ["docx", "xlsx"].iter().any(|own| String::from_utf8_lossy(&body).contains(&format!("filename=\"document.{own}\"")));
    if named { (Answered::OK, converted()) } else { (Answered::BAD_REQUEST, Vec::new()) }
}

async fn convert_drawing(State(outside): State<Outside>, headers: HeaderMap) -> (Answered, Vec<u8>) {
    outside.drawings.fetch_add(1, Ordering::SeqCst);
    if headers.get("x-internal-token").and_then(|shown| shown.to_str().ok()) != Some(TOKEN) {
        return (Answered::UNAUTHORIZED, Vec::new());
    }
    (Answered::OK, pdf::of(&[("Lageplan", 400)]))
}

async fn usage(State(outside): State<Outside>, headers: HeaderMap, Json(batch): Json<Value>) -> Answered {
    if headers.get("x-internal-token").and_then(|shown| shown.to_str().ok()) != Some(TOKEN) {
        return Answered::UNAUTHORIZED;
    }
    let first = outside.posted.lock().map(|mut posted| {
        posted.push(batch);
        posted.len() == 1
    });
    if first.unwrap_or(false) { Answered::BAD_GATEWAY } else { Answered::ACCEPTED }
}

async fn refuse_a_spent_key(State(outside): State<Outside>, request: Request, next: Next) -> Response {
    let shown = request.headers().get("authorization").and_then(|value| value.to_str().ok());
    if shown != Some(&format!("Bearer {SPENT_KEY}")) || !outside.key_spent.load(Ordering::SeqCst) {
        return next.run(request).await;
    }
    outside.turned_away.fetch_add(1, Ordering::SeqCst);
    let refusal = json!({ "error": { "code": 403, "message": "Key limit exceeded", "metadata": { "limit_source": "openrouter_key_limit" } } });
    (Answered::FORBIDDEN, Json(refusal)).into_response()
}

async fn credential(State(outside): State<Outside>, headers: HeaderMap, query: axum::extract::RawQuery) -> (Answered, Json<Value>) {
    outside.keys_asked.fetch_add(1, Ordering::SeqCst);
    if headers.get("x-internal-token").and_then(|shown| shown.to_str().ok()) != Some(TOKEN) {
        return (Answered::UNAUTHORIZED, Json(Value::Null));
    }
    let base = headers.get("host").and_then(|host| host.to_str().ok()).map(|host| format!("http://{host}/office/v1")).unwrap_or_default();
    let asks = |org: &str| query.0.as_deref() == Some(&format!("organizationId={org}"));
    if asks(KEY_DOWN_ORG) && outside.key_down.load(Ordering::SeqCst) {
        return (Answered::SERVICE_UNAVAILABLE, Json(Value::Null));
    }
    if asks(OWN_KEY_ORG) || asks(KEY_DOWN_ORG) {
        return (
            Answered::OK,
            Json(json!({ "credential": { "id": "cred_1", "provider": "custom", "baseUrl": base, "apiKey": OFFICE_KEY, "keyFingerprint": "abcd" } })),
        );
    }
    let held = [(HELD_KEY_ORG, HELD_KEY), (SPENT_KEY_ORG, SPENT_KEY)].into_iter().find(|(org, _)| asks(org));
    let platform_key = held.map(|(_, key)| json!({ "apiKey": key, "keyFingerprint": "abcd" }));
    (Answered::OK, Json(json!({ "credential": null, "platformKey": platform_key })))
}

async fn allowance(headers: HeaderMap, query: axum::extract::RawQuery) -> (Answered, Json<Value>) {
    if headers.get("x-internal-token").and_then(|shown| shown.to_str().ok()) != Some(TOKEN) {
        return (Answered::UNAUTHORIZED, Json(Value::Null));
    }
    (Answered::OK, Json(json!({ "spent": query.0.as_deref() == Some(&format!("organizationId={SPENT_ORG}")) })))
}

fn trace_store_admits(headers: &HeaderMap) -> bool {
    let shown = format!("Basic {}", STANDARD.encode(format!("{TRACE_PUBLIC_KEY}:{TRACE_SECRET_KEY}")));
    headers.get("authorization").and_then(|value| value.to_str().ok()) == Some(&shown)
}

async fn exported(State(outside): State<Outside>, headers: HeaderMap, export: Bytes) -> Answered {
    if !trace_store_admits(&headers) {
        return Answered::UNAUTHORIZED;
    }
    outside.trace_posts.fetch_add(1, Ordering::SeqCst);
    match (trace_store::spans(&export), outside.traced.lock()) {
        (Ok(spans), Ok(mut traced)) => {
            traced.extend(spans);
            Answered::OK
        }
        _ => Answered::BAD_REQUEST,
    }
}

async fn ingestion(State(outside): State<Outside>, headers: HeaderMap, Json(body): Json<Value>) -> (Answered, Json<Value>) {
    if !trace_store_admits(&headers) {
        return (Answered::UNAUTHORIZED, Json(Value::Null));
    }
    let answer = trace_store::ingested(&body);
    outside.refused.fetch_add(answer.get("errors").and_then(Value::as_array).map_or(0, Vec::len), Ordering::SeqCst);
    if let (Ok(mut scored), Some(events)) = (outside.scored.lock(), body.get("batch").and_then(Value::as_array)) {
        scored.extend(events.iter().cloned());
    }
    (Answered::MULTI_STATUS, Json(answer))
}

async fn changed(State(outside): State<Outside>, Json(body): Json<Value>) -> Answered {
    if let (Ok(mut told), Some(documents)) = (outside.told.lock(), body.get("documents").and_then(Value::as_array)) {
        told.extend(documents.iter().cloned());
    }
    Answered::NO_CONTENT
}

struct World {
    http: Client,
    base: String,
    bucket_at: String,
    database: PgPool,
    log: String,
    outside: Outside,
    _service: Child,
}

impl World {
    async fn open(more: &[(&'static str, &str)]) -> Fallible<Self> {
        let control_url = setting("FILES_FLOW_DATABASE_URL")?;
        let endpoint = setting("FILES_FLOW_S3_ENDPOINT")?;
        let run = Uuid::new_v4().simple().to_string();
        let (server, _) = control_url.rsplit_once('/').ok_or("FILES_FLOW_DATABASE_URL names no database")?;
        let control = PgPool::connect(&control_url).await?;
        sqlx::query(AssertSqlSafe(format!("CREATE DATABASE delivery_{run}"))).execute(&control).await?;
        let database = PgPool::connect(&format!("{server}/delivery_{run}")).await?;
        let http = Client::new();
        let bucket = format!("delivery-{run}");
        let bucket_at = format!("{endpoint}/{bucket}");
        http.put(&bucket_at).send().await?.error_for_status()?;
        let outside = Outside::default();
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let outside_at = format!("http://{}", listener.local_addr()?);
        let routes = Router::new()
            .route("/api/v1/embeddings", post(embeddings))
            .route("/api/v1/chat/completions", post(completions))
            .route("/office/v1/chat/completions", post(office_completions))
            .route("/api/alpha/decisions", post(decisions))
            .route("/forms/libreoffice/convert", post(convert_office))
            .route("/v1/renditions/dxf", post(convert_drawing))
            .route("/api/internal/usage", post(usage))
            .route("/api/internal/llm-credential", get(credential))
            .route("/api/internal/ingest-allowance", get(allowance))
            .route(SPANS_PATH, post(exported))
            .route(SCORES_PATH, post(ingestion))
            .route("/changed", post(changed))
            .layer(middleware::from_fn_with_state(outside.clone(), refuse_a_spent_key))
            .with_state(outside.clone());
        tokio::spawn(async move { axum::serve(listener, routes).await });
        let port = std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port();
        let log = format!("{}/delivery-{run}.log", env!("CARGO_TARGET_TMPDIR"));
        let written = std::fs::File::create(&log)?;
        let more: Vec<_> = more.iter().map(|(name, value)| (*name, value.replace(OUTSIDE, &outside_at))).collect();
        let settings = [
            ("FILES_DATABASE_URL", format!("{server}/delivery_{run}")),
            ("FILES_CALLBACK_TOKEN", TOKEN.to_owned()),
            ("FILES_CALLER_KEY", testing::CALLER_KEY.to_owned()),
            ("FILES_S3_ENDPOINT", endpoint),
            ("FILES_S3_BUCKET", bucket),
            ("FILES_S3_ACCESS_KEY", "delivery".to_owned()),
            ("FILES_S3_SECRET_KEY", "delivery".to_owned()),
            ("FILES_LISTEN", format!("127.0.0.1:{port}")),
            ("FILES_PATIENCE", "0.02".to_owned()),
            ("QDRANT_GRPC_URL", setting("FILES_INDEX_QDRANT_URL")?),
            ("REDIS_URL", setting("FILES_INDEX_REDIS_URL")?),
            ("EMBED_BASE_URL", format!("{outside_at}/api/v1")),
            ("OPENROUTER_API_KEY", PLATFORM_KEY.to_owned()),
            ("VLM_BASE_URL", format!("{outside_at}/api/v1")),
            ("DECISIONS_URL", format!("{outside_at}/api/alpha/decisions")),
            ("FILES_CHANGES_URL", format!("{outside_at}/changed")),
            ("FRONTEND_INTERNAL_URL", outside_at.clone()),
            ("BYOK_ALLOW_PRIVATE_BASE_URLS", "true".to_owned()),
            ("GOTENBERG_URL", outside_at.clone()),
            ("BACKEND_URL", outside_at),
        ];
        let mut command = Command::new(env!("CARGO_BIN_EXE_files"));
        command.env_clear().envs(settings).envs(more).stdout(written.try_clone()?).stderr(written).kill_on_drop(true);
        let world = Self { http, base: format!("http://127.0.0.1:{port}"), bucket_at, database, log, outside, _service: command.spawn()? };
        let started = Instant::now();
        while !world.http.get(format!("{}/readyz", world.base)).send().await.is_ok_and(|answer| answer.status() == StatusCode::NO_CONTENT) {
            assert!(started.elapsed() < PATIENCE, "the service did not come up");
            tokio::time::sleep(LOOK).await;
        }
        Ok(world)
    }

    fn ask(&self, method: Method, path: &str) -> RequestBuilder {
        self.ask_as(ORG, method, path)
    }

    fn ask_as(&self, org: &str, method: Method, path: &str) -> RequestBuilder {
        self.http.request(method, format!("{}{path}", self.base)).bearer_auth(testing::caller_token(org, "web"))
    }

    async fn upload(&self, org: &str, id: Uuid, media: &str, bytes: Vec<u8>) -> Fallible<()> {
        let answer = self.ask_as(org, Method::PUT, &format!("/v1/files/{id}?home=project:one")).header("content-type", media).body(bytes).send().await?;
        assert_eq!(answer.status(), StatusCode::CREATED, "{}", answer.text().await?);
        Ok(())
    }

    async fn refusal(&self, request: RequestBuilder) -> Fallible<(StatusCode, String)> {
        let answer = request.send().await?;
        let status = answer.status();
        let body: Value = answer.json().await.unwrap_or(Value::Null);
        Ok((status, body.get("error").and_then(Value::as_str).unwrap_or_default().to_owned()))
    }

    async fn objects(&self) -> Fallible<Vec<String>> {
        let listing = self.http.get(format!("{}?list-type=2", self.bucket_at)).send().await?.error_for_status()?.text().await?;
        Ok(listing.split("<Key>").skip(1).filter_map(|rest| rest.split_once("</Key>")).map(|(key, _)| key.to_owned()).collect())
    }

    async fn until(&self, what: &str, mut reached: impl AsyncFnMut() -> Fallible<bool>) -> Fallible<()> {
        let started = Instant::now();
        while !reached().await? {
            assert!(started.elapsed() < PATIENCE, "{what} was not reached");
            tokio::time::sleep(LOOK).await;
        }
        Ok(())
    }

    async fn settled(&self, org: &str, id: Uuid, state: &str) -> Fallible<Value> {
        let started = Instant::now();
        loop {
            let document: Value = self.ask_as(org, Method::GET, &format!("/v1/documents/{id}")).send().await?.json().await?;
            if document.get("state").and_then(Value::as_str) == Some(state) {
                return Ok(document);
            }
            assert!(started.elapsed() < PATIENCE, "document {id} did not become {state}: {document}");
            tokio::time::sleep(LOOK).await;
        }
    }

    async fn searchable_without_a_wait(&self, org: &str, id: Uuid) -> Fallible<()> {
        self.until("the document is searchable", async || {
            let document: Value = self.ask_as(org, Method::GET, &format!("/v1/documents/{id}")).send().await?.json().await?;
            let state = document.get("state").and_then(Value::as_str);
            assert_ne!(state, Some("waiting"), "another office's spent key held it back: {document}");
            Ok(state == Some("searchable"))
        })
        .await
    }

    async fn read(&self, org: &str, name: &str, media: &str, bytes: Vec<u8>) -> Fallible<Uuid> {
        self.read_in(org, &format!("proj_{}", Uuid::new_v4().simple()), name, media, bytes).await
    }

    async fn read_in(&self, org: &str, scope: &str, name: &str, media: &str, bytes: Vec<u8>) -> Fallible<Uuid> {
        let (file, document) = (Uuid::new_v4(), Uuid::new_v4());
        self.upload(org, file, media, bytes).await?;
        let declared = json!({ "file": file, "scope": scope, "name": name, "wanted": "searchable", "reading": { "screening": { "check": "off" } } });
        self.ask_as(org, Method::PUT, &format!("/v1/documents/{document}")).json(&declared).send().await?.error_for_status()?;
        Ok(document)
    }

    async fn close(self) -> Fallible<()> {
        for org in [ORG, OTHER_ORG, OWN_KEY_ORG, KEY_DOWN_ORG, SPENT_ORG, HELD_KEY_ORG, SPENT_KEY_ORG, PLATFORM] {
            self.ask_as(org, Method::DELETE, "/v1/homes/project:one").send().await?.error_for_status()?;
        }
        self.until("every object, kept forms and thumbnails too, is erased", async || Ok(self.objects().await?.is_empty())).await?;
        self.http.delete(&self.bucket_at).send().await?.error_for_status()?;
        Ok(())
    }
}

fn long_side(jpeg: &[u8]) -> Fallible<u32> {
    assert!(jpeg.starts_with(&[0xFF, 0xD8, 0xFF]), "not a JPEG");
    let picture = Raster::decode(jpeg)?;
    Ok(picture.width().max(picture.height()))
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_hands_out_ranges_links_pdf_forms_pictures_and_zips() -> Fallible<()> {
    let world = World::open(&[]).await?;
    let (pdf, docx, drawing, notes) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
    let bytes = pdf::of(&PAGES);
    let size = bytes.len();
    world.upload(ORG, pdf, "application/pdf", bytes.clone()).await?;
    world.upload(ORG, docx, DOCX, b"PK\x03\x04 a word file".to_vec()).await?;
    world.upload(ORG, drawing, "application/dxf", b"0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n".to_vec()).await?;
    world.upload(ORG, notes, "text/plain", b"nur Text".to_vec()).await?;

    let whole = world.ask(Method::GET, &format!("/v1/files/{pdf}/bytes")).send().await?;
    assert_eq!((whole.status(), whole.headers().get("accept-ranges").and_then(|value| value.to_str().ok())), (StatusCode::OK, Some("bytes")));
    for (asked, from, to) in [("bytes=10-29", 10, 30), ("bytes=-5", size - 5, size), (&format!("bytes={}-", size - 7), size - 7, size)] {
        let part = world.ask(Method::GET, &format!("/v1/files/{pdf}/bytes")).header("range", asked).send().await?;
        assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT, "{asked}");
        let range = part.headers().get("content-range").and_then(|value| value.to_str().ok()).map(str::to_owned);
        assert_eq!(range, Some(format!("bytes {from}-{}/{size}", to - 1)), "{asked}");
        assert_eq!(part.bytes().await?.as_ref(), bytes.get(from..to).ok_or("no such slice")?, "{asked}");
    }
    let beyond = world.ask(Method::GET, &format!("/v1/files/{pdf}/bytes")).header("range", format!("bytes={size}-")).send().await?;
    assert_eq!(beyond.status(), StatusCode::RANGE_NOT_SATISFIABLE);
    assert_eq!(beyond.headers().get("content-range").and_then(|value| value.to_str().ok()), Some(format!("bytes */{size}").as_str()));

    let asked = json!({ "name": "Grundriß EG.pdf", "seconds": 600 });
    let link: Value = world.ask(Method::POST, &format!("/v1/files/{pdf}/link")).json(&asked).send().await?.error_for_status()?.json().await?;
    let url = link.get("url").and_then(Value::as_str).ok_or("no url")?;
    assert!(url.starts_with(&world.bucket_at), "the browser reaches the object store at its public address: {url}");
    let fetched = Client::new().get(url).send().await?;
    assert_eq!(fetched.status(), StatusCode::OK);
    let named = fetched.headers().get("content-disposition").and_then(|value| value.to_str().ok()).unwrap_or_default().to_owned();
    assert_eq!(named, "attachment; filename=\"Grundri_ EG.pdf\"; filename*=UTF-8''Grundri%C3%9F%20EG.pdf");
    assert_eq!(fetched.bytes().await?.as_ref(), bytes.as_slice(), "a link fetched without any header returns the file");
    let (status, error) = world.refusal(world.ask(Method::POST, &format!("/v1/files/{pdf}/link")).json(&json!({ "name": "x", "seconds": 0 }))).await?;
    assert_eq!((status, error.as_str()), (StatusCode::UNPROCESSABLE_ENTITY, "bad_request"));

    let twice = [docx, docx].map(|id| world.ask(Method::GET, &format!("/v1/files/{id}/bytes?form=pdf")).send());
    let [first, second] = twice;
    let (first, second) = tokio::join!(first, second);
    let (first, second) = (first?, second?);
    assert_eq!((first.status(), second.status()), (StatusCode::OK, StatusCode::OK));
    assert_eq!(first.headers().get("content-type").and_then(|value| value.to_str().ok()), Some("application/pdf"));
    assert_eq!((first.bytes().await?, second.bytes().await?), (Bytes::from(converted()), Bytes::from(converted())));
    assert_eq!(world.outside.converted.load(Ordering::SeqCst), 1, "an Office file's PDF form is made once for two requests at once");
    let pdf_link: Value = world
        .ask(Method::POST, &format!("/v1/files/{docx}/link"))
        .json(&json!({ "form": "pdf", "name": "Bericht.pdf", "inline": true, "seconds": 60 }))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let viewed = Client::new().get(pdf_link.get("url").and_then(Value::as_str).ok_or("no url")?).send().await?;
    assert_eq!(viewed.headers().get("content-type").and_then(|value| value.to_str().ok()), Some("application/pdf"));
    assert!(viewed.headers().get("content-disposition").and_then(|value| value.to_str().ok()).is_some_and(|named| named.starts_with("inline;")));
    assert_eq!(viewed.bytes().await?, Bytes::from(converted()));
    let drawn = world.ask(Method::GET, &format!("/v1/files/{drawing}/bytes?form=pdf")).send().await?;
    assert_eq!(drawn.status(), StatusCode::OK);
    assert!(drawn.bytes().await?.starts_with(b"%PDF-"), "a DXF's PDF form comes from the drawing converter");
    let (status, error) = world.refusal(world.ask(Method::GET, &format!("/v1/files/{notes}/bytes?form=pdf"))).await?;
    assert_eq!((status, error.as_str()), (StatusCode::NOT_FOUND, "no_such_form"));

    for (id, asked) in [(pdf, 400), (docx, 400)] {
        let thumbnail = world.ask(Method::GET, &format!("/v1/files/{id}/thumbnail")).send().await?.error_for_status()?;
        assert_eq!(thumbnail.headers().get("content-type").and_then(|value| value.to_str().ok()), Some("image/jpeg"));
        assert_eq!(long_side(&thumbnail.bytes().await?)?, asked);
    }
    assert_eq!(world.outside.converted.load(Ordering::SeqCst), 1, "the thumbnail of an Office file is drawn from its kept PDF form");
    let kept = world.objects().await?;
    assert_eq!(kept.iter().filter(|key| key.ends_with(".thumb.jpg")).count(), 2, "a thumbnail is kept once made: {kept:?}");
    let picture = world.ask(Method::GET, &format!("/v1/files/{pdf}/pages/3/picture?long_side=500")).send().await?.error_for_status()?;
    assert_eq!(long_side(&picture.bytes().await?)?, 500);
    let (status, error) = world.refusal(world.ask(Method::GET, &format!("/v1/files/{pdf}/pages/9/picture"))).await?;
    assert_eq!((status, error.as_str()), (StatusCode::NOT_FOUND, "no_such_form"));
    let corner =
        world.ask(Method::GET, &format!("/v1/files/{pdf}/pages/1/picture?long_side=300&x=0&y=0&width=0.5&height=0.25")).send().await?.error_for_status()?;
    let corner = Raster::decode(&corner.bytes().await?)?;
    assert_eq!(corner.width().max(corner.height()), 300, "a part is drawn at the asked long side");
    assert!(corner.width() > corner.height(), "half the width by a quarter of the height of a letter page is a wide box");
    let words: Value = world.ask(Method::GET, &format!("/v1/files/{pdf}/pages/1/words")).send().await?.error_for_status()?.json().await?;
    let printed: Vec<&str> = words.get("words").and_then(Value::as_array).into_iter().flatten().filter_map(|word| word.get("text")?.as_str()).collect();
    assert!(printed.iter().any(|text| text.contains("Baubeschreibung")), "{words}");
    assert_eq!((words.get("width"), words.get("height"), words.get("unit")), (Some(&json!(612.0)), Some(&json!(792.0)), Some(&json!(1.0))), "{words}");
    let top = world.ask(Method::GET, &format!("/v1/files/{pdf}/pages/1/words?x=0&y=0&width=1&height=0.2")).send().await?.error_for_status()?;
    let top: Value = top.json().await?;
    let bottom: Value =
        world.ask(Method::GET, &format!("/v1/files/{pdf}/pages/1/words?x=0&y=0.5&width=1&height=0.5")).send().await?.error_for_status()?.json().await?;
    let count = |answer: &Value| answer.get("words").and_then(Value::as_array).map_or(0, Vec::len);
    assert_eq!((count(&top), count(&bottom)), (printed.len(), 0), "a part answers the words whose centre lies in it: {top} {bottom}");
    assert_eq!(bottom.get("printed"), words.get("printed"), "and counts every word of the page");
    for asked in ["x=0.5", "x=0.9&y=0&width=0.2&height=0.1", "x=0&y=0&width=0&height=0.1"] {
        for route in ["words", "picture"] {
            let (status, error) = world.refusal(world.ask(Method::GET, &format!("/v1/files/{pdf}/pages/1/{route}?{asked}"))).await?;
            assert_eq!((status, error.as_str()), (StatusCode::BAD_REQUEST, "bad_request"), "{route}?{asked}");
        }
    }
    let (status, error) = world.refusal(world.ask(Method::GET, &format!("/v1/files/{pdf}/pages/9/words"))).await?;
    assert_eq!((status, error.as_str()), (StatusCode::NOT_FOUND, "no_such_form"));
    let (status, error) = world.refusal(world.ask(Method::GET, &format!("/v1/files/{notes}/pages/1/words"))).await?;
    assert_eq!((status, error.as_str()), (StatusCode::NOT_FOUND, "no_such_form"));

    let objects_before = world.objects().await?.len();
    let loose = world.ask(Method::POST, "/v1/pdf?name=Entwurf.docx").header("content-type", DOCX).body(b"PK\x03\x04 a draft".to_vec()).send().await?;
    assert_eq!(loose.status(), StatusCode::OK);
    assert_eq!(loose.bytes().await?, Bytes::from(converted()));
    assert_eq!(
        (world.outside.converted.load(Ordering::SeqCst), world.objects().await?.len()),
        (2, objects_before),
        "loose bytes are converted, nothing is kept"
    );

    let list = Uuid::new_v4();
    world.upload(ORG, list, XLSX, b"PK\x03\x04 a list".to_vec()).await?;
    world.ask(Method::GET, &format!("/v1/files/{list}/thumbnail")).send().await?.error_for_status()?;
    let by_sheets = world.objects().await?.into_iter().filter(|key| key.contains(".whole-sheets.")).count();
    assert_eq!(by_sheets, 2, "a spreadsheet keeps its form and its thumbnail apart from those printed on pages before");

    let slow = Uuid::new_v4();
    world.upload(ORG, slow, DOCX, b"PK\x03\x04 a long report".to_vec()).await?;
    let left = world.ask(Method::GET, &format!("/v1/files/{slow}/bytes?form=pdf")).timeout(A_CONVERSION_TAKES / 2).send().await;
    assert!(left.is_err_and(|error| error.is_timeout()), "the caller left before the form was made");
    world
        .until("the form nobody waited for", async || Ok(world.objects().await?.iter().any(|key| key.contains(&slow.to_string()) && key.ends_with(".pdf"))))
        .await?;

    let wanted =
        json!({ "entries": [{ "file": pdf, "path": "Pläne/EG.pdf" }, { "file": docx, "path": "Text/Bericht.docx" }, { "file": pdf, "path": "Kopie/EG.pdf" }] });
    let packed = world.ask(Method::POST, "/v1/zip").json(&wanted).send().await?.error_for_status()?;
    assert_eq!(packed.headers().get("content-type").and_then(|value| value.to_str().ok()), Some("application/zip"));
    let mut archive = zip::ZipArchive::new(Cursor::new(packed.bytes().await?.to_vec()))?;
    let mut held = BTreeMap::new();
    for at in 0..archive.len() {
        let mut entry = archive.by_index(at)?;
        let name = entry.name()?.into_owned();
        let mut found = Vec::new();
        entry.read_to_end(&mut found)?;
        held.insert(name, found);
    }
    let expected = BTreeMap::from([
        ("Kopie/EG.pdf".to_owned(), bytes.clone()),
        ("Pläne/EG.pdf".to_owned(), bytes.clone()),
        ("Text/Bericht.docx".to_owned(), b"PK\x03\x04 a word file".to_vec()),
    ]);
    assert_eq!(held, expected, "a ZIP holds the named files under the named paths");
    let foreign = Uuid::new_v4();
    world.upload(OTHER_ORG, foreign, "application/pdf", bytes.clone()).await?;
    let (status, error) = world
        .refusal(world.ask(Method::POST, "/v1/zip").json(&json!({ "entries": [{ "file": pdf, "path": "a.pdf" }, { "file": foreign, "path": "b.pdf" }] })))
        .await?;
    assert_eq!((status, error.as_str()), (StatusCode::NOT_FOUND, "no_such_file"), "a ZIP holds only files of the calling organisation");
    let (status, error) = world.refusal(world.ask(Method::POST, "/v1/zip").json(&json!({ "entries": [{ "file": pdf, "path": "../a.pdf" }] }))).await?;
    assert_eq!((status, error.as_str()), (StatusCode::UNPROCESSABLE_ENTITY, "bad_request"));

    world.close().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_a_read_books_each_model_call_once_and_uses_the_office_key_only_in_memory() -> Fallible<()> {
    let _turn = ONE_INDEX_AT_A_TIME.lock().await;
    let world = World::open(&[]).await?;
    let qdrant = Qdrant::from_url(&setting("FILES_INDEX_QDRANT_URL")?).skip_compatibility_check().build()?;
    forget_collections(&qdrant).await?;
    let run = Uuid::new_v4().simple().to_string();
    let scope = format!("proj_{run}");
    let declared = |file: Uuid| json!({ "file": file, "scope": scope, "name": "Baubeschreibung.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } });

    let (file, document) = (Uuid::new_v4(), Uuid::new_v4());
    world.upload(ORG, file, "application/pdf", pdf::of(&PAGES)).await?;
    world.ask(Method::PUT, &format!("/v1/documents/{document}")).json(&declared(file)).send().await?.error_for_status()?;
    world.settled(ORG, document, "searchable").await?;
    let platform_calls: BTreeSet<String> = world.outside.asked().into_iter().map(|(_, _, generation)| generation).collect();
    assert!(platform_calls.len() >= 4, "a decision, a description, the document and the embeddings were asked: {platform_calls:?}");
    let booked = |org: &str| world.outside.booked(org);
    world
        .until("every model call is booked after the first post was refused", async || {
            Ok(world.outside.posted().len() >= 2 && booked(ORG).keys().cloned().collect::<BTreeSet<_>>() == platform_calls)
        })
        .await?;
    let repeated = booked(ORG).values().filter(|posts| posts.len() > 1).count();
    assert!(repeated > 0, "the refused post was posted again");
    for (generation, posts) in booked(ORG) {
        assert!(posts.windows(2).all(|pair| pair.first() == pair.get(1)), "a repeat carries the same event: {generation}");
        let first = posts.first().ok_or("no post")?;
        assert_eq!((first.get("jobId"), first.get("activity")), (Some(&json!(document.to_string())), Some(&json!("ingest"))));
        assert_eq!(first.pointer("/event/isByok"), Some(&json!(false)));
    }
    world
        .until("nothing is left to book", async || Ok(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM files.spent").fetch_one(&world.database).await? == 0))
        .await?;

    let before = world.outside.asked().len();
    let (own_file, own_document) = (Uuid::new_v4(), Uuid::new_v4());
    world.upload(OWN_KEY_ORG, own_file, "application/pdf", pdf::of(&PAGES)).await?;
    world.ask_as(OWN_KEY_ORG, Method::PUT, &format!("/v1/documents/{own_document}")).json(&declared(own_file)).send().await?.error_for_status()?;
    world.settled(OWN_KEY_ORG, own_document, "searchable").await?;
    let asked: Vec<(String, String, String)> = world.outside.asked().into_iter().skip(before).collect();
    let by = |route: &str| asked.iter().filter(|(asked, _, _)| asked == route).map(|(_, shown, _)| shown.clone()).collect::<Vec<_>>();
    assert!(!by("office").is_empty(), "the office's provider is asked: {asked:?}");
    assert!(by("office").iter().all(|shown| *shown == format!("Bearer {OFFICE_KEY}")), "with the office's key: {asked:?}");
    assert!(by("platform").is_empty() && by("decisions").is_empty(), "no reading call goes to the platform's provider: {asked:?}");
    assert!(by("embeddings").iter().all(|shown| *shown == format!("Bearer {PLATFORM_KEY}")), "embedding stays on the platform's key: {asked:?}");
    let own_calls: BTreeSet<String> = asked.iter().map(|(_, _, generation)| generation.clone()).collect();
    world.until("the office's calls are booked", async || Ok(booked(OWN_KEY_ORG).keys().cloned().collect::<BTreeSet<_>>() == own_calls)).await?;
    for (route, _, generation) in &asked {
        let posts = booked(OWN_KEY_ORG).remove(generation).unwrap_or_default();
        let first = posts.first().ok_or("not booked")?;
        assert_eq!(first.pointer("/event/isByok"), Some(&json!(route == "office")), "{route} {generation}");
    }

    let mut written = std::fs::read_to_string(&world.log)?;
    for table in sqlx::query_scalar::<_, String>("SELECT table_name::text FROM information_schema.tables WHERE table_schema = 'files'")
        .fetch_all(&world.database)
        .await?
    {
        let rows: Option<String> =
            sqlx::query_scalar(AssertSqlSafe(format!("SELECT string_agg(t::text, ' ') FROM files.\"{table}\" t"))).fetch_one(&world.database).await?;
        written.push_str(&rows.unwrap_or_default());
    }
    for key in world.objects().await? {
        written.push_str(&String::from_utf8_lossy(&world.http.get(format!("{}/{key}", world.bucket_at)).send().await?.bytes().await?));
    }
    let shown = Filter::must([Condition::matches("document_id", own_document.to_string())]);
    let points = qdrant.scroll(ScrollPointsBuilder::new(Collection::Office.alias()).filter(shown).limit(100).with_payload(true)).await?;
    assert!(!points.result.is_empty());
    written.push_str(&format!("{:?}", points.result));
    written.push_str(&serde_json::to_string(&world.outside.posted())?);
    written.push_str(&serde_json::to_string(&world.outside.told.lock().map(|told| told.clone()).unwrap_or_default())?);
    assert!(written.contains("Baubeschreibung") && written.contains(&own_document.to_string()), "what was searched is what the service wrote");
    assert!(!written.contains(OFFICE_KEY), "the office's key is in no log, table, object, index entry, booking or told change");
    assert!(world.outside.keys_asked.load(Ordering::SeqCst) >= 2, "the key is pulled when a read starts");

    forget_collections(&qdrant).await?;
    world.close().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_a_base_corpus_read_and_its_cut_again_book_every_model_call_to_the_platform() -> Fallible<()> {
    let _turn = ONE_INDEX_AT_A_TIME.lock().await;
    let world = World::open(&[]).await?;
    let qdrant = Qdrant::from_url(&setting("FILES_INDEX_QDRANT_URL")?).skip_compatibility_check().build()?;
    forget_collections(&qdrant).await?;
    let generations = |asked: &[(String, String, String)]| asked.iter().map(|(_, _, generation)| generation.clone()).collect::<BTreeSet<_>>();
    let booked_to_the_platform = || world.outside.booked(PLATFORM).keys().cloned().collect::<BTreeSet<_>>();

    let document = world.read_in(PLATFORM, BASE_CORPUS, "OIB-Richtlinie 2.pdf", "application/pdf", pdf::of(&PAGES)).await?;
    world.settled(PLATFORM, document, "searchable").await?;
    let read = world.outside.asked();
    assert!(read.iter().any(|(route, _, _)| route == "embeddings"), "the base corpus read embedded its passages: {read:?}");
    let read_calls = generations(&read);
    world.until("every model call of the base corpus read is booked to the platform", async || Ok(booked_to_the_platform() == read_calls)).await?;

    let otherwise_cut = Payload::try_from(json!({ "text": "Derselbe Absatz, wie ihn ein älterer Schnitt ließ." }))?;
    let of_document = Filter::must([Condition::matches("document_id", document.to_string())]);
    qdrant.set_payload(SetPayloadPointsBuilder::new(Collection::Corpus.alias(), otherwise_cut).points_selector(of_document).wait(true)).await?;
    let cut: (Option<i32>,) = sqlx::query_as(SHOWN_CUT).bind(document).fetch_one(&world.database).await?;
    let older: (Option<i32>,) = sqlx::query_as(OLDER_CUT).bind(document).fetch_one(&world.database).await?;
    assert_ne!(older.0, cut.0, "the document is marked as cut by an older version");
    world
        .until("the sweep cut the base corpus document again", async || {
            let now: (Option<i32>,) = sqlx::query_as(SHOWN_CUT).bind(document).fetch_one(&world.database).await?;
            Ok(now.0 == cut.0)
        })
        .await?;
    let cut_again = world.outside.asked().split_off(read.len());
    assert!(!cut_again.is_empty() && cut_again.iter().all(|(route, _, _)| route == "embeddings"), "cutting again embeds and asks nothing else: {cut_again:?}");
    let every_call = generations(&world.outside.asked());
    world.until("every embedding of the cut again is booked to the platform", async || Ok(booked_to_the_platform() == every_call)).await?;
    for (generation, posts) in world.outside.booked(PLATFORM) {
        let first = posts.first().ok_or("no post")?;
        assert_eq!((first.get("jobId"), first.get("activity")), (Some(&json!(document.to_string())), Some(&json!("ingest"))), "{generation}");
        assert_eq!(first.pointer("/event/isByok"), Some(&json!(false)), "{generation}");
    }
    world
        .until("nothing is left to book", async || Ok(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM files.spent").fetch_one(&world.database).await? == 0))
        .await?;

    forget_collections(&qdrant).await?;
    world.close().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_a_word_file_and_a_dxf_become_passages_through_their_pdf_forms() -> Fallible<()> {
    let _turn = ONE_INDEX_AT_A_TIME.lock().await;
    let world = World::open(&[]).await?;
    let qdrant = Qdrant::from_url(&setting("FILES_INDEX_QDRANT_URL")?).skip_compatibility_check().build()?;
    forget_collections(&qdrant).await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let kinds = [
        ("Bericht.docx", DOCX, b"PK\x03\x04 a word file".to_vec(), "Bericht Seite zwei"),
        ("Lageplan.dxf", "application/dxf", b"0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n".to_vec(), "Lageplan"),
    ];
    for (name, media, bytes, said) in kinds {
        let (file, document) = (Uuid::new_v4(), Uuid::new_v4());
        world.upload(ORG, file, media, bytes).await?;
        let declared = json!({ "file": file, "scope": scope, "name": name, "wanted": "searchable", "reading": { "screening": { "check": "off" } } });
        world.ask(Method::PUT, &format!("/v1/documents/{document}")).json(&declared).send().await?.error_for_status()?;
        let found = world.settled(ORG, document, "searchable").await?;
        let passages = found.get("passages").and_then(Value::as_u64).unwrap_or(0);
        assert!(passages > 0, "{name}: {found}");
        let shown = Filter::must([Condition::matches("document_id", document.to_string())]);
        let points = qdrant.scroll(ScrollPointsBuilder::new(Collection::Office.alias()).filter(shown).limit(100).with_payload(true)).await?;
        assert_eq!(points.result.len() as u64, passages, "{name}");
        let texts: Vec<String> = points.result.iter().filter_map(|point| point.payload.get("text").and_then(|text| text.as_str()).cloned()).collect();
        assert!(texts.iter().any(|text| text.contains(said)), "{name} is found by what its PDF form says: {texts:?}");
    }
    assert_eq!(world.outside.converted.load(Ordering::SeqCst), 1, "the Word file went through the Office converter");
    assert!(world.outside.drawings.load(Ordering::SeqCst) >= 1, "the DXF went through the drawing converter");
    forget_collections(&qdrant).await?;
    world.close().await
}

fn scan() -> Fallible<Vec<u8>> {
    Ok(reader::Pdf::open(pdf::of(&[("Baustelle", 0)]))?.render(1, 1240)?.jpeg(80)?)
}

fn sent_by(asked: &[(String, String, String)], route: &str) -> Vec<String> {
    asked.iter().filter(|(asked, _, _)| asked == route).map(|(_, shown, _)| shown.clone()).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_every_model_call_is_traced_as_it_finishes_with_its_office_and_where_it_ran() -> Fallible<()> {
    let _turn = ONE_INDEX_AT_A_TIME.lock().await;
    let traces = [("LANGFUSE_HOST", OUTSIDE), ("LANGFUSE_PUBLIC_KEY", TRACE_PUBLIC_KEY), ("LANGFUSE_SECRET_KEY", TRACE_SECRET_KEY)];
    let world = World::open(&traces).await?;
    let qdrant = Qdrant::from_url(&setting("FILES_INDEX_QDRANT_URL")?).skip_compatibility_check().build()?;
    forget_collections(&qdrant).await?;
    world.outside.describes_after_the_look_is_traced.store(true, Ordering::SeqCst);
    let document = world.read(ORG, "Baubeschreibung.pdf", "application/pdf", pdf::of(&PAGES)).await?;
    world.settled(ORG, document, "searchable").await?;
    assert!(
        !world.outside.described_before_the_look_was_traced.load(Ordering::SeqCst),
        "the look at a page is in the trace store before the description of that page is answered"
    );
    let calls = world.outside.asked().len();
    let said = |span: &Value, key: &str| span.get("attributes").and_then(|said| said.get(key)).cloned().unwrap_or(Value::Null);
    let traced_calls =
        || -> Vec<Value> { world.outside.traced().into_iter().filter(|span| said(span, "langfuse.observation.type") == json!("generation")).collect() };
    let reads = |outcome: &str| -> Vec<Value> {
        let read = |span: &Value| span.get("name") == Some(&json!("file-read")) && said(span, "langfuse.trace.metadata.outcome") == json!(outcome);
        world.outside.traced().into_iter().filter(read).collect()
    };
    world
        .until("every model call and the outcome of the read are traced", async || Ok(traced_calls().len() == calls && !reads("searchable").is_empty()))
        .await?;
    let (generations, read) = (traced_calls(), reads("searchable").into_iter().next().ok_or("no read")?);
    let names: BTreeSet<&str> = generations.iter().filter_map(|generation| generation.get("name").and_then(Value::as_str)).collect();
    assert_eq!(names, BTreeSet::from(["file.embed", "file.look", "file.describe", "file.understand"]), "embedding is a generation like the others");
    let traces: BTreeSet<&str> = generations.iter().filter_map(|generation| generation.get("traceId").and_then(Value::as_str)).collect();
    assert_eq!(traces, BTreeSet::from([read.get("traceId").and_then(Value::as_str).unwrap_or_default()]), "one trace per read");
    assert!(generations.iter().all(|generation| generation.get("parentSpanId") == read.get("spanId")), "every call is under its read");
    for generation in &generations {
        let metadata = |field: &str| said(generation, &format!("langfuse.observation.metadata.{field}"));
        assert_eq!(
            (metadata("organization_id"), metadata("processing_location"), metadata("subprocessor"), metadata("processing_location_compliant")),
            (json!(ORG), json!("unknown"), json!("unknown"), json!(false)),
            "a call names its office and where it was processed, and a stand-in address is placed nowhere: {generation}"
        );
        assert_eq!(said(generation, "langfuse.trace.metadata.organization_id"), json!(ORG));
    }
    let scored = world.outside.scored();
    assert_eq!(scored.len(), 1, "one residency score per endpoint and trace: {scored:?}");
    assert!(
        scored
            .iter()
            .all(|score| score.pointer("/body/name") == Some(&json!("processing-location-compliant")) && score.pointer("/body/value") == Some(&json!(0)))
    );
    assert!(scored.iter().all(|score| score.pointer("/body/traceId") == read.get("traceId")), "{scored:?}");
    assert_eq!(world.outside.refused.load(Ordering::SeqCst), 0, "the trace store, like Langfuse v4, takes scores only at its ingestion endpoint");
    assert_eq!(said(&read, "langfuse.trace.metadata.model_calls"), json!(calls));
    assert!(world.outside.trace_posts.load(Ordering::SeqCst) >= 2, "a read is traced in more than one request");
    let traced = serde_json::to_string(&(world.outside.traced(), world.outside.scored()))?;
    assert!(!traced.contains(PLATFORM_KEY), "no key reaches the trace store");
    for line in PAGES.iter().flat_map(|(text, _)| text.lines()) {
        assert!(!traced.contains(line), "a call names its file and never carries a page's text: {line}");
    }
    let (told, embeds) =
        (world.settled(ORG, document, "searchable").await?, || traced_calls().iter().filter(|seen| seen.get("name") == Some(&json!("file.embed"))).count());
    let renamed = json!({ "file": told.get("file"), "scope": told.get("scope"), "name": "Baubeschreibung Mai.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } });
    world.ask_as(ORG, Method::PUT, &format!("/v1/documents/{document}")).json(&renamed).send().await?.error_for_status()?;
    let (traced, embedded) = (reads("searchable").len(), embeds());
    world.until("a rename's embedding is traced in a read of its own", async || Ok(reads("searchable").len() > traced && embeds() > embedded)).await?;
    forget_collections(&qdrant).await?;
    world.close().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_an_office_key_that_cannot_be_fetched_waits_and_is_never_replaced_by_the_platform_key() -> Fallible<()> {
    let _turn = ONE_INDEX_AT_A_TIME.lock().await;
    let world = World::open(&[]).await?;
    let qdrant = Qdrant::from_url(&setting("FILES_INDEX_QDRANT_URL")?).skip_compatibility_check().build()?;
    forget_collections(&qdrant).await?;
    world.outside.key_down.store(true, Ordering::SeqCst);
    let document = world.read(KEY_DOWN_ORG, "Baubeschreibung.pdf", "application/pdf", pdf::of(&PAGES)).await?;
    let waiting = world.settled(KEY_DOWN_ORG, document, "waiting").await?;
    assert_eq!(waiting.get("reason"), Some(&json!("key_unreachable")), "{waiting}");
    assert_eq!(world.outside.asked(), Vec::new(), "no model is asked while the office's key is unknown");
    world.outside.key_down.store(false, Ordering::SeqCst);
    world.settled(KEY_DOWN_ORG, document, "searchable").await?;
    let asked = world.outside.asked();
    assert!(!sent_by(&asked, "office").is_empty(), "the failed fetch was not remembered as an answer: {asked:?}");
    assert!(sent_by(&asked, "office").iter().all(|shown| *shown == format!("Bearer {OFFICE_KEY}")), "{asked:?}");
    assert!(sent_by(&asked, "platform").is_empty() && sent_by(&asked, "decisions").is_empty(), "{asked:?}");
    forget_collections(&qdrant).await?;
    world.close().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_an_office_without_a_decision_model_has_its_scans_transcribed_and_its_plans_described() -> Fallible<()> {
    let _turn = ONE_INDEX_AT_A_TIME.lock().await;
    let world = World::open(&[]).await?;
    let qdrant = Qdrant::from_url(&setting("FILES_INDEX_QDRANT_URL")?).skip_compatibility_check().build()?;
    forget_collections(&qdrant).await?;
    let scan = world.read(OWN_KEY_ORG, "Scan.jpg", "image/jpeg", scan()?).await?;
    let plans = world.read(OWN_KEY_ORG, "Baubeschreibung.pdf", "application/pdf", pdf::of(&PAGES)).await?;
    let covered = |document: &Value| -> Vec<Value> {
        ["pages", "text", "transcribed", "drawings", "drawings_read", "not_read"]
            .iter()
            .map(|count| document.pointer(&format!("/learned/coverage/{count}")).cloned().unwrap_or(Value::Null))
            .collect()
    };
    let scan = world.settled(OWN_KEY_ORG, scan, "searchable").await?;
    assert_eq!(covered(&scan), [1, 0, 1, 0, 0, 0].map(|count| json!(count)), "a picture page is transcribed: {scan}");
    let plans = world.settled(OWN_KEY_ORG, plans, "searchable").await?;
    assert_eq!(covered(&plans), [3, 2, 0, 1, 1, 0].map(|count| json!(count)), "a page of linework is described: {plans}");
    let asked = world.outside.asked();
    assert!(sent_by(&asked, "decisions").is_empty() && sent_by(&asked, "platform").is_empty(), "the platform decides and reads nothing: {asked:?}");
    forget_collections(&qdrant).await?;
    world.close().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_model_calls_on_one_key_are_capped_however_many_pages_ask() -> Fallible<()> {
    let _turn = ONE_INDEX_AT_A_TIME.lock().await;
    let world = World::open(&[("FILES_MODEL_CALLS_PER_KEY", "2")]).await?;
    let qdrant = Qdrant::from_url(&setting("FILES_INDEX_QDRANT_URL")?).skip_compatibility_check().build()?;
    forget_collections(&qdrant).await?;
    let plans = [("Grundriss", 2000); 8];
    let document = world.read(ORG, "Plaene.pdf", "application/pdf", pdf::of(&plans)).await?;
    world.settled(ORG, document, "searchable").await?;
    assert!(sent_by(&world.outside.asked(), "decisions").len() >= 8, "eight pages were looked at");
    assert_eq!(world.outside.most_at_once(PLATFORM_KEY), 2, "the cap is reached and never passed");
    forget_collections(&qdrant).await?;
    world.close().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_an_office_whose_allowance_is_spent_is_not_read_until_it_has_allowance_again() -> Fallible<()> {
    let _turn = ONE_INDEX_AT_A_TIME.lock().await;
    let world = World::open(&[]).await?;
    let qdrant = Qdrant::from_url(&setting("FILES_INDEX_QDRANT_URL")?).skip_compatibility_check().build()?;
    forget_collections(&qdrant).await?;
    let document = world.read(SPENT_ORG, "Baubeschreibung.pdf", "application/pdf", pdf::of(&PAGES)).await?;
    let waiting = world.settled(SPENT_ORG, document, "waiting").await?;
    assert_eq!(waiting.get("reason"), Some(&json!("allowance_spent")), "{waiting}");
    assert_eq!(world.outside.asked(), Vec::new(), "no model and no embedding is paid for an office without allowance");
    forget_collections(&qdrant).await?;
    world.close().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_delivery_each_office_pays_on_the_key_held_for_it_and_a_spent_one_holds_back_no_other() -> Fallible<()> {
    let _turn = ONE_INDEX_AT_A_TIME.lock().await;
    let world = World::open(&AT_OPENROUTER).await?;
    let qdrant = Qdrant::from_url(&setting("FILES_INDEX_QDRANT_URL")?).skip_compatibility_check().build()?;
    forget_collections(&qdrant).await?;
    let pdf = || pdf::of(&PAGES);
    let shown_since = |before: usize| world.outside.asked().split_off(before);
    let all_on = |asked: &[(String, String, String)], key: &str| {
        asked.iter().any(|(route, _, _)| route == "embeddings") && asked.iter().all(|(_, shown, _)| *shown == format!("Bearer {key}"))
    };

    let document = world.read(HELD_KEY_ORG, "Baubeschreibung.pdf", "application/pdf", pdf()).await?;
    world.settled(HELD_KEY_ORG, document, "searchable").await?;
    let held = shown_since(0);
    assert!(all_on(&held, HELD_KEY) && held.iter().any(|(route, _, _)| route == "decisions"), "reading and embedding: {held:?}");

    let outdated = async |document: Uuid| -> Fallible<()> {
        let otherwise_cut = Payload::try_from(json!({ "text": "Derselbe Absatz, wie ihn ein älterer Schnitt ließ." }))?;
        let of_document = Filter::must([Condition::matches("document_id", document.to_string())]);
        qdrant.set_payload(SetPayloadPointsBuilder::new(Collection::Office.alias(), otherwise_cut).points_selector(of_document).wait(true)).await?;
        let _: (Option<i32>,) = sqlx::query_as(OLDER_CUT).bind(document).fetch_one(&world.database).await?;
        Ok(())
    };
    let before = world.outside.asked().len();
    outdated(document).await?;
    world.until("the sweep embeds the office's document again", async || Ok(world.outside.asked().len() > before)).await?;
    assert!(all_on(&shown_since(before), HELD_KEY), "cut again on the office's key: {:?}", shown_since(before));

    let read_before = world.read(SPENT_KEY_ORG, "Lageplan.pdf", "application/pdf", pdf()).await?;
    world.settled(SPENT_KEY_ORG, read_before, "searchable").await?;
    world.outside.key_spent.store(true, Ordering::SeqCst);
    let spent = world.read(SPENT_KEY_ORG, "Baubeschreibung.pdf", "application/pdf", pdf()).await?;
    let waiting = world.settled(SPENT_KEY_ORG, spent, "waiting").await?;
    assert_eq!(waiting.get("reason"), Some(&json!("provider_refused_payment")), "{waiting}");
    assert!(world.outside.turned_away.load(Ordering::SeqCst) > 0);

    let turned_away = world.outside.turned_away.load(Ordering::SeqCst);
    outdated(read_before).await?;
    world.until("the sweep tries the spent office's document", async || Ok(world.outside.turned_away.load(Ordering::SeqCst) > turned_away)).await?;
    let before = world.outside.asked().len();
    outdated(document).await?;
    world.until("the sweep goes on with another office's document", async || Ok(world.outside.asked().len() > before)).await?;
    assert!(all_on(&shown_since(before), HELD_KEY), "{:?}", shown_since(before));

    for (org, scope, key) in [(HELD_KEY_ORG, "proj_held", HELD_KEY), (ORG, "proj_shared", PLATFORM_KEY), (PLATFORM, BASE_CORPUS, PLATFORM_KEY)] {
        let before = world.outside.asked().len();
        let other = world.read_in(org, scope, "Statik.pdf", "application/pdf", pdf::of(&[(scope, 0)])).await?;
        world.searchable_without_a_wait(org, other).await?;
        assert!(all_on(&shown_since(before), key), "{org} {scope}: {:?}", shown_since(before));
    }

    let before = world.outside.asked().len();
    world.outside.key_spent.store(false, Ordering::SeqCst);
    world.settled(SPENT_KEY_ORG, spent, "searchable").await?;
    assert!(all_on(&shown_since(before), SPENT_KEY), "read on its own office's key once it has budget: {:?}", shown_since(before));

    world
        .until("nothing is left to book", async || Ok(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM files.spent").fetch_one(&world.database).await? == 0))
        .await?;
    let posted = serde_json::to_string(&world.outside.posted())?;
    assert!(posted.contains("\"isByok\":false") && !posted.contains("\"isByok\":true"), "a key we hold for an office is not its own key");
    let log = std::fs::read_to_string(&world.log)?;
    assert!([HELD_KEY, SPENT_KEY].iter().all(|key| !log.contains(key) && !posted.contains(key)), "no key is written anywhere");

    forget_collections(&qdrant).await?;
    world.close().await
}

async fn forget_collections(qdrant: &Qdrant) -> Fallible<()> {
    for collection in qdrant.list_collections().await?.collections {
        if Collection::ALL.iter().any(|known| collection.name.starts_with(known.alias())) {
            qdrant.delete_collection(collection.name).await?;
        }
    }
    Ok(())
}
