use super::{Collection, Country, Entry, Facts, Index, IndexError, Others, Servers, passage_id, searched_text::searched_text};
use crate::domain::{Digest, DocumentId, Org, Scope};
use crate::outside::embedding::{DEFAULT_MODEL, Embedder, Embedding};
use crate::outside::provider::{AskError, AtOnce, Provider, Secret};
use axum::extract::State;
use axum::http::header::{AUTHORIZATION, RETRY_AFTER};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::routing::post;
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use passages::{Label, Passage, Source, cut_named};
use qdrant_client::Qdrant;
use qdrant_client::qdrant::r#match::MatchValue;
use qdrant_client::qdrant::point_id::PointIdOptions;
use qdrant_client::qdrant::vector_output::Vector as Stored;
use qdrant_client::qdrant::{
    Condition, CountPointsBuilder, DeleteFieldIndexCollectionBuilder, DeletePayloadPointsBuilder, Filter, RetrievedPoint, ScrollPointsBuilder,
    SetPayloadPointsBuilder,
};
use reader::Pdf;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use testing::pdf;
use tokio::net::TcpListener;
use uuid::Uuid;

type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

const DENSE_SIZE: usize = 3072;
const STAND_IN_KEY: &str = "stand-in-key";
const TOKENS_PER_TEXT: u64 = 7;
const COST_PER_CALL: f64 = 0.000_25;
const ORG: &str = "org_index_test";

fn setting(name: &str) -> Fallible<String> {
    std::env::var(name).map_err(|_| format!("{name} is not set: the index tests need their own Qdrant (gRPC address) and Redis").into())
}

fn stand_in_vector(text: &str) -> Vec<f32> {
    let seed = Sha256::digest(text.as_bytes());
    seed.iter().cycle().take(DENSE_SIZE).enumerate().map(|(at, byte)| f32::from(*byte) - 127.5 + (at % 7) as f32).collect()
}

#[derive(Clone, Default)]
struct StandIn {
    calls: Arc<AtomicUsize>,
    bodies: Arc<Mutex<Vec<Value>>>,
}

async fn stand_in_embeddings(State(stand_in): State<StandIn>, headers: HeaderMap, Json(body): Json<Value>) -> (StatusCode, HeaderMap, Json<Value>) {
    let call = stand_in.calls.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut bodies) = stand_in.bodies.lock() {
        bodies.push(body.clone());
    }
    let refused = |status: StatusCode, message: &str| (status, HeaderMap::new(), Json(json!({ "error": { "message": message, "code": status.as_u16() } })));
    if headers.get(AUTHORIZATION).and_then(|shown| shown.to_str().ok()) != Some(&format!("Bearer {STAND_IN_KEY}")) {
        return refused(StatusCode::UNAUTHORIZED, "No auth credentials found");
    }
    let model = read(&body, "model").as_str().unwrap_or_default();
    let busy = model == "stand-in/busy" || (model == "stand-in/busy-once" && call == 0);
    if busy {
        let mut at_once = HeaderMap::new();
        at_once.insert(RETRY_AFTER, HeaderValue::from_static("0"));
        return (StatusCode::TOO_MANY_REQUESTS, at_once, Json(json!({ "error": { "message": "Rate limit exceeded", "code": 429 } })));
    }
    match model {
        "stand-in/unpaid" => return refused(StatusCode::PAYMENT_REQUIRED, "Insufficient credits"),
        "stand-in/unknown" => return refused(StatusCode::BAD_REQUEST, "stand-in/unknown is not a valid model ID"),
        "stand-in/quotes-the-key" => return refused(StatusCode::UNAUTHORIZED, &format!("Incorrect API key provided: {STAND_IN_KEY}.")),
        "stand-in/unpaid-inside-200" => {
            return (StatusCode::OK, HeaderMap::new(), Json(json!({ "error": { "message": "Insufficient credits", "code": 402 } })));
        }
        _ => {}
    }
    let texts: Vec<&str> = read(&body, "input").as_array().map(|texts| texts.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    let data: Vec<Value> = texts
        .iter()
        .enumerate()
        .rev()
        .map(|(index, text)| {
            let bytes: Vec<u8> = stand_in_vector(text).into_iter().flat_map(f32::to_le_bytes).collect();
            json!({ "object": "embedding", "index": index, "embedding": STANDARD.encode(bytes) })
        })
        .collect();
    let usage = json!({ "prompt_tokens": TOKENS_PER_TEXT * texts.len() as u64, "total_tokens": TOKENS_PER_TEXT * texts.len() as u64, "cost": COST_PER_CALL });
    (StatusCode::OK, HeaderMap::new(), Json(json!({ "id": format!("gen-{call}"), "object": "list", "model": model, "data": data, "usage": usage })))
}

async fn stand_in_provider(model: &str) -> Fallible<(Embedder, StandIn, String)> {
    let stand_in = StandIn::default();
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let base_url = format!("http://{}/api/v1", listener.local_addr()?);
    let routes = Router::new().route("/api/v1/embeddings", post(stand_in_embeddings)).with_state(stand_in.clone());
    tokio::spawn(async move { axum::serve(listener, routes).await });
    Ok((embedder(Embedding::at(&base_url, model, STAND_IN_KEY.to_owned()))?, stand_in, base_url))
}

fn embedder(embedding: Embedding) -> Fallible<Embedder> {
    let mut provider = Provider::new(AtOnce::default())?;
    provider.first_pause = Duration::from_millis(1);
    Ok(Embedder::new(provider, embedding))
}

fn servers() -> Fallible<Servers> {
    Ok(Servers {
        qdrant_url: setting("FILES_INDEX_QDRANT_URL")?,
        qdrant_key: None,
        redis_url: Secret::from(setting("FILES_INDEX_REDIS_URL")?),
        embed_base_url: crate::outside::provider::DEFAULT_BASE_URL.to_owned(),
        embed_model: DEFAULT_MODEL.to_owned(),
        office_shards: 1,
        replication: 1,
    })
}

#[derive(Debug)]
struct Filed {
    id: DocumentId,
    org: Org,
    scope: Scope,
    name: String,
    folder: String,
    sha256: Digest,
}

impl Filed {
    fn entry<'a>(&'a self, facts: &'a Facts) -> Entry<'a> {
        Entry {
            id: self.id,
            org: &self.org,
            scope: &self.scope,
            name: &self.name,
            folder: &self.folder,
            size: 4711,
            sha256: &self.sha256,
            facts,
            learned: None,
        }
    }
}

fn a_file(scope: &str, name: &str, folder: &str) -> Fallible<Filed> {
    Ok(Filed {
        id: DocumentId(Uuid::new_v4()),
        org: Org::parse(ORG)?,
        scope: Scope::parse(scope)?,
        name: name.to_owned(),
        folder: folder.to_owned(),
        sha256: Digest(Sha256::digest(name.as_bytes()).to_vec()),
    })
}

fn passages_of(pages: &[&str]) -> Fallible<Vec<Passage>> {
    let pdf = Pdf::open(pdf::of(&pages.iter().map(|page| (*page, 0)).collect::<Vec<_>>())).map_err(|error| format!("the test PDF does not open: {error}"))?;
    let read: Vec<reader::Page> = pdf.pages().into_iter().collect::<Result<_, _>>().map_err(|error| format!("a test page does not read: {error}"))?;
    let passages = cut_named(&read, Source::Office, Label { file_name: "Brandschutzkonzept.pdf", doc_class: None });
    if passages.len() < pages.len() {
        return Err(format!("{} pages gave only {} passages", pages.len(), passages.len()).into());
    }
    Ok(passages)
}

static ABSENT: Value = Value::Null;

fn read<'a>(of: &'a Value, name: &str) -> &'a Value {
    of.get(name).unwrap_or(&ABSENT)
}

struct Written {
    id: String,
    payload: Value,
    dense: usize,
    lexical: usize,
}

struct World {
    index: Index,
    embedder: Embedder,
    qdrant: Qdrant,
    redis: redis::Client,
}

impl World {
    async fn open() -> Fallible<Self> {
        let servers = servers()?;
        let qdrant = Qdrant::from_url(&servers.qdrant_url).skip_compatibility_check().build()?;
        let redis = redis::Client::open(servers.redis_url.exposed())?;
        let (embedder, _, _) = stand_in_provider("stand-in/embedding").await?;
        Ok(Self { index: Index::new(servers)?, embedder, qdrant, redis })
    }

    async fn write(&self, file: &Filed, facts: &Facts, passages: &[Passage]) -> Fallible<usize> {
        let texts: Vec<String> = passages.iter().map(|passage| passage.embedded(&file.name, facts.doc_class.as_deref())).collect();
        let embedded = self.embedder.embed(&texts).await?;
        Ok(self.index.replace(file.entry(facts), passages, embedded.vectors).await?)
    }

    async fn written(&self, file: &Filed) -> Fallible<Vec<Written>> {
        let of_file = Filter::must([Condition::matches("scope", file.scope.as_str().to_owned()), Condition::matches("document_id", file.id.0.to_string())]);
        let alias = Collection::of(file.scope.as_str()).alias();
        let found = self.qdrant.scroll(ScrollPointsBuilder::new(alias).filter(of_file).limit(100).with_payload(true).with_vectors(true)).await?.result;
        let mut written = found.into_iter().map(written).collect::<Fallible<Vec<_>>>()?;
        written.sort_by_key(|point| read(&point.payload, "chunk_ordinal").as_i64());
        Ok(written)
    }

    async fn version(&self, scope: &str) -> Fallible<i64> {
        let mut connection = self.redis.get_multiplexed_async_connection().await?;
        let version: Option<i64> = redis::cmd("GET").arg(format!("knowledge:collection-version:{scope}")).query_async(&mut connection).await?;
        Ok(version.unwrap_or(0))
    }
}

fn written(point: RetrievedPoint) -> Fallible<Written> {
    let id = match point.id.and_then(|id| id.point_id_options) {
        Some(PointIdOptions::Uuid(id)) => id,
        other => return Err(format!("a passage has the id {other:?}, not a UUID").into()),
    };
    let vectors = point.vectors.ok_or("a passage came back without vectors")?;
    let dense = match vectors.get_vector_by_name("dense") {
        Some(Stored::Dense(dense)) => dense.data.len(),
        other => return Err(format!("a passage has the dense vector {other:?}").into()),
    };
    let lexical = match vectors.get_vector_by_name("lexical") {
        Some(Stored::Sparse(lexical)) => lexical.indices.len(),
        _ => 0,
    };
    Ok(Written { id, payload: Value::Object(point.payload.into_iter().map(|(key, value)| (key, Value::from(value))).collect()), dense, lexical })
}

fn at<T>(items: &[T], place: usize) -> Fallible<&T> {
    items.get(place).ok_or_else(|| format!("there are only {} of them, none at {place}", items.len()).into())
}

fn scope(prefix: &str) -> String {
    format!("{prefix}{}", Uuid::new_v4().simple())
}

const THREE_PAGES: [&str; 3] = [
    "Brandschutzkonzept Kindertagesstaette\nDer erste Rettungsweg fuehrt ueber den Flur ins Freie.",
    "Der zweite Rettungsweg fuehrt ueber die Aussentreppe.\nNotwendige Flure sind mindestens 1,50 m breit.",
    "Feuerloescher stehen in jedem Geschoss bereit.",
];

#[tokio::test]
async fn index_embedding_returns_vectors_in_order_with_what_they_cost() -> Fallible<()> {
    let (embedder, stand_in, _) = stand_in_provider("stand-in/embedding").await?;
    let texts: Vec<String> = (0..150).map(|at| format!("Passage {at}")).collect();
    let embedded = embedder.embed(&texts).await?;
    assert_eq!(embedded.vectors.len(), 150);
    for (text, vector) in texts.iter().zip(&embedded.vectors) {
        assert_eq!(vector, &stand_in_vector(text), "{text}");
    }
    assert_eq!(embedded.calls.len(), 3);
    assert_eq!(embedded.tokens(), TOKENS_PER_TEXT * 150);
    assert!((embedded.cost_usd() - 3.0 * COST_PER_CALL).abs() < 1e-12);
    assert!(embedded.calls.iter().all(|call| call.model == "stand-in/embedding" && call.generation.is_some()));
    assert_eq!(embedder.embed(&[]).await?.vectors.len(), 0);
    let bodies = stand_in.bodies.lock().map_err(|_| "the stand-in lost its record")?;
    let sizes: Vec<usize> = bodies.iter().map(|body| read(body, "input").as_array().map_or(0, Vec::len)).collect();
    assert_eq!(sizes.iter().sum::<usize>(), 150);
    assert_eq!(sizes.iter().max(), Some(&64));
    for body in bodies.iter() {
        assert_eq!((read(body, "encoding_format"), read(body, "input_type"), read(body, "truncate")), (&json!("base64"), &json!("passage"), &json!("NONE")));
    }
    Ok(())
}

#[tokio::test]
async fn index_embedding_quotes_a_refusal_without_the_key_it_repeats() -> Fallible<()> {
    let (leaky, _, _) = stand_in_provider("stand-in/quotes-the-key").await?;
    let refused = leaky.embed(&["Seite eins.".to_owned()]).await;
    let quoted = matches!(&refused, Err(AskError::Rejected { status: 401, message }) if message.contains("[key]") && !message.contains(STAND_IN_KEY));
    assert!(quoted, "{refused:?}");
    Ok(())
}

#[tokio::test]
async fn index_embedding_tells_the_outcomes_apart() -> Fallible<()> {
    let text = ["Seite eins.".to_owned()];
    let (busy, asked, _) = stand_in_provider("stand-in/busy").await?;
    assert!(matches!(busy.embed(&text).await, Err(AskError::Busy(message)) if message.contains("Rate limit")));
    assert_eq!(asked.calls.load(Ordering::SeqCst), 4);
    let (busy_once, asked, _) = stand_in_provider("stand-in/busy-once").await?;
    assert_eq!(busy_once.embed(&text).await?.vectors, [stand_in_vector("Seite eins.")]);
    assert_eq!(asked.calls.load(Ordering::SeqCst), 2);
    let (unpaid, asked, _) = stand_in_provider("stand-in/unpaid").await?;
    assert!(matches!(unpaid.embed(&text).await, Err(AskError::RefusedPayment(message)) if message.contains("Insufficient credits")));
    assert_eq!(asked.calls.load(Ordering::SeqCst), 1);
    let (unpaid_inside, _, _) = stand_in_provider("stand-in/unpaid-inside-200").await?;
    assert!(matches!(unpaid_inside.embed(&text).await, Err(AskError::RefusedPayment(_))));
    let (unknown, asked, address) = stand_in_provider("stand-in/unknown").await?;
    assert!(matches!(unknown.embed(&text).await, Err(AskError::Rejected { status: 400, message }) if message.contains("not a valid model")));
    assert_eq!(asked.calls.load(Ordering::SeqCst), 1);
    let wrong_key = embedder(Embedding::at(&address, DEFAULT_MODEL, "another-key".to_owned()))?;
    assert!(matches!(wrong_key.embed(&text).await, Err(AskError::Rejected { status: 401, .. })));
    let closed = TcpListener::bind("127.0.0.1:0").await?.local_addr()?;
    let nobody = embedder(Embedding::at(&format!("http://{closed}/api/v1"), DEFAULT_MODEL, STAND_IN_KEY.to_owned()))?;
    assert!(matches!(nobody.embed(&text).await, Err(AskError::Unreachable(_))));
    Ok(())
}

#[tokio::test]
async fn index_replace_writes_what_the_readers_expect() -> Fallible<()> {
    let world = World::open().await?;
    let file = a_file(&scope("proj_"), "Brandschutzkonzept.pdf", "Brandschutz/Fluchtwege")?;
    let mut passages = passages_of(&THREE_PAGES)?;
    passages.last_mut().ok_or("no passage to tear")?.text = "Feuerloescher stehen in jedem Ge-\nschoss bereit.".to_owned();
    let before = world.version(file.scope.as_str()).await?;
    assert_eq!(world.write(&file, &Facts::default(), &passages).await?, passages.len());
    let written = world.written(&file).await?;
    assert_eq!(written.len(), passages.len());
    let version = hex::encode(&file.sha256.0);
    for ((ordinal, passage), point) in passages.iter().enumerate().zip(&written) {
        let id = passage_id(file.scope.as_str(), &file.id.0.to_string(), &version, ordinal, &passage.text).to_string();
        assert_eq!(point.id, id);
        assert_eq!(point.dense, DENSE_SIZE);
        assert!(point.lexical > 0, "the server made no BM25 vector for {:?}", passage.text);
        let expected = json!({
            "scope": file.scope.as_str(), "chunk_id": id, "text": passage.text, "text_stem": searched_text(&passage.text), "file_name": "Brandschutzkonzept.pdf",
            "file_size": 4711, "document_id": file.id.0.to_string(), "office_id": ORG, "reading_order": passage.page, "chunk_ordinal": ordinal,
            "folder_ancestors": ["brandschutz", "brandschutz/fluchtwege"], "chunk_doc_class": "", "paragraph_refs": [],
            "content_hash": format!("sha256:{version}"),
        });
        for (field, value) in expected.as_object().into_iter().flatten() {
            assert_eq!(read(&point.payload, field), value, "{field}");
        }
        for (field, value) in serde_json::to_value(&passage.place)?.as_object().into_iter().flatten() {
            assert_eq!(read(&point.payload, field), value, "{field}");
        }
        assert!(read(&point.payload, "indexed_at").as_i64().is_some_and(|at| at > 1_700_000_000));
        for absent in ["released", "doc_class", "project_id", "grid_document_id", "folder_path", "licence_class"] {
            assert_eq!(point.payload.get(absent), None, "{absent}");
        }
    }
    let torn = written.last().ok_or("no passage was written")?;
    assert_eq!(read(&torn.payload, "text_stem"), &json!("Feuerloescher stehen in jedem Geschoss bereit."));
    assert!(world.version(file.scope.as_str()).await? > before);
    Ok(())
}

#[tokio::test]
async fn index_replace_keeps_unchanged_passages_and_removes_older_ones() -> Fallible<()> {
    let world = World::open().await?;
    let file = a_file(&scope("proj_"), "Brandschutzkonzept.pdf", "")?;
    let untouched = a_file(file.scope.as_str(), "Baubeschreibung.pdf", "")?;
    let first = passages_of(&THREE_PAGES)?;
    world.write(&file, &Facts::default(), &first).await?;
    world.write(&untouched, &Facts::default(), &first).await?;
    let before = world.written(&file).await?;
    let elsewhere = Filter::must([Condition::matches("document_id", file.id.0.to_string())]);
    let written_by_another = qdrant_client::Payload::try_from(json!({ "tags": ["brandschutz"], "superseded": true, "topics": ["flure"] }))?;
    world.qdrant.set_payload(SetPayloadPointsBuilder::new(Collection::Office.alias(), written_by_another).points_selector(elsewhere).wait(true)).await?;

    let mut second = first.clone();
    second.truncate(2);
    second.last_mut().ok_or("no passage to change")?.text = "Der zweite Rettungsweg fuehrt ueber ein Fenster.".to_owned();
    let version = world.version(file.scope.as_str()).await?;
    assert_eq!(world.write(&file, &Facts::default(), &second).await?, 2);

    let after = world.written(&file).await?;
    assert_eq!(after.len(), 2);
    assert_eq!(at(&after, 0)?.id, at(&before, 0)?.id);
    assert_ne!(at(&after, 1)?.id, at(&before, 1)?.id);
    assert_eq!(read(&at(&after, 1)?.payload, "text"), &json!("Der zweite Rettungsweg fuehrt ueber ein Fenster."));
    for point in &after {
        assert_eq!(read(&point.payload, "superseded"), &json!(false), "only the declaration says whether a document is superseded");
        assert_eq!((point.payload.get("tags"), point.payload.get("topics")), (None, None), "nothing another writer set survives a read");
    }
    assert_eq!(world.written(&untouched).await?.len(), first.len());
    assert!(world.version(file.scope.as_str()).await? > version);

    assert_eq!(world.write(&file, &Facts::default(), &[]).await?, 0);
    assert_eq!(world.written(&file).await?.len(), 0);
    assert_eq!(world.written(&untouched).await?.len(), first.len());
    Ok(())
}

#[tokio::test]
async fn index_replace_in_the_corpus_removes_the_older_points_the_python_ingest_wrote_without_a_document_id() -> Fallible<()> {
    let world = World::open().await?;
    let passages = passages_of(&THREE_PAGES)?;
    let office = scope("proj_");
    for (corpus, unstamped_go) in [("base_corpus", true), (office.as_str(), false)] {
        let (file, other) = (a_file(corpus, "OIB-Richtlinie 2 Erlaeuterungen.pdf", "")?, a_file(corpus, "Anderes.pdf", "")?);
        world.write(&file, &Facts::default(), &passages).await?;
        world.write(&other, &Facts::default(), &passages).await?;
        let alias = Collection::of(corpus).alias();
        let unstamped = |name: &str| Filter::must([Condition::matches("file_name", MatchValue::Keyword(name.to_owned())), Condition::is_empty("document_id")]);
        for id in [&file, &other] {
            let of_id = Filter::must([Condition::matches("document_id", id.id.0.to_string())]);
            world.qdrant.delete_payload(DeletePayloadPointsBuilder::new(alias, vec!["document_id".to_owned()]).points_selector(of_id).wait(true)).await?;
        }
        let count = |name: String| {
            let counted = world.qdrant.count(CountPointsBuilder::new(alias).filter(unstamped(&name)).exact(true));
            async move { Fallible::Ok(counted.await?.result.map_or(0, |counted| counted.count)) }
        };
        let (old, kept) = (count(file.name.clone()).await?, count(other.name.clone()).await?);
        assert!(old >= passages.len() as u64 && kept >= passages.len() as u64);

        let mut second = passages.clone();
        second.truncate(2);
        assert_eq!(world.write(&file, &Facts::default(), &second).await?, 2);

        let remaining = count(file.name.clone()).await?;
        assert_eq!(remaining == 0, unstamped_go, "{corpus}: {remaining} unstamped points of the file are left");
        assert_eq!(world.written(&file).await?.len(), 2);
        assert_eq!(count(other.name.clone()).await?, kept, "{corpus}: another file is untouched");
    }
    Ok(())
}

#[tokio::test]
async fn index_a_file_written_batch_by_batch_is_the_file_written_whole() -> Fallible<()> {
    let world = World::open().await?;
    let file = a_file(&scope("proj_"), "Brandschutzkonzept.pdf", "")?;
    let passages = passages_of(&THREE_PAGES)?;
    let texts: Vec<String> = passages.iter().map(|passage| passage.embedded(&file.name, None)).collect();
    let vectors = world.embedder.embed(&texts).await?.vectors;
    let (head, tail) = passages.split_at(1);
    let (head_vectors, tail_vectors) = vectors.split_at(1);
    let version = world.version(file.scope.as_str()).await?;
    world.index.write(file.entry(&Facts::default()), tail, tail_vectors.to_vec(), 1, Others::Removed).await?;
    assert!(world.version(file.scope.as_str()).await? > version, "a batch is found at once, not after the cache expires");
    world.index.write(file.entry(&Facts::default()), head, head_vectors.to_vec(), 0, Others::Kept).await?;
    let batched: Vec<String> = world.written(&file).await?.into_iter().map(|point| point.id).collect();
    assert_eq!(batched.len(), passages.len(), "a later batch keeps what an earlier one wrote");

    world.write(&file, &Facts::default(), &passages).await?;
    let whole: Vec<String> = world.written(&file).await?.into_iter().map(|point| point.id).collect();
    assert_eq!(whole, batched, "the whole file written again finds every passage under the id its batch gave it");
    Ok(())
}

#[tokio::test]
async fn index_remove_leaves_nothing_of_the_file() -> Fallible<()> {
    let world = World::open().await?;
    let file = a_file(&scope("office_shelf_"), "Raumprogramm.pdf", "")?;
    let kept = a_file(file.scope.as_str(), "Raumkatalog.pdf", "")?;
    let passages = passages_of(&THREE_PAGES)?;
    world.write(&file, &Facts::default(), &passages).await?;
    world.write(&kept, &Facts::default(), &passages).await?;
    let version = world.version(file.scope.as_str()).await?;
    world.index.remove(&file.scope, file.id).await?;
    assert_eq!(world.written(&file).await?.len(), 0);
    assert_eq!(world.written(&kept).await?.len(), passages.len());
    assert!(world.version(file.scope.as_str()).await? > version);
    world.index.remove(&file.scope, file.id).await?;
    Ok(())
}

#[tokio::test]
async fn index_marks_law_and_licence_as_the_readers_filter_them() -> Fallible<()> {
    let world = World::open().await?;
    let passages = passages_of(&THREE_PAGES)?;
    let unmarked = a_file(&scope("corpus_test_"), "Bauordnung.pdf", "")?;
    world.write(&unmarked, &Facts::default(), &passages).await?;
    assert_eq!(read(&at(&world.written(&unmarked).await?, 0)?.payload, "released"), &json!(false));

    let marked = a_file(unmarked.scope.as_str(), "OIB-Richtlinie 2.pdf", "")?;
    let facts: Facts = serde_json::from_value(json!({
        "licence": "public_restricted", "quote_limit": 300, "ai_processing_attested": true, "edition": "oib-2023", "country": "AT", "released": true,
        "doc_class": "oib_guideline", "filed_mail": true, "written_by_agent": { "approved_by": "Ada Architektin", "producer": "" },
        "project": { "facts": { "federal_state": "wien", "building_class": [4, 2], "uses": ["wohnen"] }, "status": "active" },
    }))?;
    assert_eq!(facts.country, Some(Country::try_from("AT".to_owned())?));
    world.write(&marked, &facts, &passages).await?;
    let written = world.written(&marked).await?;
    let payload = &at(&written, 0)?.payload;
    let expected = json!({
        "licence_class": "public_restricted", "quote_max_chars": 300, "ai_processing_attested": true, "knowledge_edition_id": "oib-2023", "country_id": "AT",
        "released": true, "doc_class": "oib_richtlinie", "chunk_doc_class": "oib_richtlinie", "source_format": "mail", "authored_by": "agent",
        "approved_by": "Ada Architektin", "project_status": "active",
        "project_facts": { "federal_state": "wien", "building_class": [2, 4], "construction_method": [], "uses": ["wohnen"], "work_type": [] },
    });
    for (field, value) in expected.as_object().into_iter().flatten() {
        assert_eq!(&payload[field], value, "{field}");
    }
    assert_eq!(payload.get("producer"), None);
    Ok(())
}

#[tokio::test]
async fn index_a_declaration_alone_rewrites_what_a_person_decided() -> Fallible<()> {
    let world = World::open().await?;
    let file = a_file(&scope("proj_"), "Baubeschreibung.pdf", "")?;
    let passages = passages_of(&["Nach OENORM B 1800, siehe Plan A-101 und lt. Brandschutzkonzept."])?;
    let decided: Facts = serde_json::from_value(json!({
        "licence": "licensed", "tags": ["Brandschutz", "Schnitt"], "type_tag": "Grundriss", "topics": ["Fluchtweg"], "superseded": true,
    }))?;
    world.write(&file, &decided, &passages).await?;
    let payload = at(&world.written(&file).await?, 0)?.payload.clone();
    let expected = json!({
        "references": ["norm:önorm b 1800", "plan:a-101", "document:fire_safety_concept"], "tags": ["Grundriss", "Brandschutz"],
        "topics": ["Fluchtweg"], "superseded": true, "licence_class": "licensed",
    });
    for (field, value) in expected.as_object().into_iter().flatten() {
        assert_eq!(read(&payload, field), value, "{field}");
    }

    let newer = Digest(Sha256::digest(b"the next version").to_vec());
    world.index.place(Entry { sha256: &newer, ..file.entry(&Facts::default()) }).await?;
    let placed = at(&world.written(&file).await?, 0)?.payload.clone();
    assert_eq!(read(&placed, "content_hash"), read(&payload, "content_hash"), "a passage names the version it was read from, not the one filed since");
    assert_eq!(read(&placed, "superseded"), &json!(false));
    for cleared in ["tags", "topics", "licence_class"] {
        assert_eq!(placed.get(cleared), None, "a declaration that no longer says {cleared} clears it");
    }
    assert_eq!(read(&placed, "references"), read(&expected, "references"), "a declaration leaves what was read");
    Ok(())
}

#[tokio::test]
async fn index_a_declaration_names_the_version_of_passages_indexed_before_they_carried_it() -> Fallible<()> {
    let world = World::open().await?;
    let file = a_file(&scope("proj_"), "Protokoll-Statik.md", "")?;
    let model = a_file(file.scope.as_str(), "Bestand.ifc", "")?;
    let passages = passages_of(&THREE_PAGES)?;
    for filed in [&file, &model] {
        world.write(filed, &Facts::default(), &passages).await?;
        let of_filed = Filter::must([Condition::matches("scope", filed.scope.as_str().to_owned()), Condition::matches("document_id", filed.id.0.to_string())]);
        let unnamed = DeletePayloadPointsBuilder::new(Collection::Office.alias(), vec!["content_hash".to_owned()]).points_selector(of_filed).wait(true);
        world.qdrant.delete_payload(unnamed).await?;
        assert!(world.written(filed).await?.iter().all(|point| point.payload.get("content_hash").is_none()));
        world.index.place(filed.entry(&Facts::default())).await?;
    }
    let version = json!(format!("sha256:{}", hex::encode(&file.entry(&Facts::default()).sha256.0)));
    let placed = world.written(&file).await?;
    assert_eq!(placed.len(), passages.len());
    assert!(placed.iter().all(|point| read(&point.payload, "content_hash") == &version), "every passage names the version it was read from");
    assert!(world.written(&model).await?.iter().all(|point| point.payload.get("content_hash").is_none()), "a model is indexed from its digest");
    Ok(())
}

#[tokio::test]
async fn index_refuses_a_collection_written_with_another_embedding() -> Fallible<()> {
    let world = World::open().await?;
    world.index.open(Collection::Office, DENSE_SIZE as u64).await?;
    world.index.open(Collection::Corpus, DENSE_SIZE as u64).await?;
    let other_model = Index::new(Servers { embed_model: "openai/text-embedding-3-small".to_owned(), ..servers()? })?;
    let refused = other_model.open(Collection::Office, DENSE_SIZE as u64).await;
    assert!(
        matches!(&refused, Err(IndexError::Different { collection: "piloti_office", differences }) if differences.len() == 1 && differences.iter().all(|difference| difference.contains("embedding"))),
        "{refused:?}"
    );
    let other_size = world.index.open(Collection::Office, 1536).await;
    assert!(
        matches!(&other_size, Err(IndexError::Different { differences, .. }) if differences.len() == 1 && differences.iter().all(|difference| difference.contains("dense"))),
        "{other_size:?}"
    );
    let file = a_file(&scope("proj_"), "Plan.pdf", "")?;
    let uneven = world.index.replace(file.entry(&Facts::default()), &passages_of(&THREE_PAGES)?, vec![vec![0.5; DENSE_SIZE]]).await;
    assert!(matches!(uneven, Err(IndexError::Uneven { passages: 3, vectors: 1 })));
    Ok(())
}

#[tokio::test]
async fn index_adds_a_field_a_collection_made_before_it_lacks() -> Fallible<()> {
    let world = World::open().await?;
    world.index.open(Collection::Office, DENSE_SIZE as u64).await?;
    world.qdrant.delete_field_index(DeleteFieldIndexCollectionBuilder::new(Collection::Office.alias(), "file_name").wait(true)).await?;
    world.index.open(Collection::Office, DENSE_SIZE as u64).await?;
    let described = world.qdrant.collection_info(Collection::Office.alias()).await?.result.ok_or("not described")?;
    assert!(described.payload_schema.contains_key("file_name"), "the missing field is added, not refused");
    Ok(())
}

async fn counted_redis(redis_url: &str) -> Fallible<(String, Arc<AtomicUsize>)> {
    let target = redis_url.trim_start_matches("redis://").trim_end_matches('/').to_owned();
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let at = format!("redis://{}", listener.local_addr()?);
    let opened = Arc::new(AtomicUsize::new(0));
    let counted = Arc::clone(&opened);
    tokio::spawn(async move {
        while let Ok((mut caller, _)) = listener.accept().await {
            counted.fetch_add(1, Ordering::SeqCst);
            let target = target.clone();
            tokio::spawn(async move {
                if let Ok(mut redis) = tokio::net::TcpStream::connect(target).await {
                    let _ = tokio::io::copy_bidirectional(&mut caller, &mut redis).await;
                }
            });
        }
    });
    Ok((at, opened))
}

#[tokio::test]
async fn index_writes_raise_the_version_over_one_connection() -> Fallible<()> {
    let world = World::open().await?;
    let (redis_url, opened) = counted_redis(&setting("FILES_INDEX_REDIS_URL")?).await?;
    let index = Index::new(Servers { redis_url: Secret::from(redis_url), ..servers()? })?;
    let file = a_file(&scope("office_versions_"), "Raumprogramm.pdf", "")?;
    world.write(&file, &Facts::default(), &passages_of(&THREE_PAGES)?).await?;
    let version = world.version(file.scope.as_str()).await?;
    for _ in 0..4 {
        index.remove(&file.scope, file.id).await?;
    }
    assert_eq!(world.version(file.scope.as_str()).await?, version + 4);
    assert_eq!(opened.load(Ordering::SeqCst), 1, "every write raises the version over the same connection");
    Ok(())
}
