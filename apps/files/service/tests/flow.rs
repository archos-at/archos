use axum::extract::State;
use axum::http::{HeaderMap, StatusCode as Answered};
use axum::routing::post;
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use qdrant_client::Qdrant;
use qdrant_client::qdrant::{Condition, CountPointsBuilder, Filter, ScrollPointsBuilder};
use reqwest::{Client, Method, RequestBuilder, StatusCode};
use serde_json::{Value, json};
use service::domain::Org;
use service::index::Collection;
use service::store::TenantBuckets;
use sha2::{Digest as _, Sha256};
use sqlx::{AssertSqlSafe, PgPool};
use std::io::{Cursor, Write};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use tokio::process::{Child, Command};
use tokio::sync::Mutex as Turn;
use uuid::Uuid;
use zip::write::SimpleFileOptions;

mod stand_in;
use stand_in::pdf_of;

type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

const TOKEN: &str = "flow-token";
const WEB: &str = "flow-web";
const AGENT: &str = "flow-agent";
const ORG: &str = "org_flow";
const DENSE_SIZE: usize = 3072;
const LOOK: Duration = Duration::from_millis(20);
const PATIENCE: Duration = Duration::from_secs(30);
const STROKES_OF_A_PLAN: usize = 2000;
const A_MODEL_THINKS: Duration = Duration::from_millis(200);
const A_MODEL_STALLS: Duration = Duration::from_secs(120);
const A_DEPLOY_ALLOWS: Duration = Duration::from_secs(10);
const XLSX: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

static ONE_AT_A_TIME: Turn<()> = Turn::const_new(());

const PAGES: [(&str, usize); 4] = [
    ("1 Brandschutz\nDie Trennwand zum Treppenraum ist feuerbestaendig auszufuehren.", 0),
    ("2 Rettungswege\nDer zweite Rettungsweg fuehrt ueber die Aussentreppe im Hof.", 0),
    ("3 Loeschwasser\nDie Loeschwasserversorgung erfolgt ueber den Hydranten in der Schulstrasse.", 0),
    ("Grundriss Erdgeschoss", STROKES_OF_A_PLAN),
];

fn setting(name: &str) -> Fallible<String> {
    std::env::var(name).map_err(|_| {
        format!("{name} is not set: the flow test needs the test stores, task files:stores:up starts them and task files:test:index sets the names").into()
    })
}

fn workbook(rows: &[&[&str]]) -> Fallible<Vec<u8>> {
    let cells = |row: usize, cells: &[&str]| -> String {
        let columns = ["A", "B", "C", "D"];
        let written = cells.iter().zip(columns).map(|(value, column)| format!(r#"<c r="{column}{row}" t="inlineStr"><is><t>{value}</t></is></c>"#));
        format!(r#"<row r="{row}">{}</row>"#, written.collect::<String>())
    };
    let sheet: String = rows.iter().zip(1..).map(|(row, at)| cells(at, row)).collect();
    let parts = [
        ("[Content_Types].xml", r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>"#.to_owned()),
        ("_rels/.rels", r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#.to_owned()),
        ("xl/workbook.xml", r#"<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Kosten" sheetId="1" r:id="rId1"/></sheets></workbook>"#.to_owned()),
        ("xl/_rels/workbook.xml.rels", r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#.to_owned()),
        ("xl/worksheets/sheet1.xml", format!(r#"<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{sheet}</sheetData></worksheet>"#)),
    ];
    let mut packed = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, text) in parts {
        packed.start_file(name, SimpleFileOptions::default())?;
        packed.write_all(text.as_bytes())?;
    }
    Ok(packed.finish()?.into_inner())
}

fn photo() -> Fallible<Vec<u8>> {
    Ok(reader::Pdf::open(pdf_of(&[("Baustelle", 0)]))?.render(1, 320)?.jpeg(80)?)
}

#[derive(Clone)]
struct Outside {
    embedded: Arc<AtomicUsize>,
    decided: Arc<AtomicUsize>,
    answered: Arc<Mutex<Vec<String>>>,
    told: Arc<Mutex<Vec<Value>>>,
    described_before_stalling: Arc<AtomicUsize>,
    down: Arc<AtomicBool>,
}

impl Default for Outside {
    fn default() -> Self {
        Self {
            embedded: Arc::default(),
            decided: Arc::default(),
            answered: Arc::default(),
            told: Arc::default(),
            described_before_stalling: Arc::new(AtomicUsize::new(usize::MAX)),
            down: Arc::default(),
        }
    }
}

impl Outside {
    fn answered(&self, shape: &str) -> usize {
        self.answered.lock().map_or(0, |answered| answered.iter().filter(|one| *one == shape).count())
    }
}

async fn completions(State(outside): State<Outside>, Json(body): Json<Value>) -> (Answered, Json<Value>) {
    let shape = body.pointer("/response_format/json_schema/name").and_then(Value::as_str).unwrap_or("text");
    let described = outside.answered.lock().map_or(0, |mut answered| {
        answered.push(shape.to_owned());
        answered.iter().filter(|one| *one == "depiction").count()
    });
    if shape == "depiction" && described > outside.described_before_stalling.load(Ordering::SeqCst) {
        tokio::time::sleep(A_MODEL_STALLS).await;
    }
    tokio::time::sleep(A_MODEL_THINKS).await;
    (Answered::OK, Json(stand_in::chat(&stand_in::content(&body), "stop")))
}

async fn decisions(State(outside): State<Outside>) -> (Answered, Json<Value>) {
    outside.decided.fetch_add(1, Ordering::SeqCst);
    if outside.down.load(Ordering::SeqCst) {
        return (Answered::SERVICE_UNAVAILABLE, Json(json!({ "error": { "message": "down" } })));
    }
    (Answered::OK, Json(stand_in::decision(&stand_in::sees_a_drawing())))
}

async fn embeddings(State(outside): State<Outside>, Json(body): Json<Value>) -> Json<Value> {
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
    Json(json!({ "object": "list", "model": body.get("model"), "data": data, "usage": { "total_tokens": texts.len(), "cost": 0.0 } }))
}

async fn changed(State(outside): State<Outside>, headers: HeaderMap, Json(body): Json<Value>) -> Answered {
    if headers.get("x-internal-token").and_then(|shown| shown.to_str().ok()) != Some(TOKEN) {
        return Answered::UNAUTHORIZED;
    }
    if let (Ok(mut told), Some(documents)) = (outside.told.lock(), body.get("documents").and_then(Value::as_array)) {
        told.extend(documents.iter().cloned());
    }
    Answered::NO_CONTENT
}

struct World {
    http: Client,
    base: String,
    bucket_at: String,
    endpoint: String,
    tenant_buckets: TenantBuckets,
    qdrant: Qdrant,
    database: String,
    outside: Outside,
    service: Child,
}

impl World {
    async fn open() -> Fallible<Self> {
        Self::open_with(Outside::default(), &[]).await
    }

    async fn open_with(outside: Outside, more: &[(&str, &str)]) -> Fallible<Self> {
        let control_url = setting("FILES_FLOW_DATABASE_URL")?;
        let endpoint = setting("FILES_FLOW_S3_ENDPOINT")?;
        let qdrant_url = setting("FILES_INDEX_QDRANT_URL")?;
        let run = Uuid::new_v4().simple().to_string();
        let (server, _) = control_url.rsplit_once('/').ok_or("FILES_FLOW_DATABASE_URL names no database")?;
        let control = PgPool::connect(&control_url).await?;
        sqlx::query(AssertSqlSafe(format!("CREATE DATABASE flow_{run}"))).execute(&control).await?;
        let http = Client::new();
        forget_buckets(&http, &endpoint).await?;
        let bucket = format!("flow-{run}");
        let bucket_at = format!("{endpoint}/{bucket}");
        let tenant_prefix = format!("flow-{}-", run.get(..8).ok_or("the run is named by 32 characters")?);
        let tenant_buckets = TenantBuckets::prefixed(&tenant_prefix).ok_or("the flow prefix is a bucket prefix")?;
        http.put(&bucket_at).send().await?.error_for_status()?;
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let outside_at = format!("http://{}", listener.local_addr()?);
        let routes = Router::new()
            .route("/api/v1/embeddings", post(embeddings))
            .route("/api/v1/chat/completions", post(completions))
            .route("/api/alpha/decisions", post(decisions))
            .route("/changed", post(changed))
            .with_state(outside.clone());
        tokio::spawn(async move { axum::serve(listener, routes).await });
        let port = std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port();
        let log = std::fs::File::create(format!("{}/flow-{run}.log", env!("CARGO_TARGET_TMPDIR")))?;
        let settings = [
            ("FILES_DATABASE_URL", format!("{server}/flow_{run}")),
            ("INTERNAL_API_TOKEN", TOKEN.to_owned()),
            ("FILES_WEB_TOKEN", WEB.to_owned()),
            ("FILES_AGENT_TOKEN", AGENT.to_owned()),
            ("FILES_S3_ENDPOINT", endpoint.clone()),
            ("FILES_S3_BUCKET", bucket),
            ("FILES_TENANT_BUCKET_PREFIX", tenant_prefix),
            ("FILES_S3_ACCESS_KEY", "flow".to_owned()),
            ("FILES_S3_SECRET_KEY", "flow".to_owned()),
            ("FILES_LISTEN", format!("127.0.0.1:{port}")),
            ("FILES_PATIENCE", "0.02".to_owned()),
            ("QDRANT_GRPC_URL", qdrant_url.clone()),
            ("REDIS_URL", setting("FILES_INDEX_REDIS_URL")?),
            ("EMBED_BASE_URL", format!("{outside_at}/api/v1")),
            ("OPENROUTER_API_KEY", "flow-key".to_owned()),
            ("VLM_BASE_URL", format!("{outside_at}/api/v1")),
            ("DECISIONS_URL", format!("{outside_at}/api/alpha/decisions")),
            ("FILES_CHANGES_URL", format!("{outside_at}/changed")),
        ];
        let mut command = Command::new(env!("CARGO_BIN_EXE_files"));
        command.env_clear().envs(settings).envs(more.iter().copied()).stdout(log.try_clone()?).stderr(log).kill_on_drop(true);
        let qdrant = Qdrant::from_url(&qdrant_url).skip_compatibility_check().build()?;
        forget_collections(&qdrant).await?;
        let database = format!("{server}/flow_{run}");
        let world =
            Self { http, base: format!("http://127.0.0.1:{port}"), bucket_at, endpoint, tenant_buckets, qdrant, database, outside, service: command.spawn()? };
        let started = Instant::now();
        while !world.http.get(format!("{}/readyz", world.base)).send().await.is_ok_and(|answer| answer.status() == StatusCode::NO_CONTENT) {
            assert!(started.elapsed() < PATIENCE, "the service did not come up");
            tokio::time::sleep(LOOK).await;
        }
        Ok(world)
    }

    fn ask(&self, method: Method, path: &str) -> RequestBuilder {
        self.ask_as(WEB, method, path)
    }

    fn ask_as(&self, token: &str, method: Method, path: &str) -> RequestBuilder {
        self.ask_for(token, ORG, method, path)
    }

    fn ask_for(&self, token: &str, org: &str, method: Method, path: &str) -> RequestBuilder {
        self.http.request(method, format!("{}{path}", self.base)).header("x-internal-token", token).header("x-organization-id", org)
    }

    async fn answer(&self, request: RequestBuilder) -> Fallible<(StatusCode, Value)> {
        let answer = request.send().await?;
        let status = answer.status();
        let body = answer.bytes().await?;
        Ok((status, serde_json::from_slice(&body).unwrap_or(Value::Null)))
    }

    async fn upload(&self, id: Uuid, home: &str, more: &str, bytes: Vec<u8>) -> Fallible<(StatusCode, Value)> {
        self.upload_as(id, home, more, "application/pdf", bytes).await
    }

    async fn upload_as(&self, id: Uuid, home: &str, more: &str, media: &str, bytes: Vec<u8>) -> Fallible<(StatusCode, Value)> {
        self.answer(self.ask(Method::PUT, &format!("/v1/files/{id}?home={home}{more}")).header("content-type", media).body(bytes)).await
    }

    async fn stored(&self, media: &str, bytes: Vec<u8>) -> Fallible<Uuid> {
        let file = Uuid::new_v4();
        let (status, stored) = self.upload_as(file, "project:kinds", "", media, bytes).await?;
        assert_eq!(status, StatusCode::CREATED, "{stored}");
        Ok(file)
    }

    async fn refused(&self, id: Uuid, declared: Value) -> Fallible<Value> {
        let (status, refusal) = self.answer(self.ask(Method::PUT, &format!("/v1/documents/{id}")).json(&declared)).await?;
        assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::BAD_REQUEST, "bad_request"), "declaring {id}: {refusal}");
        Ok(refusal)
    }

    fn asked(&self) -> (usize, usize, usize) {
        (self.outside.decided.load(Ordering::SeqCst), self.outside.answered("depiction"), self.outside.answered("document_facts"))
    }

    async fn row<T: for<'r> sqlx::FromRow<'r, sqlx::postgres::PgRow> + Send + Unpin>(&self, query: &str, document: Uuid) -> Fallible<T> {
        let database = PgPool::connect(&self.database).await?;
        let row = sqlx::query_as(AssertSqlSafe(query.to_owned())).bind(document).fetch_one(&database).await?;
        database.close().await;
        Ok(row)
    }

    async fn asked_to_stop(&mut self) -> Fallible<Duration> {
        let pid = self.service.id().ok_or("the service is not running")?;
        let asked = Instant::now();
        Command::new("kill").arg("-TERM").arg(pid.to_string()).status().await?;
        tokio::time::timeout(A_DEPLOY_ALLOWS, self.service.wait()).await.map_err(|_| "the service did not stop within the time a deploy allows")??;
        Ok(asked.elapsed())
    }

    async fn rows(&self, document: Uuid) -> Fallible<i64> {
        let database = PgPool::connect(&self.database).await?;
        let rows = sqlx::query_scalar("SELECT count(*) FROM files.document WHERE id = $1").bind(document).fetch_one(&database).await?;
        database.close().await;
        Ok(rows)
    }

    async fn closed(self) -> Fallible<()> {
        assert_eq!(self.ask(Method::DELETE, "/v1/homes/project:kinds").send().await?.status(), StatusCode::NO_CONTENT);
        self.until("the bytes are erased", async || Ok(self.objects_left().await? == 0)).await?;
        self.http.delete(&self.bucket_at).send().await?.error_for_status()?;
        forget_collections(&self.qdrant).await
    }

    async fn declare(&self, id: Uuid, declared: Value) -> Fallible<Value> {
        let (status, document) = self.answer(self.ask(Method::PUT, &format!("/v1/documents/{id}")).json(&declared)).await?;
        assert_eq!(status, StatusCode::OK, "declaring {id}: {document}");
        Ok(document)
    }

    async fn settled(&self, id: Uuid, state: &str) -> Fallible<Value> {
        let started = Instant::now();
        loop {
            let (_, document) = self.answer(self.ask(Method::GET, &format!("/v1/documents/{id}"))).await?;
            if document.get("state").and_then(Value::as_str) == Some(state) {
                return Ok(document);
            }
            assert!(started.elapsed() < PATIENCE, "document {id} did not become {state}: {document}");
            tokio::time::sleep(LOOK).await;
        }
    }

    async fn found_while_read(&self, id: Uuid) -> Fallible<Value> {
        let started = Instant::now();
        loop {
            let (_, document) = self.answer(self.ask(Method::GET, &format!("/v1/documents/{id}"))).await?;
            let state = text_of(&document, "state");
            if state == "reading" && number_of(&document, "searchable_passages") > 0 {
                return Ok(document);
            }
            assert!(state != "searchable" && started.elapsed() < PATIENCE, "document {id} was never found while it was read: {document}");
            tokio::time::sleep(LOOK).await;
        }
    }

    async fn until(&self, what: &str, mut reached: impl AsyncFnMut() -> Fallible<bool>) -> Fallible<()> {
        let started = Instant::now();
        while !reached().await? {
            assert!(started.elapsed() < PATIENCE, "{what} was not reached");
            tokio::time::sleep(LOOK).await;
        }
        Ok(())
    }

    fn of(scope: &str, document: Uuid) -> Filter {
        Filter::must([Condition::matches("scope", scope.to_owned()), Condition::matches("document_id", document.to_string())])
    }

    async fn points(&self, scope: &str, document: Uuid) -> Fallible<u64> {
        let counted = self.qdrant.count(CountPointsBuilder::new("piloti_office").filter(Self::of(scope, document)).exact(true)).await;
        Ok(counted.ok().and_then(|counted| counted.result).map_or(0, |result| result.count))
    }

    async fn drawings(&self, scope: &str, document: Uuid) -> Fallible<u64> {
        let drawn =
            Filter { must: [Self::of(scope, document).must, vec![Condition::matches("content_type", "drawing".to_owned())]].concat(), ..Filter::default() };
        Ok(self.qdrant.count(CountPointsBuilder::new("piloti_office").filter(drawn).exact(true)).await?.result.map_or(0, |result| result.count))
    }

    async fn file_names(&self, scope: &str, document: Uuid) -> Fallible<Vec<String>> {
        let found = self.qdrant.scroll(ScrollPointsBuilder::new("piloti_office").filter(Self::of(scope, document)).limit(100).with_payload(true)).await?;
        Ok(found.result.iter().filter_map(|point| point.payload.get("file_name").and_then(|name| name.as_str()).map(ToOwned::to_owned)).collect())
    }

    async fn payload(&self, scope: &str, document: Uuid, field: &str) -> Fallible<Value> {
        let found = self.qdrant.scroll(ScrollPointsBuilder::new("piloti_office").filter(Self::of(scope, document)).limit(1).with_payload(true)).await?;
        Ok(found.result.first().and_then(|point| point.payload.get(field)).map_or(Value::Null, |value| Value::from(value.clone())))
    }

    async fn objects_left(&self) -> Fallible<usize> {
        let listing = self.http.get(format!("{}?list-type=2", self.bucket_at)).send().await?.error_for_status()?.text().await?;
        Ok(listing.matches("<Key>").count())
    }

    fn told_found_while_read(&self, document: Uuid) -> bool {
        let id = document.to_string();
        let found_while_read = |told: &Value| text_of(told, "id") == id && text_of(told, "state") == "reading" && number_of(told, "searchable_passages") > 0;
        self.outside.told.lock().is_ok_and(|told| told.iter().any(found_while_read))
    }

    fn told_drawing_read(&self, document: Uuid) -> bool {
        let id = document.to_string();
        let progressed = |told: &Value| {
            let progress = |name: &str| told.pointer(&format!("/progress/{name}")).cloned().unwrap_or(Value::Null);
            text_of(told, "id") == id
                && text_of(told, "state") == "reading"
                && progress("drawings_read") == json!(1)
                && progress("summary_pending") == json!(true)
        };
        self.outside.told.lock().is_ok_and(|told| told.iter().any(progressed))
    }

    fn told(&self, document: Uuid, state: &str) -> bool {
        let id = document.to_string();
        let said = |told: &Value, name: &str, value: &str| told.get(name).and_then(Value::as_str) == Some(value);
        self.outside.told.lock().is_ok_and(|told| told.iter().any(|told| said(told, "id", &id) && said(told, "state", state)))
    }
}

async fn forget_collections(qdrant: &Qdrant) -> Fallible<()> {
    for alias in qdrant.list_aliases().await?.aliases {
        if Collection::ALL.iter().any(|collection| collection.alias() == alias.alias_name) {
            qdrant.delete_collection(alias.collection_name).await?;
        }
    }
    Ok(())
}

fn named<'a>(xml: &'a str, tag: &str) -> Vec<&'a str> {
    let (open, close) = (format!("<{tag}>"), format!("</{tag}>"));
    xml.split(open.as_str()).skip(1).filter_map(|rest| rest.split_once(close.as_str()).map(|(name, _)| name)).collect()
}

async fn forget_buckets(http: &Client, endpoint: &str) -> Fallible<()> {
    let buckets = http.get(endpoint).send().await?.error_for_status()?.text().await?;
    for bucket in named(&buckets, "Name").into_iter().filter(|bucket| bucket.starts_with("flow-")) {
        let objects = http.get(format!("{endpoint}/{bucket}?list-type=2")).send().await?.error_for_status()?.text().await?;
        for key in named(&objects, "Key") {
            http.delete(format!("{endpoint}/{bucket}/{key}")).send().await?.error_for_status()?;
        }
        http.delete(format!("{endpoint}/{bucket}")).send().await?.error_for_status()?;
    }
    Ok(())
}

fn text_of(value: &Value, name: &str) -> String {
    value.get(name).and_then(Value::as_str).unwrap_or_default().to_owned()
}

fn number_of(value: &Value, name: &str) -> i64 {
    value.get(name).and_then(Value::as_i64).unwrap_or(-1)
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_file_is_kept_found_moved_hidden_and_forgotten() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let run = Uuid::new_v4().simple().to_string();
    let (here, there) = (format!("proj_{run}_a"), format!("proj_{run}_b"));
    let (file, copy, first, second) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
    let bytes = pdf_of(&PAGES);
    let size = bytes.len() as i64;

    let (status, stored) = world.upload(file, "project:one", "", bytes.clone()).await?;
    assert_eq!(status, StatusCode::CREATED, "{stored}");
    assert_eq!(number_of(&stored, "size"), size);
    assert_eq!(text_of(&stored, "sha256"), hex::encode(Sha256::digest(&bytes)));
    let (status, again) = world.upload(file, "project:one", "", bytes.clone()).await?;
    assert_eq!((status, text_of(&again, "error").as_str()), (StatusCode::CONFLICT, "already_stored"));
    let (status, refused) = world.upload(Uuid::new_v4(), "project:one", &format!("&limit={}", 2 * size - 1), bytes.clone()).await?;
    assert_eq!((status, text_of(&refused, "error").as_str(), number_of(&refused, "used")), (StatusCode::INSUFFICIENT_STORAGE, "over_limit", size));
    let (_, usage) = world.answer(world.ask(Method::GET, "/v1/usage")).await?;
    assert_eq!(number_of(&usage, "bytes"), size, "a refused upload leaves nothing behind: {usage}");

    let as_document = |scope: &str, name: &str, folder: &str, wanted: &str, round: u32| json!({ "file": file, "scope": scope, "name": name, "folder": folder, "wanted": wanted, "round": round, "reading": { "screening": { "check": "off" } } });
    let declared = as_document(&here, "Brandschutzkonzept.pdf", "Planung/Brandschutz", "searchable", 0);
    let asked = world.declare(first, declared.clone()).await?;
    let early = world.found_while_read(first).await?;
    assert!(number_of(&early, "searchable_passages") >= 4, "the text of a file is found while the models still read it: {early}");
    let found = world.settled(first, "searchable").await?;
    assert!(world.told_drawing_read(first), "the listener heard how far the read had come: a plan read, the summary still to come");
    assert!(world.told_found_while_read(first), "the listener hears that the text is found before the models finish, not with the next look of the teller");
    assert_eq!(number_of(&found, "searchable_passages"), number_of(&early, "searchable_passages") + 1, "the description of the plan comes on top");
    let passages = number_of(&found, "passages");
    assert_eq!(number_of(&found, "pages"), 4);
    assert!(passages >= 4, "{found}");
    assert_eq!(world.points(&here, first).await?, passages as u64);
    assert_eq!(world.drawings(&here, first).await?, 1, "what the model saw on the plan is a passage of its own");
    let learned = |path: &str| found.pointer(&format!("/learned{path}")).cloned().unwrap_or(Value::Null);
    assert_eq!((learned("/coverage/pages"), learned("/coverage/drawings_read"), learned("/coverage/not_read")), (json!(4), json!(1), json!(0)), "{found}");
    assert_eq!(learned("/document/facts/title"), json!("Brandschutzkonzept Neubau Hort"), "{found}");
    let asked_once = (world.outside.decided.load(Ordering::SeqCst), world.outside.answered("depiction"), world.outside.answered("document_facts"));
    assert_eq!(asked_once, (1, 1, 1), "three text pages cost no model call, the plan a look and a description, the document one reading");
    let (_, plan) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/pages/4"))).await?;
    assert_eq!(plan.pointer("/read/look/kind"), Some(&json!("drawing")), "{plan}");
    assert!(text_of(&plan, "text").contains("Grundriss des Erdgeschosses"), "{plan}");
    assert_eq!(world.outside.embedded.load(Ordering::SeqCst), passages as usize);
    let (_, page) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/pages/2"))).await?;
    assert!(text_of(&page, "text").contains("Aussentreppe"), "{page}");
    let read_back = world.ask(Method::GET, &format!("/v1/files/{file}/bytes")).send().await?.bytes().await?;
    assert_eq!(read_back.as_ref(), bytes.as_slice());

    let into_corpus = world.ask(Method::PUT, &format!("/v1/documents/{}", Uuid::new_v4())).json(&as_document("base_corpus", "Fremd.pdf", "", "searchable", 0));
    assert_eq!(world.answer(into_corpus).await?.0, StatusCode::BAD_REQUEST, "an office declares nothing into the shared corpus");
    let as_agent = |method, path: String| world.answer(world.ask_as(AGENT, method, &path));
    assert_eq!(as_agent(Method::GET, format!("/v1/documents/{first}")).await?.0, StatusCode::OK, "the agent reads a document");
    assert_eq!(as_agent(Method::GET, format!("/v1/files/{file}/pages")).await?.0, StatusCode::OK, "the agent reads its pages");
    let (status, refusal) = as_agent(Method::POST, format!("/v1/files/{file}/link")).await?;
    assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::FORBIDDEN, "not_allowed"), "the agent makes no browser link");
    let adopting = world.ask_as(AGENT, Method::PUT, &format!("/v1/files/{}?home=project:kinds&adopt=objects/elsewhere", Uuid::new_v4()));
    assert_eq!(world.answer(adopting).await?.0, StatusCode::FORBIDDEN, "the agent adopts no object of the store");
    let stranger = world.ask_as(TOKEN, Method::GET, &format!("/v1/documents/{first}"));
    assert_eq!(world.answer(stranger).await?.0, StatusCode::UNAUTHORIZED, "the token the service sends with is not one it takes");
    let unchanged = world.declare(first, declared).await?;
    assert_eq!(number_of(&unchanged, "revision"), number_of(&found, "revision"), "the same declaration changes nothing");
    assert!(number_of(&asked, "revision") < number_of(&found, "revision"));

    let (renamed, asked_before_renaming) = ("Brandschutz Stand Mai.pdf", world.asked());
    world.declare(first, as_document(&here, renamed, "Archiv", "searchable", 0)).await?;
    world.settled(first, "searchable").await?;
    assert_eq!(world.file_names(&here, first).await?, vec![renamed.to_owned(); passages as usize]);
    let embedded_once = world.outside.embedded.load(Ordering::SeqCst);
    assert_eq!((world.asked(), embedded_once), (asked_before_renaming, 2 * passages as usize), "a rename embeds under the new name and asks no model");

    let read_tags = world.payload(&here, first, "tags").await?;
    assert!(read_tags.as_array().is_some_and(|tags| !tags.is_empty()), "what the reading learned tags the passages: {read_tags}");
    assert_ne!(world.payload(&here, first, "document_type").await?, Value::Null, "the reading's document type is on the passages");
    let mut decided = as_document(&here, renamed, "Archiv", "searchable", 0);
    let reading = decided.pointer_mut("/reading").and_then(Value::as_object_mut).ok_or("a declaration carries a reading")?;
    reading.insert("facts".to_owned(), json!({ "tags": ["Brandschutz"], "type_tag": "Grundriss", "superseded": true }));
    let asked_before_deciding = world.asked();
    world.declare(first, decided).await?;
    world.until("a person's decision reaches the passages", async || Ok(world.payload(&here, first, "superseded").await? == json!(true))).await?;
    assert_eq!(world.payload(&here, first, "tags").await?, json!(["Grundriss", "Brandschutz"]), "the chosen type leads a person's tags");
    assert_eq!((world.asked(), world.outside.embedded.load(Ordering::SeqCst)), (asked_before_deciding, embedded_once), "a decision reads nothing");
    world.declare(first, as_document(&here, renamed, "Archiv", "searchable", 0)).await?;
    world.until("an undone decision leaves the passages", async || Ok(world.payload(&here, first, "superseded").await? == json!(false))).await?;
    assert_eq!(world.payload(&here, first, "tags").await?, read_tags, "without a person's tags the reading's tags are back");

    world
        .declare(second, json!({ "file": file, "scope": there, "name": "Kopie.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } }))
        .await?;
    world.settled(second, "searchable").await?;
    assert_eq!(world.points(&there, second).await?, passages as u64);
    let asked_twice = (world.outside.decided.load(Ordering::SeqCst), world.outside.answered("depiction"), world.outside.answered("document_facts"));
    assert_eq!(asked_twice, (1, 1, 2), "a second document on the same bytes looks at no page again");

    world.declare(first, as_document(&here, renamed, "Archiv", "kept", 0)).await?;
    world.settled(first, "kept").await?;
    assert_eq!((world.points(&here, first).await?, world.points(&there, second).await?), (0, passages as u64));
    world.until("the listener heard kept while it lasted", async || Ok(world.told(first, "kept"))).await?;

    world.declare(first, as_document(&there, renamed, "Archiv", "searchable", 0)).await?;
    world.settled(first, "searchable").await?;
    assert_eq!((world.points(&here, first).await?, world.points(&there, first).await?), (0, passages as u64));
    let asked_before_moving = world.asked();
    world.declare(first, as_document(&here, renamed, "Archiv", "searchable", 0)).await?;
    world.settled(first, "searchable").await?;
    assert_eq!((world.points(&here, first).await?, world.points(&there, first).await?), (passages as u64, 0));
    assert_eq!(world.asked(), asked_before_moving, "a move to another shelf cuts again from the kept page reads and asks no model");

    let before_reading_again = world.outside.embedded.load(Ordering::SeqCst);
    world.declare(first, as_document(&here, renamed, "Archiv", "searchable", 1)).await?;
    world.settled(first, "searchable").await?;
    assert_eq!(world.outside.embedded.load(Ordering::SeqCst), before_reading_again + passages as usize, "a new round reads again");

    let (status, copied) = world.upload(copy, "project:two", &format!("&from={file}"), Vec::new()).await?;
    assert_eq!((status, text_of(&copied, "sha256")), (StatusCode::CREATED, text_of(&stored, "sha256")));
    let looked_before = (world.outside.decided.load(Ordering::SeqCst), world.outside.answered("depiction"));
    let (third, fourth) = (Uuid::new_v4(), Uuid::new_v4());
    let both = json!({ "documents": [
        { "id": third, "file": copy, "scope": here, "name": "Abzug.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } },
        { "id": fourth, "file": copy, "scope": there, "name": "Abzug.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } },
    ] });
    let (status, declared_both) = world.answer(world.ask(Method::PUT, "/v1/documents").json(&both)).await?;
    assert_eq!(status, StatusCode::OK, "{declared_both}");
    world.settled(third, "searchable").await?;
    world.settled(fourth, "searchable").await?;
    let looked_after = (world.outside.decided.load(Ordering::SeqCst), world.outside.answered("depiction"));
    assert_eq!(looked_after, (looked_before.0 + 1, looked_before.1 + 1), "two documents declared on one file at once look at each page once");

    let unreadable = Uuid::new_v4();
    world.upload(unreadable, "project:two", "", b"not a pdf at all".to_vec()).await?;
    let broken = Uuid::new_v4();
    world
        .declare(
            broken,
            json!({ "file": unreadable, "scope": here, "name": "kaputt.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } }),
        )
        .await?;
    let failed = world.settled(broken, "failed").await?;
    assert_eq!((text_of(&failed, "reason"), failed.get("read_again")), ("unreadable".to_owned(), Some(&json!(false))), "{failed}");
    world
        .declare(
            second,
            json!({ "file": unreadable, "scope": there, "name": "Kopie.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } }),
        )
        .await?;
    let no_longer_read = world.settled(second, "failed").await?;
    let still_shown = (number_of(&no_longer_read, "searchable_passages"), world.points(&there, second).await?);
    assert_eq!(still_shown, (0, 0), "a failed document is not found by what it showed before: {no_longer_read}");

    world.until("the listener heard searchable and failed", async || Ok(world.told(first, "searchable") && world.told(broken, "failed"))).await?;

    assert_eq!(world.ask(Method::DELETE, &format!("/v1/files/{file}")).send().await?.status(), StatusCode::NO_CONTENT);
    assert_eq!(world.ask(Method::GET, &format!("/v1/files/{file}")).send().await?.status(), StatusCode::NOT_FOUND);
    assert_eq!(world.ask(Method::GET, &format!("/v1/documents/{first}")).send().await?.status(), StatusCode::NOT_FOUND);
    world.until("the forgotten file leaves search", async || Ok(world.points(&here, first).await? + world.points(&there, second).await? == 0)).await?;
    world.until("the listener heard that the document is forgotten", async || Ok(world.told(first, "forgotten"))).await?;
    assert_eq!(world.rows(first).await?, 0, "a forgotten document leaves no row once it is told");
    let copy_bytes = world.ask(Method::GET, &format!("/v1/files/{copy}/bytes")).send().await?.bytes().await?;
    assert_eq!(copy_bytes.as_ref(), bytes.as_slice(), "a copy outlives its source");

    assert_eq!(world.ask(Method::DELETE, "/v1/homes/project:two").send().await?.status(), StatusCode::NO_CONTENT);
    world.until("nothing is stored any more", async || Ok(number_of(&world.answer(world.ask(Method::GET, "/v1/usage")).await?.1, "bytes") == 0)).await?;
    world.until("the bytes are erased", async || Ok(world.objects_left().await? == 0)).await?;
    world.http.delete(&world.bucket_at).send().await?.error_for_status()?;
    forget_collections(&world.qdrant).await
}

fn searchable(file: Uuid, scope: &str, name: &str, screening: Value) -> Value {
    json!({ "file": file, "scope": scope, "name": name, "wanted": "searchable", "reading": { "screening": screening } })
}

fn policy(terms: &[&str], detectors: &[&str]) -> Value {
    json!({ "check": "policy", "content_terms": terms, "detectors": detectors })
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_every_kind_an_office_stores_becomes_passages() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let thread =
        "# Re: Brandschutz\n\n**Von:** Planer\n\nDie Brandschutztür im Keller wird als T30 ausgeführt.\n\n| Bauteil | Klasse |\n| --- | --- |\n| Tür | T30 |\n";
    let kinds = [
        ("Mail.md", "text/markdown", thread.as_bytes().to_vec(), "Brandschutztür"),
        ("Notiz.txt", "text/plain", "Statik:\u{c}Die Decke spannt sechs Meter.".as_bytes().to_vec(), "sechs Meter"),
        ("Räume.csv", "text/csv", "Raum;Fläche\r\nBüro;12,5\r\nFlur;4\r\n".as_bytes().to_vec(), "| Büro | 12,5 |"),
        ("Kosten.xlsx", XLSX, workbook(&[&["Gewerk", "Betrag"], &["Rohbau", "125000"], &["Dach", "18250"]])?, "| Rohbau | 125000 |"),
    ];
    for (name, media, bytes, said) in kinds {
        let (file, document) = (world.stored(media, bytes).await?, Uuid::new_v4());
        world.declare(document, searchable(file, &scope, name, json!({ "check": "off" }))).await?;
        let found = world.settled(document, "searchable").await?;
        let passages = number_of(&found, "passages");
        assert!(passages > 0 && number_of(&found, "pages") > 0, "{name}: {found}");
        assert_eq!(world.points(&scope, document).await?, passages as u64, "{name}");
        let (_, pages) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/pages"))).await?;
        let texts: Vec<String> = pages.get("pages").and_then(Value::as_array).into_iter().flatten().map(|page| text_of(page, "text")).collect();
        assert!(texts.iter().any(|text| text.contains(said)), "{name}: {texts:?}");
        let (_, stored) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}"))).await?;
        assert_eq!(number_of(&stored, "pages"), texts.len() as i64, "{name}: {stored}");
        assert_eq!(number_of(&pages, "count"), texts.len() as i64, "{name}: the pages answer counts the whole file: {pages}");
    }
    assert_eq!(world.asked(), (0, 0, 4), "text and tables cost no look at a page, only the reading of the document");

    let (file, document) = (world.stored("image/jpeg", photo()?).await?, Uuid::new_v4());
    world.declare(document, searchable(file, &scope, "Baustelle.jpg", json!({ "check": "off" }))).await?;
    let found = world.settled(document, "searchable").await?;
    assert_eq!((number_of(&found, "pages"), world.drawings(&scope, document).await?), (1, 1), "{found}");
    assert_eq!(world.asked(), (1, 1, 5), "a picture is looked at and described once");
    let (_, page) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/pages/1"))).await?;
    assert!(text_of(&page, "text").contains("Mensa"), "the words of a picture exist once the model answered: {page}");

    let (unknown, document) = (world.stored("application/octet-stream", b"ISO-10303-21;".to_vec()).await?, Uuid::new_v4());
    world.declare(document, searchable(unknown, &scope, "Modell.ifc", json!({ "check": "off" }))).await?;
    assert_eq!(text_of(&world.settled(document, "failed").await?, "reason"), "unsupported");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_screening_holds_before_any_model_is_asked_and_releases_by_the_bytes() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let text = pdf_of(&PAGES[..3]);
    let sha256 = hex::encode(Sha256::digest(&text));
    let (letter, plan) = (world.stored("application/pdf", text).await?, world.stored("application/pdf", pdf_of(&PAGES)).await?);

    let shown = Uuid::new_v4();
    world.declare(shown, searchable(letter, &scope, "Brandschutz.pdf", json!({ "check": "off" }))).await?;
    let unchecked = world.settled(shown, "searchable").await?;
    assert_eq!(text_of(&unchecked, "screened"), "unchecked");
    assert!(world.points(&scope, shown).await? > 0);
    let before = world.asked();
    world.declare(shown, searchable(letter, &scope, "Brandschutz.pdf", policy(&["Treppenraum"], &[]))).await?;
    let held = world.settled(shown, "held").await?;
    assert_eq!(held.pointer("/verdict/sha256"), Some(&json!(sha256)), "{held}");
    assert_eq!(held.pointer("/verdict/reasons/0/term"), Some(&json!("Treppenraum")), "{held}");
    assert_eq!(held.pointer("/verdict/reasons/0/pages"), Some(&json!([1])), "{held}");
    assert_eq!(held.pointer("/verdict/checked"), Some(&json!("full")), "{held}");
    assert_eq!((world.points(&scope, shown).await?, number_of(&held, "searchable_passages")), (0, 0), "a held document leaves search where it was shown");
    assert_eq!(world.asked(), before, "a held document asks no model");

    let unseen = Uuid::new_v4();
    world.declare(unseen, searchable(plan, &scope, "Plan.pdf", policy(&["Rettungsweg"], &["iban"]))).await?;
    let held = world.settled(unseen, "held").await?;
    assert_eq!(held.pointer("/verdict/checked"), Some(&json!("partial")), "the plan page was not checked before a model looked: {held}");
    assert_eq!(held.pointer("/verdict/after_transcription"), Some(&json!(false)), "{held}");
    assert_eq!((world.asked(), world.points(&scope, unseen).await?), (before, 0), "nothing of the plan left for a provider, nothing is found");
    let (_, pages) = world.answer(world.ask(Method::GET, &format!("/v1/files/{plan}/pages"))).await?;
    assert_eq!(pages.get("pages"), Some(&json!([])), "no text of a held file is kept to be read");

    let described = Uuid::new_v4();
    world.declare(described, searchable(plan, &scope, "Plan.pdf", policy(&["Mensa"], &[]))).await?;
    let held = world.settled(described, "held").await?;
    assert_eq!(held.pointer("/verdict/after_transcription"), Some(&json!(true)), "the description of the plan said it: {held}");
    assert_eq!(held.pointer("/verdict/reasons/0/pages"), Some(&json!([4])), "{held}");
    assert_eq!((world.asked().1, world.points(&scope, described).await?), (before.1 + 1, 0), "what the first pass made searchable is withdrawn");

    let clean = Uuid::new_v4();
    world.declare(clean, searchable(plan, &format!("{scope}_b"), "Plan.pdf", policy(&["Lohnzettel"], &["iban", "at_svnr", "credit_card"]))).await?;
    assert_eq!(text_of(&world.settled(clean, "searchable").await?, "screened"), "partial", "the description was checked after the model wrote it");
    let letter_clean = Uuid::new_v4();
    world.declare(letter_clean, searchable(letter, &format!("{scope}_b"), "Brief.pdf", policy(&["Lohnzettel"], &["iban"]))).await?;
    assert_eq!(text_of(&world.settled(letter_clean, "searchable").await?, "screened"), "clean");

    world.refused(shown, searchable(letter, &scope, "Brandschutz.pdf", json!({ "check": "released", "sha256": "ab".repeat(32) }))).await?;
    let long = "x".repeat(81);
    let many: Vec<String> = (0..201).map(|at| format!("Begriff {at}")).collect();
    for unusable in [policy(&[long.as_str()], &[]), policy(&["  "], &[]), json!({ "check": "policy", "content_terms": many, "detectors": [] })] {
        world.refused(shown, searchable(letter, &scope, "Brandschutz.pdf", unusable)).await?;
    }
    assert_eq!(text_of(&world.settled(shown, "held").await?, "state"), "held", "a refused declaration changes nothing");

    let before = world.asked();
    world.declare(shown, searchable(letter, &scope, "Brandschutz.pdf", json!({ "check": "released", "sha256": sha256.to_uppercase() }))).await?;
    let released = world.settled(shown, "searchable").await?;
    assert_eq!(text_of(&released, "screened"), "released", "{released}");
    assert_eq!(world.points(&scope, shown).await?, number_of(&released, "passages") as u64);
    assert_eq!(world.asked().0, before.0, "a released file is read like any other");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_the_service_says_it_is_alive_ready_and_how_its_work_stands_and_names_every_request() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let at = |path: &str| world.http.get(format!("{}{path}", world.base));

    assert_eq!(at("/livez").send().await?.status(), StatusCode::NO_CONTENT);
    assert_eq!(at("/readyz").send().await?.status(), StatusCode::NO_CONTENT);
    world
        .until("the work gauges are sampled", async || {
            let answer = at("/metrics").send().await?;
            Ok(answer.status() == StatusCode::OK && answer.text().await?.contains("files_documents{state=\"queued\"}"))
        })
        .await?;

    let named = world.ask(Method::GET, &format!("/v1/files/{}", Uuid::new_v4())).header("x-request-id", "flow-asked").send().await?;
    assert_eq!(named.headers().get("x-request-id").and_then(|id| id.to_str().ok()), Some("flow-asked"));
    let unnamed = world.ask(Method::GET, &format!("/v1/files/{}", Uuid::new_v4())).send().await?;
    let given = unnamed.headers().get("x-request-id").and_then(|id| id.to_str().ok()).map(Uuid::parse_str);
    assert!(matches!(given, Some(Ok(_))), "a request that brings no id is given one: {given:?}");
    assert!(at("/livez").send().await?.headers().get("x-request-id").is_none(), "the probes stay out of the access log");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_read_shows_nothing_once_its_document_is_kept_or_forgotten() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let plan = world.stored("application/pdf", pdf_of(&PAGES)).await?;

    let kept = Uuid::new_v4();
    world.declare(kept, searchable(plan, &scope, "Plan.pdf", json!({ "check": "off" }))).await?;
    world.found_while_read(kept).await?;
    world.declare(kept, json!({ "file": plan, "scope": scope, "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } })).await?;
    world.settled(kept, "kept").await?;
    assert_eq!(world.points(&scope, kept).await?, 0, "the passages the running read placed are gone");

    let forgotten = Uuid::new_v4();
    world.declare(forgotten, searchable(plan, &scope, "Kopie.pdf", json!({ "check": "off" }))).await?;
    world.found_while_read(forgotten).await?;
    assert_eq!(world.ask(Method::DELETE, &format!("/v1/documents/{forgotten}")).send().await?.status(), StatusCode::NO_CONTENT);
    world.until("the forgotten document is dropped", async || Ok(world.rows(forgotten).await? == 0)).await?;
    assert_eq!(world.points(&scope, forgotten).await?, 0, "the passages the running read placed are gone");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_an_object_stored_before_the_service_is_moved_under_a_file_once() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let bytes = pdf_of(&PAGES);
    let office_bucket = world.tenant_buckets.of(&Org::parse(ORG)?);
    let old_at = format!("{}/{office_bucket}", world.endpoint);
    world.http.put(&old_at).send().await?.error_for_status()?;
    let before = format!("{old_at}/org/{ORG}/Plan.pdf");
    world.http.put(&before).body(bytes.clone()).send().await?.error_for_status()?;
    let adopt = async |id: Uuid, more: &str| {
        let query = format!("&adopt=org/{ORG}/Plan.pdf&adopt_bucket={office_bucket}{more}");
        world.upload_as(id, "project:kinds", &query, "application/pdf", Vec::new()).await
    };

    let moved = Uuid::new_v4();
    let (status, file) = adopt(moved, "").await?;
    assert_eq!(
        (status, text_of(&file, "sha256"), number_of(&file, "size")),
        (StatusCode::CREATED, hex::encode(Sha256::digest(&bytes)), bytes.len() as i64),
        "{file}"
    );
    let read = world.ask(Method::GET, &format!("/v1/files/{moved}/bytes")).send().await?.bytes().await?;
    assert_eq!(read.as_ref(), bytes.as_slice(), "the file holds the bytes of the object it moved");
    assert_eq!(world.http.get(&before).send().await?.status(), StatusCode::NOT_FOUND, "the object is gone from its old key");

    world.http.put(&before).body(bytes.clone()).send().await?.error_for_status()?;
    let (status, again) = adopt(moved, "").await?;
    assert_eq!((status, text_of(&again, "error").as_str()), (StatusCode::CONFLICT, "already_stored"), "{again}");
    assert_eq!(world.http.get(&before).send().await?.status(), StatusCode::NOT_FOUND, "asked again, the move deletes what was left at the old key");

    world.http.put(&before).body(b"other bytes".to_vec()).send().await?.error_for_status()?;
    let (status, other) = adopt(moved, "").await?;
    assert_eq!((status, text_of(&other, "error").as_str()), (StatusCode::CONFLICT, "already_stored"), "{other}");
    assert_eq!(world.http.get(&before).send().await?.status(), StatusCode::OK, "an object of other bytes than the stored file's stays");
    world.http.delete(&before).send().await?.error_for_status()?;

    let (status, missing) = adopt(Uuid::new_v4(), "").await?;
    assert_eq!((status, text_of(&missing, "error").as_str()), (StatusCode::NOT_FOUND, "no_such_file"), "{missing}");
    let (status, both) = adopt(Uuid::new_v4(), &format!("&from={moved}")).await?;
    assert_eq!((status, text_of(&both, "error").as_str()), (StatusCode::BAD_REQUEST, "bad_request"), "{both}");

    let other_office = world.tenant_buckets.of(&Org::parse("org_other")?);
    world.http.put(format!("{}/{other_office}", world.endpoint)).send().await?.error_for_status()?;
    let foreign = format!("{}/{other_office}/org/org_other/Plan.pdf", world.endpoint);
    world.http.put(&foreign).body(bytes.clone()).send().await?.error_for_status()?;
    for refused in [
        format!("&adopt=org/org_other/Plan.pdf&adopt_bucket={other_office}"),
        format!("&adopt=org/org_other/Plan.pdf&adopt_bucket={office_bucket}"),
        format!("&adopt=org/{ORG}/Plan.pdf&adopt_bucket={other_office}"),
        format!("&adopt=org/{ORG}/../../org/org_other/Plan.pdf&adopt_bucket={office_bucket}"),
        format!("&adopt=org/{ORG}//Plan.pdf&adopt_bucket={office_bucket}"),
        format!("&adopt=org/{ORG}"),
        "&adopt=base-corpus/Plan.pdf".to_owned(),
        "&adopt=Plan.pdf&adopt_bucket=../Other".to_owned(),
        format!("&adopt_bucket={office_bucket}"),
    ] {
        let (status, refusal) = world.upload_as(Uuid::new_v4(), "project:kinds", &refused, "application/pdf", Vec::new()).await?;
        assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::BAD_REQUEST, "bad_request"), "{refused}: {refusal}");
    }
    assert_eq!(world.http.get(&foreign).send().await?.status(), StatusCode::OK, "another office's object stays where it is");
    world.http.delete(&foreign).send().await?.error_for_status()?;
    world.http.delete(format!("{}/{other_office}", world.endpoint)).send().await?.error_for_status()?;
    world.http.delete(&old_at).send().await?.error_for_status()?;

    let listing = world.http.get(format!("{}?list-type=2", world.bucket_at)).send().await?.error_for_status()?.text().await?;
    let own = named(&listing, "Key").into_iter().find(|key| key.contains(&moved.to_string())).ok_or("the moved file has no object")?.to_owned();
    let taken = world.upload_as(Uuid::new_v4(), "project:kinds", &format!("&adopt={own}"), "application/pdf", Vec::new()).await?;
    assert_eq!(
        (taken.0, text_of(&taken.1, "error").as_str()),
        (StatusCode::BAD_REQUEST, "bad_request"),
        "an object of the service is never moved: {}",
        taken.1
    );
    let still = world.ask(Method::GET, &format!("/v1/files/{moved}/bytes")).send().await?.bytes().await?;
    assert_eq!(still.as_ref(), bytes.as_slice());
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_row_that_no_longer_decodes_and_bytes_gone_from_the_store_are_answered_as_defects_not_outages() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let file = world.stored("application/pdf", pdf_of(&PAGES)).await?;
    let (broken, whole) = (Uuid::new_v4(), Uuid::new_v4());
    for document in [broken, whole] {
        world
            .declare(document, json!({ "file": file, "scope": scope, "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } }))
            .await?;
        world.settled(document, "kept").await?;
    }
    let database = PgPool::connect(&world.database).await?;
    sqlx::query("UPDATE files.document SET learned = '{\"coverage\": \"written by no version\"}' WHERE id = $1").bind(broken).execute(&database).await?;
    database.close().await;

    let (status, refusal) = world.answer(world.ask(Method::GET, &format!("/v1/documents/{broken}"))).await?;
    assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::INTERNAL_SERVER_ERROR, "internal"), "{refusal}");
    let (status, states) = world.answer(world.ask(Method::POST, "/v1/documents/states").json(&json!({ "documents": [broken, whole] }))).await?;
    let told: Vec<String> = states.get("documents").and_then(Value::as_array).into_iter().flatten().map(|document| text_of(document, "id")).collect();
    assert_eq!((status, told), (StatusCode::OK, vec![whole.to_string()]), "the states of the other documents are still told");

    let listing = world.http.get(format!("{}?list-type=2", world.bucket_at)).send().await?.error_for_status()?.text().await?;
    for key in named(&listing, "Key").into_iter().filter(|key| key.contains(&file.to_string())) {
        world.http.delete(format!("{}/{key}", world.bucket_at)).send().await?.error_for_status()?;
    }
    let (status, refusal) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/bytes"))).await?;
    assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::INTERNAL_SERVER_ERROR, "internal"), "{refusal}");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_declaring_again_a_document_whose_reading_no_longer_decodes_reads_it_again() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let file = world.stored("application/pdf", pdf_of(&PAGES)).await?;
    let document = Uuid::new_v4();
    let declared = json!({ "file": file, "scope": scope, "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } });
    world.declare(document, declared.clone()).await?;
    world.settled(document, "kept").await?;
    let database = PgPool::connect(&world.database).await?;
    sqlx::query("UPDATE files.document SET learned = '{\"coverage\": \"written by no version\"}' WHERE id = $1").bind(document).execute(&database).await?;
    database.close().await;

    world.declare(document, declared).await?;
    world.settled(document, "kept").await?;
    let (status, read) = world.answer(world.ask(Method::GET, &format!("/v1/documents/{document}"))).await?;
    assert_eq!(status, StatusCode::OK, "{read}");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_another_office_reaches_none_of_an_office_s_files_or_documents_by_their_ids() -> Fallible<()> {
    const OTHER: &str = "org_elsewhere";
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let bytes = pdf_of(&PAGES);
    let file = world.stored("application/pdf", bytes.clone()).await?;
    let document = Uuid::new_v4();
    world
        .declare(document, json!({ "file": file, "scope": scope, "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } }))
        .await?;
    world.settled(document, "kept").await?;

    let link = json!({ "name": "Plan.pdf", "seconds": 60 });
    let declared = json!({ "file": file, "scope": "proj_elsewhere", "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } });
    let asked: Vec<(Method, String, Option<Value>)> = vec![
        (Method::GET, format!("/v1/files/{file}"), None),
        (Method::GET, format!("/v1/files/{file}/bytes"), None),
        (Method::GET, format!("/v1/files/{file}/pages"), None),
        (Method::GET, format!("/v1/files/{file}/pages/1"), None),
        (Method::GET, format!("/v1/files/{file}/pages/1/picture"), None),
        (Method::GET, format!("/v1/files/{file}/pages/1/words"), None),
        (Method::GET, format!("/v1/files/{file}/thumbnail"), None),
        (Method::POST, format!("/v1/files/{file}/link"), Some(link)),
        (Method::POST, "/v1/zip".to_owned(), Some(json!({ "entries": [{ "file": file, "path": "Plan.pdf" }] }))),
        (Method::PUT, format!("/v1/files/{}?home=project:kinds&from={file}", Uuid::new_v4()), None),
        (Method::GET, format!("/v1/documents/{document}"), None),
        (Method::PUT, format!("/v1/documents/{}", Uuid::new_v4()), Some(declared)),
        (
            Method::PUT,
            "/v1/documents".to_owned(),
            Some(
                json!({ "documents": [{ "id": Uuid::new_v4(), "file": file, "scope": "proj_elsewhere", "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } }] }),
            ),
        ),
        (
            Method::PUT,
            format!("/v1/documents/{document}"),
            Some(
                json!({ "file": Uuid::new_v4(), "scope": "proj_elsewhere", "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } }),
            ),
        ),
        (Method::DELETE, format!("/v1/documents/{document}"), None),
        (Method::DELETE, format!("/v1/files/{file}"), None),
    ];
    for (method, path, body) in asked {
        let request = world.ask_for(WEB, OTHER, method.clone(), &path);
        let request = match body {
            Some(body) => request.json(&body),
            None => request,
        };
        let (status, answer) = world.answer(request).await?;
        assert!(
            matches!(status, StatusCode::NOT_FOUND | StatusCode::NO_CONTENT | StatusCode::CONFLICT),
            "{method} {path} as another office: {status} {answer}"
        );
        assert_ne!(status, StatusCode::OK, "{method} {path} as another office answers nothing of this office's: {answer}");
    }
    let (status, states) = world.answer(world.ask_for(WEB, OTHER, Method::POST, "/v1/documents/states").json(&json!({ "documents": [document] }))).await?;
    assert_eq!((status, states.get("documents").cloned()), (StatusCode::OK, Some(json!([]))), "{states}");
    let adopt = world.ask_for(WEB, OTHER, Method::PUT, &format!("/v1/files/{}?home=project:kinds&adopt=org/{ORG}/Plan.pdf", Uuid::new_v4()));
    assert_eq!(world.answer(adopt).await?.0, StatusCode::BAD_REQUEST, "another office adopts no object of this office");
    assert_eq!(world.ask_for(WEB, OTHER, Method::DELETE, "/v1/homes/project:kinds").send().await?.status(), StatusCode::NO_CONTENT);

    assert_eq!(
        world.settled(document, "kept").await?.get("id").and_then(Value::as_str),
        Some(document.to_string().as_str()),
        "the document is still the office's"
    );
    let read = world.ask(Method::GET, &format!("/v1/files/{file}/bytes")).send().await?.bytes().await?;
    assert_eq!(read.as_ref(), bytes.as_slice(), "the file still holds its bytes");
    world.closed().await
}

fn plans(sheets: usize, title: &str) -> Vec<u8> {
    let named: Vec<String> = (1..=sheets).map(|sheet| format!("{title} Blatt {sheet}")).collect();
    let pages: Vec<(&str, usize)> = named.iter().map(|name| (name.as_str(), STROKES_OF_A_PLAN)).collect();
    pdf_of(&pages)
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_stopped_service_keeps_each_page_a_model_answered_and_gives_back_the_read() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let outside = Outside::default();
    outside.described_before_stalling.store(2, Ordering::SeqCst);
    let mut world = World::open_with(outside, &[]).await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let (file, document) = (world.stored("application/pdf", plans(3, "Grundriss")).await?, Uuid::new_v4());
    world.declare(document, searchable(file, &scope, "Plaene.pdf", json!({ "check": "off" }))).await?;

    let described =
        "SELECT count(*) FROM files.page WHERE file = (SELECT file FROM files.document WHERE id = $1) AND read ? 'depiction' AND read->'depiction' <> 'null'";
    world.until("two of three plans are kept while the third is still asked", async || Ok(world.row::<(i64,)>(described, document).await?.0 == 2)).await?;
    assert_eq!(text_of(&world.answer(world.ask(Method::GET, &format!("/v1/documents/{document}"))).await?.1, "state"), "reading");

    let stopped_after = world.asked_to_stop().await?;
    let (leased, attempts, done, asked): (bool, i16, i64, i64) =
        world.row("SELECT lease_until IS NOT NULL, attempts, done, asked FROM files.document WHERE id = $1", document).await?;
    assert_eq!((leased, attempts), (false, 0), "the read is given back at once and costs no attempt (stopped after {stopped_after:?})");
    assert!(done < asked, "the document is still to be read");
    assert_eq!(world.row::<(i64,)>(described, document).await?.0, 2, "what was paid for is still there for the next read");
    forget_collections(&world.qdrant).await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_an_outage_one_read_found_spares_the_others_their_download() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let outside = Outside::default();
    outside.down.store(true, Ordering::SeqCst);
    let world = World::open_with(outside, &[("FILES_AT_ONCE", "1")]).await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let mut documents = Vec::new();
    for at in 0..6 {
        let (file, document) = (world.stored("application/pdf", plans(1, &format!("Ansicht {at}"))).await?, Uuid::new_v4());
        world.declare(document, searchable(file, &scope, &format!("Ansicht {at}.pdf"), json!({ "check": "off" }))).await?;
        documents.push(document);
    }
    let first = world.settled(*documents.first().ok_or("no document was declared")?, "waiting").await?;
    assert_eq!(text_of(&first, "reason"), "provider_busy");
    let asked_by_one = world.outside.decided.load(Ordering::SeqCst);
    for document in &documents {
        assert_eq!(text_of(&world.settled(*document, "waiting").await?, "reason"), "provider_busy");
    }
    assert_eq!(world.outside.decided.load(Ordering::SeqCst), asked_by_one, "the other documents wait without asking the provider again");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_document_that_waited_longer_than_a_day_fails_as_given_up() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let outside = Outside::default();
    outside.down.store(true, Ordering::SeqCst);
    let world = World::open_with(outside, &[]).await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let (file, document) = (world.stored("application/pdf", plans(1, "Schnitt")).await?, Uuid::new_v4());
    world.declare(document, searchable(file, &scope, "Schnitt.pdf", json!({ "check": "off" }))).await?;
    world.settled(document, "waiting").await?;
    let (since,): (bool,) = world.row("SELECT waiting_since IS NOT NULL FROM files.document WHERE id = $1", document).await?;
    assert!(since, "the first wait is remembered");
    let database = PgPool::connect(&world.database).await?;
    sqlx::query("UPDATE files.document SET waiting_since = now() - interval '25 hours', due = now() WHERE id = $1").bind(document).execute(&database).await?;
    database.close().await;
    let given_up = world.settled(document, "failed").await?;
    assert_eq!(text_of(&given_up, "reason"), "gave_up", "{given_up}");
    assert_eq!(world.points(&scope, document).await?, 0, "a document given up is not found");
    world.closed().await
}
