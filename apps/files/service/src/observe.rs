use crate::domain::{DocumentId, FileId, Org};
use crate::provider::{Observation, Secret};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tokio::time::{Instant, timeout_at};
use tracing::warn;
use uuid::Uuid;

const TRACE_NAME: &str = "file-read";
const SCORE_EVENT: &str = "score-create";
const PLACE_SCORE: &str = "processing-location-compliant";
const SCORE_WRITER: &str = "files";
const SCORE_ID_NAMESPACE: Uuid = Uuid::from_u128(0x6f1c_2a52_4f7e_4f43_9c39_2f0f_8a8f_6d5e);
const INGESTION_PATH: &str = "/api/public/ingestion";
const SEND_TIMEOUT: Duration = Duration::from_secs(5);
const GATHERED_FOR: Duration = Duration::from_secs(1);
pub const MOST_EVENTS: usize = 50;
const MOST_BYTES: usize = 1 << 20;

tokio::task_local! {
    static READ: Option<Trace>;
}

#[derive(Debug, Clone)]
pub struct Sink {
    pub host: String,
    pub public_key: String,
    pub secret_key: Secret,
    pub environment: Option<String>,
    pub release: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct FileRead {
    pub org: Org,
    pub document: DocumentId,
    pub file: FileId,
    pub words_stay_out: bool,
}

#[derive(Debug, Clone)]
pub struct Tracer {
    sink: Arc<Sink>,
    events: mpsc::UnboundedSender<String>,
}

#[derive(Debug, Default)]
struct Seen {
    calls: u64,
    cost_usd: f64,
    places: BTreeSet<String>,
}

#[derive(Debug, Clone)]
pub struct Trace {
    tracer: Tracer,
    id: String,
    read: Arc<FileRead>,
    started: OffsetDateTime,
    seen: Arc<Mutex<Seen>>,
}

impl Tracer {
    pub fn start(sink: Sink) -> Result<(Self, JoinHandle<()>), reqwest::Error> {
        let client = reqwest::Client::builder().timeout(SEND_TIMEOUT).build()?;
        let (events, gathered) = mpsc::unbounded_channel();
        let sink = Arc::new(sink);
        let sending = tokio::spawn(send(client, Arc::clone(&sink), gathered));
        Ok((Self { sink, events }, sending))
    }

    pub fn open(&self, read: FileRead) -> Trace {
        let id = Uuid::new_v4().simple().to_string();
        Trace { tracer: self.clone(), id, read: Arc::new(read), started: OffsetDateTime::now_utc(), seen: Arc::default() }
    }

    fn event(&self, kind: &str, at: OffsetDateTime, mut body: Value) {
        let release = if kind == SCORE_EVENT { &None } else { &self.sink.release };
        for (field, value) in [("environment", &self.sink.environment), ("release", release)] {
            if let (Some(value), Some(body)) = (value, body.as_object_mut()) {
                body.insert(field.to_owned(), json!(value));
            }
        }
        let event = json!({ "id": Uuid::new_v4().simple().to_string(), "type": kind, "timestamp": stamp(at), "body": body });
        if self.events.send(event.to_string()).is_err() {
            warn!(kind, "the trace store is no longer sent to, and this event is lost");
        }
    }
}

impl Trace {
    fn opened(&self, outcome: Option<(&str, &Seen)>) {
        let read = &self.read;
        let mut metadata = json!({ "document_id": read.document.0, "file_id": read.file.0, "organization_id": read.org.as_str() });
        if let (Some((outcome, seen)), Some(metadata)) = (outcome, metadata.as_object_mut()) {
            metadata.insert("outcome".to_owned(), json!(outcome));
            metadata.insert("model_calls".to_owned(), json!(seen.calls));
            metadata.insert("cost_usd".to_owned(), json!(seen.cost_usd));
            metadata.insert("seconds".to_owned(), json!((OffsetDateTime::now_utc() - self.started).as_seconds_f64()));
        }
        let body = json!({ "id": self.id, "timestamp": stamp(self.started), "name": TRACE_NAME, "tags": self.tracer.sink.tags, "metadata": metadata });
        self.tracer.event("trace-create", self.started, body);
    }

    fn note(&self, seen: &Observation) {
        let place = format!("{}:{}", seen.placed.subprocessor, seen.placed.processing_location);
        let first_there = {
            let mut so_far = self.seen.lock().unwrap_or_else(PoisonError::into_inner);
            if so_far.calls == 0 {
                self.opened(None);
            }
            so_far.calls += 1;
            so_far.cost_usd += seen.call.as_ref().and_then(|call| call.cost_usd).unwrap_or(0.0);
            so_far.places.insert(place.clone())
        };
        if first_there {
            self.placed(&place, seen);
        }
        let seen = if self.read.words_stay_out { seen.clone().without_text() } else { seen.clone() };
        let ended = seen.asked + Duration::from_millis(seen.millis);
        let mut metadata = json!({
            "requested_model": seen.requested_model, "organization_id": self.read.org.as_str(), "processing_location": seen.placed.processing_location,
            "subprocessor": seen.placed.subprocessor, "processing_location_compliant": seen.placed.compliant,
        });
        let mut body = json!({
            "id": Uuid::new_v4().simple().to_string(), "traceId": self.id, "name": format!("file.{}", seen.step.role()), "startTime": stamp(seen.asked),
            "endTime": stamp(ended), "model": seen.call.as_ref().map_or(&seen.requested_model, |call| &call.model), "input": seen.input,
            "output": seen.output, "level": if seen.error.is_some() { "ERROR" } else { "DEFAULT" }, "statusMessage": seen.error,
        });
        if let (Some(call), Some(body), Some(metadata)) = (&seen.call, body.as_object_mut(), metadata.as_object_mut()) {
            let fresh = call.input_tokens.saturating_sub(call.cached_tokens);
            let total = call.input_tokens + call.output_tokens;
            body.insert(
                "usageDetails".to_owned(),
                json!({ "input": fresh, "input_cache_read": call.cached_tokens, "output": call.output_tokens, "total": total }),
            );
            metadata.insert("provider_generation_id".to_owned(), json!(call.generation));
            metadata.insert("own_key".to_owned(), json!(call.own_key));
            if let Some(cost) = call.cost_usd {
                body.insert("costDetails".to_owned(), json!({ "total": cost }));
            }
        }
        if let Some(body) = body.as_object_mut() {
            body.insert("metadata".to_owned(), metadata);
        }
        self.tracer.event("generation-create", seen.asked, body);
    }

    fn placed(&self, place: &str, seen: &Observation) {
        let id = Uuid::new_v5(&SCORE_ID_NAMESPACE, format!("{}:{SCORE_WRITER}:{PLACE_SCORE}:{place}", self.id).as_bytes());
        let body = json!({
            "id": id.to_string(), "traceId": self.id, "name": PLACE_SCORE, "value": u8::from(seen.placed.compliant), "dataType": "BOOLEAN",
            "metadata": {
                "writer": SCORE_WRITER, "item": place, "processing_location": seen.placed.processing_location,
                "subprocessor": seen.placed.subprocessor, "processing_location_compliant": seen.placed.compliant,
            },
        });
        self.tracer.event(SCORE_EVENT, seen.asked, body);
    }

    pub fn close(&self, outcome: &str) {
        let seen = self.seen.lock().unwrap_or_else(PoisonError::into_inner);
        if seen.calls > 0 {
            self.opened(Some((outcome, &seen)));
        }
    }
}

pub async fn traced<T>(trace: Option<Trace>, reading: impl Future<Output = T>) -> T {
    READ.scope(trace, reading).await
}

pub fn note(seen: &Observation) {
    let _ = READ.try_with(|trace| trace.as_ref().map(|trace| trace.note(seen)));
}

fn stamp(at: OffsetDateTime) -> String {
    at.format(&Rfc3339).unwrap_or_default()
}

async fn send(client: reqwest::Client, sink: Arc<Sink>, mut gathered: mpsc::UnboundedReceiver<String>) {
    let url = format!("{}{INGESTION_PATH}", sink.host.trim_end_matches('/'));
    let mut waiting = None;
    loop {
        let first = match waiting.take() {
            Some(event) => event,
            None => match gathered.recv().await {
                Some(event) => event,
                None => return,
            },
        };
        let (mut bytes, full_at) = (first.len(), Instant::now() + GATHERED_FOR);
        let mut chunk = vec![first];
        while chunk.len() < MOST_EVENTS {
            match timeout_at(full_at, gathered.recv()).await {
                Ok(Some(event)) if bytes + event.len() > MOST_BYTES => {
                    waiting = Some(event);
                    break;
                }
                Ok(Some(event)) => {
                    bytes += event.len();
                    chunk.push(event);
                }
                Ok(None) | Err(_) => break,
            }
        }
        let body = format!("{{\"batch\":[{}]}}", chunk.join(","));
        let asked = client.post(&url).basic_auth(&sink.public_key, Some(&sink.secret_key.0)).header(reqwest::header::CONTENT_TYPE, "application/json");
        match asked.body(body).send().await {
            Ok(answer) if answer.status().is_success() => {}
            Ok(answer) => warn!(status = answer.status().as_u16(), events = chunk.len(), "the trace store refused a part of the traces, and it is lost"),
            Err(error) => warn!(error = %error.without_url(), events = chunk.len(), "the trace store could not be reached, and a part of the traces is lost"),
        }
    }
}
