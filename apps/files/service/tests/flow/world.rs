use axum::extract::State;
use axum::http::{HeaderMap, StatusCode as Answered};
use axum::routing::post;
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use qdrant_client::qdrant::{
    Condition, CountPointsBuilder, Filter, NamedVectors, PointStruct, ScrollPointsBuilder, SetPayloadPointsBuilder, UpsertPointsBuilder,
};
use qdrant_client::{Payload, Qdrant};
use reqwest::{Client, Method, RequestBuilder, StatusCode};
use serde_json::{Value, json};
use service::Collection;
use service::TenantBuckets;
use sha2::{Digest as _, Sha256};
use sqlx::{AssertSqlSafe, PgPool};
use std::io::{Cursor, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use testing::{pdf, provider};
use tokio::net::TcpListener;
use tokio::process::{Child, Command};
use tokio::sync::Mutex as Turn;
use uuid::Uuid;
use zip::write::SimpleFileOptions;

pub(crate) type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

pub(crate) const TOKEN: &str = "flow-token";
pub(crate) const WEB: &str = "web";
pub(crate) const AGENT: &str = "agent";
pub(crate) const ORG: &str = "org_flow";
const DENSE_SIZE: usize = 3072;
const LOOK: Duration = Duration::from_millis(20);
const PATIENCE: Duration = Duration::from_secs(30);
const STROKES_OF_A_PLAN: usize = 2000;
const A_MODEL_THINKS: Duration = Duration::from_millis(200);
const A_MODEL_STALLS: Duration = Duration::from_secs(120);
const A_DEPLOY_ALLOWS: Duration = Duration::from_secs(10);
pub(crate) const XLSX: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

pub(crate) static ONE_AT_A_TIME: Turn<()> = Turn::const_new(());

pub(crate) const PAGES: [(&str, usize); 4] = [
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

pub(crate) fn workbook(rows: &[&[&str]]) -> Fallible<Vec<u8>> {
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

pub(crate) fn photo() -> Fallible<Vec<u8>> {
    Ok(reader::Pdf::open(pdf::of(&[("Baustelle", 0)]))?.render(1, 320)?.jpeg(80)?)
}

#[derive(Clone)]
pub(crate) struct Outside {
    pub(crate) embedded: Arc<AtomicUsize>,
    pub(crate) decided: Arc<AtomicUsize>,
    pub(crate) answered: Arc<Mutex<Vec<String>>>,
    pub(crate) told: Arc<Mutex<Vec<Value>>>,
    pub(crate) described_before_stalling: Arc<AtomicUsize>,
    pub(crate) holding_depictions: Arc<AtomicBool>,
    pub(crate) depictions_released: Arc<tokio::sync::Notify>,
    pub(crate) down: Arc<AtomicBool>,
}

impl Default for Outside {
    fn default() -> Self {
        Self {
            embedded: Arc::default(),
            decided: Arc::default(),
            answered: Arc::default(),
            told: Arc::default(),
            described_before_stalling: Arc::new(AtomicUsize::new(usize::MAX)),
            holding_depictions: Arc::default(),
            depictions_released: Arc::default(),
            down: Arc::default(),
        }
    }
}

impl Outside {
    pub(crate) fn release_depictions(&self) {
        self.holding_depictions.store(false, Ordering::SeqCst);
        self.depictions_released.notify_waiters();
    }

    pub(crate) fn answered(&self, shape: &str) -> usize {
        self.answered.lock().map_or(0, |answered| answered.iter().filter(|one| *one == shape).count())
    }
}

async fn completions(State(outside): State<Outside>, Json(body): Json<Value>) -> (Answered, Json<Value>) {
    let shape = body.pointer("/response_format/json_schema/name").and_then(Value::as_str).unwrap_or("text");
    let described = outside.answered.lock().map_or(0, |mut answered| {
        answered.push(shape.to_owned());
        answered.iter().filter(|one| *one == "depiction").count()
    });
    let released = outside.depictions_released.notified();
    if shape == "depiction" && outside.holding_depictions.load(Ordering::SeqCst) {
        released.await;
    }
    if shape == "depiction" && described > outside.described_before_stalling.load(Ordering::SeqCst) {
        tokio::time::sleep(A_MODEL_STALLS).await;
    }
    tokio::time::sleep(A_MODEL_THINKS).await;
    (Answered::OK, Json(provider::chat(&provider::content(&body), "stop")))
}

async fn decisions(State(outside): State<Outside>) -> (Answered, Json<Value>) {
    outside.decided.fetch_add(1, Ordering::SeqCst);
    if outside.down.load(Ordering::SeqCst) {
        return (Answered::SERVICE_UNAVAILABLE, Json(json!({ "error": { "message": "down" } })));
    }
    (Answered::OK, Json(provider::decision(&provider::sees_a_drawing())))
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

pub(crate) struct World {
    pub(crate) http: Client,
    pub(crate) base: String,
    pub(crate) bucket_at: String,
    pub(crate) endpoint: String,
    pub(crate) tenant_buckets: TenantBuckets,
    pub(crate) qdrant: Qdrant,
    pub(crate) database: String,
    pub(crate) outside: Outside,
    pub(crate) service: Child,
    log: PathBuf,
}

impl World {
    pub(crate) async fn open() -> Fallible<Self> {
        Self::open_with(Outside::default(), &[]).await
    }

    pub(crate) async fn open_with(outside: Outside, more: &[(&str, &str)]) -> Fallible<Self> {
        let control_url = setting("FILES_FLOW_DATABASE_URL")?;
        let endpoint = setting("FILES_FLOW_S3_ENDPOINT")?;
        let qdrant_url = setting("FILES_INDEX_QDRANT_URL")?;
        let run = Uuid::new_v4().simple().to_string();
        let (server, _) = control_url.rsplit_once('/').ok_or("FILES_FLOW_DATABASE_URL names no database")?;
        let control = PgPool::connect(&control_url).await?;
        sqlx::query(AssertSqlSafe(format!("CREATE DATABASE flow_{run}"))).execute(&control).await?;
        let http = Client::builder().pool_max_idle_per_host(0).build()?;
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
        let log_at = PathBuf::from(format!("{}/flow-{run}.log", env!("CARGO_TARGET_TMPDIR")));
        let log = std::fs::File::create(&log_at)?;
        let settings = [
            ("FILES_DATABASE_URL", format!("{server}/flow_{run}")),
            ("FILES_CALLBACK_TOKEN", TOKEN.to_owned()),
            ("FILES_CALLER_KEY", testing::CALLER_KEY.to_owned()),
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
        let world = Self {
            http,
            base: format!("http://127.0.0.1:{port}"),
            bucket_at,
            endpoint,
            tenant_buckets,
            qdrant,
            database,
            outside,
            service: command.spawn()?,
            log: log_at,
        };
        let started = Instant::now();
        while !world.http.get(format!("{}/readyz", world.base)).send().await.is_ok_and(|answer| answer.status() == StatusCode::NO_CONTENT) {
            assert!(started.elapsed() < PATIENCE, "the service did not come up");
            tokio::time::sleep(LOOK).await;
        }
        Ok(world)
    }

    pub(crate) fn ask(&self, method: Method, path: &str) -> RequestBuilder {
        self.ask_as(WEB, method, path)
    }

    pub(crate) fn ask_as(&self, actor: &str, method: Method, path: &str) -> RequestBuilder {
        self.ask_for(actor, ORG, method, path)
    }

    pub(crate) fn ask_for(&self, actor: &str, org: &str, method: Method, path: &str) -> RequestBuilder {
        self.ask_unsigned(method, path).bearer_auth(testing::caller_token(org, actor))
    }

    pub(crate) fn ask_unsigned(&self, method: Method, path: &str) -> RequestBuilder {
        self.http.request(method, format!("{}{path}", self.base))
    }

    pub(crate) async fn answer(&self, request: RequestBuilder) -> Fallible<(StatusCode, Value)> {
        let answer = request.send().await?;
        let status = answer.status();
        let body = answer.bytes().await?;
        Ok((status, serde_json::from_slice(&body).unwrap_or(Value::Null)))
    }

    pub(crate) async fn upload(&self, id: Uuid, home: &str, more: &str, bytes: Vec<u8>) -> Fallible<(StatusCode, Value)> {
        self.upload_as(id, home, more, "application/pdf", bytes).await
    }

    pub(crate) async fn upload_as(&self, id: Uuid, home: &str, more: &str, media: &str, bytes: Vec<u8>) -> Fallible<(StatusCode, Value)> {
        self.answer(self.ask(Method::PUT, &format!("/v1/files/{id}?home={home}{more}")).header("content-type", media).body(bytes)).await
    }

    pub(crate) async fn stored(&self, media: &str, bytes: Vec<u8>) -> Fallible<Uuid> {
        let file = Uuid::new_v4();
        let (status, stored) = self.upload_as(file, "project:kinds", "", media, bytes).await?;
        assert_eq!(status, StatusCode::CREATED, "{stored}");
        Ok(file)
    }

    pub(crate) async fn refused(&self, id: Uuid, declared: Value) -> Fallible<Value> {
        let (status, refusal) = self.answer(self.ask(Method::PUT, &format!("/v1/documents/{id}")).json(&declared)).await?;
        assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::BAD_REQUEST, "bad_request"), "declaring {id}: {refusal}");
        Ok(refusal)
    }

    pub(crate) fn asked(&self) -> (usize, usize, usize) {
        (self.outside.decided.load(Ordering::SeqCst), self.outside.answered("depiction"), self.outside.answered("document_facts"))
    }

    pub(crate) async fn row<T: for<'r> sqlx::FromRow<'r, sqlx::postgres::PgRow> + Send + Unpin>(&self, query: &str, document: Uuid) -> Fallible<T> {
        let database = PgPool::connect(&self.database).await?;
        let row = sqlx::query_as(AssertSqlSafe(query.to_owned())).bind(document).fetch_one(&database).await?;
        database.close().await;
        Ok(row)
    }

    pub(crate) async fn asked_to_stop(&mut self) -> Fallible<Duration> {
        let pid = self.service.id().ok_or("the service is not running")?;
        let asked = Instant::now();
        Command::new("kill").arg("-TERM").arg(pid.to_string()).status().await?;
        tokio::time::timeout(A_DEPLOY_ALLOWS, self.service.wait()).await.map_err(|_| "the service did not stop within the time a deploy allows")??;
        Ok(asked.elapsed())
    }

    pub(crate) async fn rows(&self, document: Uuid) -> Fallible<i64> {
        let database = PgPool::connect(&self.database).await?;
        let rows = sqlx::query_scalar("SELECT count(*) FROM files.document WHERE id = $1").bind(document).fetch_one(&database).await?;
        database.close().await;
        Ok(rows)
    }

    pub(crate) async fn closed(mut self) -> Fallible<()> {
        assert_eq!(self.ask(Method::DELETE, "/v1/homes/project:kinds").send().await?.status(), StatusCode::NO_CONTENT);
        self.until("the bytes are erased", async || Ok(self.objects_left().await? == 0)).await?;
        self.http.delete(&self.bucket_at).send().await?.error_for_status()?;
        self.service.kill().await?;
        forget_collections(&self.qdrant).await
    }

    pub(crate) async fn declare(&self, id: Uuid, declared: Value) -> Fallible<Value> {
        let (status, document) = self.answer(self.ask(Method::PUT, &format!("/v1/documents/{id}")).json(&declared)).await?;
        assert_eq!(status, StatusCode::OK, "declaring {id}: {document}");
        Ok(document)
    }

    fn said_about(&self, id: Uuid) -> Fallible<String> {
        let id = id.to_string();
        let log = std::fs::read_to_string(&self.log)?;
        Ok(log.lines().filter(|line| line.contains(&id)).collect::<Vec<_>>().join("\n"))
    }

    pub(crate) async fn settled(&self, id: Uuid, state: &str) -> Fallible<Value> {
        let started = Instant::now();
        loop {
            let (_, document) = self.answer(self.ask(Method::GET, &format!("/v1/documents/{id}"))).await?;
            if document.get("state").and_then(Value::as_str) == Some(state) {
                return Ok(document);
            }
            assert!(started.elapsed() < PATIENCE, "document {id} did not become {state}: {document}\n{}", self.said_about(id)?);
            tokio::time::sleep(LOOK).await;
        }
    }

    pub(crate) async fn found_while_read(&self, id: Uuid) -> Fallible<Value> {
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

    pub(crate) async fn until(&self, what: &str, mut reached: impl AsyncFnMut() -> Fallible<bool>) -> Fallible<()> {
        let started = Instant::now();
        while !reached().await? {
            assert!(started.elapsed() < PATIENCE, "{what} was not reached");
            tokio::time::sleep(LOOK).await;
        }
        Ok(())
    }

    pub(crate) fn of(scope: &str, document: Uuid) -> Filter {
        Filter::must([Condition::matches("scope", scope.to_owned()), Condition::matches("document_id", document.to_string())])
    }

    pub(crate) async fn points(&self, scope: &str, document: Uuid) -> Fallible<u64> {
        let counted = self.qdrant.count(CountPointsBuilder::new("piloti_office").filter(Self::of(scope, document)).exact(true)).await;
        Ok(counted.ok().and_then(|counted| counted.result).map_or(0, |result| result.count))
    }

    pub(crate) async fn passage_of_an_older_cut(&self, scope: &str, document: Uuid) -> Fallible<()> {
        let payload =
            Payload::try_from(json!({ "scope": scope, "document_id": document.to_string(), "text": "Ein Absatz, wie ihn ein älterer Schnitt schnitt." }))?;
        let point = PointStruct::new(Uuid::new_v4().to_string(), NamedVectors::default().add_vector("dense", vec![0.5_f32; DENSE_SIZE]), payload);
        self.qdrant.upsert_points(UpsertPointsBuilder::new("piloti_office", vec![point]).wait(true)).await?;
        Ok(())
    }

    pub(crate) async fn passage_otherwise_cut(&self, scope: &str, document: Uuid) -> Fallible<()> {
        let one = Filter { must: [Self::of(scope, document).must, vec![Condition::matches("chunk_ordinal", 0_i64)]].concat(), ..Filter::default() };
        let text = Payload::try_from(json!({ "text": "Derselbe Absatz, wie ihn ein älterer Schnitt ließ." }))?;
        self.qdrant.set_payload(SetPayloadPointsBuilder::new("piloti_office", text).points_selector(one).wait(true)).await?;
        Ok(())
    }

    pub(crate) async fn drawings(&self, scope: &str, document: Uuid) -> Fallible<u64> {
        let drawn =
            Filter { must: [Self::of(scope, document).must, vec![Condition::matches("content_type", "drawing".to_owned())]].concat(), ..Filter::default() };
        Ok(self.qdrant.count(CountPointsBuilder::new("piloti_office").filter(drawn).exact(true)).await?.result.map_or(0, |result| result.count))
    }

    pub(crate) async fn file_names(&self, scope: &str, document: Uuid) -> Fallible<Vec<String>> {
        let found = self.qdrant.scroll(ScrollPointsBuilder::new("piloti_office").filter(Self::of(scope, document)).limit(100).with_payload(true)).await?;
        Ok(found.result.iter().filter_map(|point| point.payload.get("file_name").and_then(|name| name.as_str()).map(ToOwned::to_owned)).collect())
    }

    pub(crate) async fn payload(&self, scope: &str, document: Uuid, field: &str) -> Fallible<Value> {
        let found = self.qdrant.scroll(ScrollPointsBuilder::new("piloti_office").filter(Self::of(scope, document)).limit(1).with_payload(true)).await?;
        Ok(found.result.first().and_then(|point| point.payload.get(field)).map_or(Value::Null, |value| Value::from(value.clone())))
    }

    pub(crate) async fn objects_left(&self) -> Fallible<usize> {
        let listing = self.http.get(format!("{}?list-type=2", self.bucket_at)).send().await?.error_for_status()?.text().await?;
        Ok(listing.matches("<Key>").count())
    }

    pub(crate) fn told_found_while_read(&self, document: Uuid) -> bool {
        let id = document.to_string();
        let found_while_read = |told: &Value| text_of(told, "id") == id && text_of(told, "state") == "reading" && number_of(told, "searchable_passages") > 0;
        self.outside.told.lock().is_ok_and(|told| told.iter().any(found_while_read))
    }

    pub(crate) fn told_drawing_read(&self, document: Uuid) -> bool {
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

    pub(crate) fn told(&self, document: Uuid, state: &str) -> bool {
        let id = document.to_string();
        let said = |told: &Value, name: &str, value: &str| told.get(name).and_then(Value::as_str) == Some(value);
        self.outside.told.lock().is_ok_and(|told| told.iter().any(|told| said(told, "id", &id) && said(told, "state", state)))
    }
}

pub(crate) async fn forget_collections(qdrant: &Qdrant) -> Fallible<()> {
    for collection in qdrant.list_collections().await?.collections {
        if Collection::ALL.iter().any(|known| collection.name.starts_with(known.alias())) {
            qdrant.delete_collection(collection.name).await?;
        }
    }
    Ok(())
}

pub(crate) fn named<'a>(xml: &'a str, tag: &str) -> Vec<&'a str> {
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

pub(crate) fn text_of(value: &Value, name: &str) -> String {
    value.get(name).and_then(Value::as_str).unwrap_or_default().to_owned()
}

pub(crate) fn number_of(value: &Value, name: &str) -> i64 {
    value.get(name).and_then(Value::as_i64).unwrap_or(-1)
}

pub(crate) fn searchable(file: Uuid, scope: &str, name: &str, screening: Value) -> Value {
    json!({ "file": file, "scope": scope, "name": name, "wanted": "searchable", "reading": { "screening": screening } })
}

pub(crate) fn policy(terms: &[&str], detectors: &[&str]) -> Value {
    json!({ "check": "policy", "content_terms": terms, "detectors": detectors })
}

pub(crate) fn plans(sheets: usize, title: &str) -> Vec<u8> {
    let named: Vec<String> = (1..=sheets).map(|sheet| format!("{title} Blatt {sheet}")).collect();
    let pages: Vec<(&str, usize)> = named.iter().map(|name| (name.as_str(), STROKES_OF_A_PLAN)).collect();
    pdf::of(&pages)
}
