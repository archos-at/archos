pub(crate) mod meters;

use crate::domain::{DocumentId, FileId, Org};
use crate::outside::provider::{Observation, Secret};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use opentelemetry::trace::{Span as _, SpanKind, Status, TraceContextExt, Tracer as _, TracerProvider as _};
use opentelemetry::{Array, Context, KeyValue, StringValue};
use opentelemetry_otlp::{ExporterBuildError, Protocol, SpanExporter, WithExportConfig, WithHttpConfig};
use opentelemetry_sdk::Resource;
use opentelemetry_sdk::trace::{BatchConfigBuilder, BatchSpanProcessor, SdkTracer, SdkTracerProvider};
use serde_json::{Map, Value, json};
use std::collections::{BTreeSet, HashMap};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, SystemTime};
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;
use tokio::sync::mpsc;
use tokio::sync::mpsc::error::TrySendError;
use tokio::task::JoinHandle;
use tokio::time::{Instant, timeout_at};
use tracing::warn;
use uuid::Uuid;

const TRACE_NAME: &str = "file-read";
const SCORE_EVENT: &str = "score-create";
const PLACE_SCORE: &str = "processing-location-compliant";
const WRITER: &str = "files";
const SCORE_ID_NAMESPACE: Uuid = Uuid::from_u128(0x6f1c_2a52_4f7e_4f43_9c39_2f0f_8a8f_6d5e);
pub const SPANS_PATH: &str = "/api/public/otel/v1/traces";
pub const SCORES_PATH: &str = "/api/public/ingestion";
const SEND_TIMEOUT: Duration = Duration::from_secs(5);
const GATHERED_FOR: Duration = Duration::from_secs(1);
pub(crate) const MOST_EVENTS: usize = 50;
const MOST_REASON: usize = 300;
const MOST_WAITING: usize = 2048;

tokio::task_local! {
    static READ: Option<Trace>;
}

#[derive(Debug, Clone)]
pub(crate) struct Sink {
    pub(crate) host: String,
    pub(crate) public_key: String,
    pub(crate) secret_key: Secret,
    pub(crate) environment: Option<String>,
    pub(crate) release: Option<String>,
    pub(crate) tags: Vec<String>,
}

#[derive(Debug, Clone)]
pub(crate) struct FileRead {
    pub(crate) org: Org,
    pub(crate) document: DocumentId,
    pub(crate) file: FileId,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum Unstarted {
    #[error("the trace store cannot be sent to: {0}")]
    Spans(#[from] ExporterBuildError),
    #[error("the score store cannot be sent to: {0}")]
    Scores(#[from] reqwest::Error),
}

#[derive(Debug, Clone)]
pub(crate) struct Tracer {
    sink: Arc<Sink>,
    spans: SdkTracer,
    scores: mpsc::Sender<Value>,
}

#[derive(Debug, Default)]
struct Seen {
    calls: u64,
    cost_usd: f64,
    places: BTreeSet<String>,
    root: Option<Context>,
}

#[derive(Debug, Clone)]
pub(crate) struct Trace {
    tracer: Tracer,
    read: Arc<FileRead>,
    started: OffsetDateTime,
    seen: Arc<Mutex<Seen>>,
}

impl Tracer {
    pub(crate) fn start(sink: Sink) -> Result<(Self, JoinHandle<()>), Unstarted> {
        let host = sink.host.trim_end_matches('/');
        let pass = STANDARD.encode(format!("{}:{}", sink.public_key, sink.secret_key.exposed()));
        let exporter = SpanExporter::builder()
            .with_http()
            .with_protocol(Protocol::HttpBinary)
            .with_endpoint(format!("{host}{SPANS_PATH}"))
            .with_timeout(SEND_TIMEOUT)
            .with_headers(HashMap::from([("Authorization".to_owned(), format!("Basic {pass}"))]))
            .build()?;
        let batches =
            BatchConfigBuilder::default().with_max_queue_size(MOST_WAITING).with_scheduled_delay(GATHERED_FOR).with_max_export_batch_size(MOST_EVENTS).build();
        let provider = SdkTracerProvider::builder()
            .with_span_processor(BatchSpanProcessor::builder(exporter).with_batch_config(batches).build())
            .with_resource(Resource::builder_empty().with_service_name(WRITER).build())
            .build();
        let client = reqwest::Client::builder().timeout(SEND_TIMEOUT).build()?;
        let (scores, gathered) = mpsc::channel(MOST_WAITING);
        let sink = Arc::new(sink);
        let sending = tokio::spawn(send(client, Arc::clone(&sink), gathered, provider.clone()));
        Ok((Self { sink, spans: provider.tracer(WRITER), scores }, sending))
    }

    pub(crate) fn open(&self, read: FileRead) -> Trace {
        Trace { tracer: self.clone(), read: Arc::new(read), started: OffsetDateTime::now_utc(), seen: Arc::default() }
    }
}

impl Trace {
    fn said(&self, own: Map<String, Value>) -> Vec<KeyValue> {
        let sink = &self.tracer.sink;
        let mut said = Map::from_iter([
            ("langfuse.trace.name".to_owned(), json!(TRACE_NAME)),
            ("langfuse.trace.tags".to_owned(), json!(sink.tags)),
            ("langfuse.environment".to_owned(), json!(sink.environment)),
            ("langfuse.release".to_owned(), json!(sink.release)),
        ]);
        said.extend(of_the_trace(self.of_the_read()));
        said.extend(own);
        said.iter().filter_map(|(key, value)| attribute(key, value)).collect()
    }

    fn opened(&self) -> Context {
        let spans = &self.tracer.spans;
        let builder = spans.span_builder(TRACE_NAME).with_kind(SpanKind::Internal).with_start_time(SystemTime::from(self.started));
        Context::new().with_span(builder.with_attributes(self.said(Map::new())).start_with_context(spans, &Context::new()))
    }

    fn of_the_read(&self) -> Map<String, Value> {
        let read = &self.read;
        Map::from_iter([
            ("document_id".to_owned(), json!(read.document.0)),
            ("file_id".to_owned(), json!(read.file.0)),
            ("organization_id".to_owned(), json!(read.org.as_str())),
        ])
    }

    fn note(&self, seen: &Observation) {
        let place = format!("{}:{}", seen.placed.subprocessor, seen.placed.processing_location);
        let (root, first_there) = {
            let mut so_far = self.seen.lock().unwrap_or_else(PoisonError::into_inner);
            so_far.calls += 1;
            so_far.cost_usd += seen.call.as_ref().and_then(|call| call.cost_usd).unwrap_or(0.0);
            let first_there = so_far.places.insert(place.clone());
            (so_far.root.get_or_insert_with(|| self.opened()).clone(), first_there)
        };
        if first_there {
            self.placed(&root, &place, seen);
        }
        let (seen, file) = (seen.clone().without_text(), format!("file:{}", self.read.file.0));
        let ended = seen.asked + Duration::from_millis(seen.millis);
        let mut metadata = Map::from_iter([
            ("requested_model".to_owned(), json!(seen.requested_model)),
            ("organization_id".to_owned(), json!(self.read.org.as_str())),
            ("processing_location".to_owned(), json!(seen.placed.processing_location)),
            ("subprocessor".to_owned(), json!(seen.placed.subprocessor)),
            ("processing_location_compliant".to_owned(), json!(seen.placed.compliant)),
        ]);
        let mut own = Map::from_iter([
            ("langfuse.observation.type".to_owned(), json!("generation")),
            ("langfuse.observation.model.name".to_owned(), json!(seen.call.as_ref().map_or(&seen.requested_model, |call| &call.model))),
            ("langfuse.observation.input".to_owned(), json!(format!("{file} {}", seen.input))),
            ("langfuse.observation.output".to_owned(), json!(format!("{file} {}", seen.output))),
            ("langfuse.observation.level".to_owned(), json!(if seen.error.is_some() { "ERROR" } else { "DEFAULT" })),
            ("langfuse.observation.status_message".to_owned(), json!(seen.error.as_ref().map(|failed| failed.code.as_str()))),
        ]);
        if let Some(call) = &seen.call {
            let fresh = call.input_tokens.saturating_sub(call.cached_tokens);
            let total = call.input_tokens + call.output_tokens;
            let usage = json!({ "input": fresh, "input_cache_read": call.cached_tokens, "output": call.output_tokens, "total": total });
            own.insert("langfuse.observation.usage_details".to_owned(), usage);
            if let Some(cost) = call.cost_usd {
                own.insert("langfuse.observation.cost_details".to_owned(), json!({ "total": cost }));
            }
            metadata.insert("provider_generation_id".to_owned(), json!(call.generation));
            metadata.insert("own_key".to_owned(), json!(call.own_key));
        }
        own.extend(metadata.into_iter().map(|(key, value)| (format!("langfuse.observation.metadata.{key}"), value)));
        let failed = seen.error.as_ref().map(|failed| failed.code.as_str());
        let spans = &self.tracer.spans;
        let builder = spans.span_builder(format!("file.{}", seen.step.role())).with_kind(SpanKind::Internal).with_start_time(SystemTime::from(seen.asked));
        let mut call = builder.with_attributes(self.said(own)).start_with_context(spans, &root);
        if let Some(reason) = failed {
            call.set_status(Status::error(reason));
        }
        call.end_with_timestamp(SystemTime::from(ended));
    }

    fn placed(&self, root: &Context, place: &str, seen: &Observation) {
        let trace = root.span().span_context().trace_id().to_string();
        let id = Uuid::new_v5(&SCORE_ID_NAMESPACE, format!("{trace}:{WRITER}:{PLACE_SCORE}:{place}").as_bytes());
        let mut body = json!({
            "id": id.to_string(), "traceId": trace, "name": PLACE_SCORE, "value": u8::from(seen.placed.compliant), "dataType": "BOOLEAN",
            "metadata": {
                "writer": WRITER, "item": place, "processing_location": seen.placed.processing_location,
                "subprocessor": seen.placed.subprocessor, "processing_location_compliant": seen.placed.compliant,
            },
        });
        if let (Some(environment), Some(body)) = (&self.tracer.sink.environment, body.as_object_mut()) {
            body.insert("environment".to_owned(), json!(environment));
        }
        let event = json!({ "id": Uuid::new_v4().simple().to_string(), "type": SCORE_EVENT, "timestamp": stamp(seen.asked), "body": body });
        match self.tracer.scores.try_send(event) {
            Ok(()) => {}
            Err(TrySendError::Full(_)) => warn!(waiting = MOST_WAITING, "the trace store is behind, and this score is lost"),
            Err(TrySendError::Closed(_)) => warn!("the trace store is no longer sent to, and this score is lost"),
        }
    }

    pub(crate) fn close(&self, outcome: &str) {
        let (calls, cost_usd, root) = {
            let mut seen = self.seen.lock().unwrap_or_else(PoisonError::into_inner);
            (seen.calls, seen.cost_usd, seen.root.take())
        };
        let Some(root) = root else {
            return;
        };
        let ended = OffsetDateTime::now_utc();
        let ending = Map::from_iter([
            ("outcome".to_owned(), json!(outcome)),
            ("model_calls".to_owned(), json!(calls)),
            ("cost_usd".to_owned(), json!(cost_usd)),
            ("seconds".to_owned(), json!((ended - self.started).as_seconds_f64())),
        ]);
        let span = root.span();
        span.set_attributes(of_the_trace(ending).iter().filter_map(|(key, value)| attribute(key, value)));
        span.end_with_timestamp(SystemTime::from(ended));
    }
}

fn of_the_trace(metadata: Map<String, Value>) -> Map<String, Value> {
    metadata.into_iter().map(|(key, value)| (format!("langfuse.trace.metadata.{key}"), value)).collect()
}

pub(crate) async fn traced<T>(trace: Option<Trace>, reading: impl Future<Output = T>) -> T {
    READ.scope(trace, reading).await
}

pub(crate) fn note(seen: &Observation) {
    let _ = READ.try_with(|trace| trace.as_ref().map(|trace| trace.note(seen)));
}

fn stamp(at: OffsetDateTime) -> String {
    at.format(&Rfc3339).unwrap_or_default()
}

fn attribute(key: &str, value: &Value) -> Option<KeyValue> {
    let value: opentelemetry::Value = match value {
        Value::Null => return None,
        Value::Bool(value) => (*value).into(),
        Value::Number(value) => value.as_i64().map_or_else(|| value.as_f64().unwrap_or_default().into(), Into::into),
        Value::String(value) => value.clone().into(),
        Value::Array(values) => {
            opentelemetry::Value::Array(Array::String(values.iter().filter_map(Value::as_str).map(|value| StringValue::from(value.to_owned())).collect()))
        }
        Value::Object(_) => value.to_string().into(),
    };
    Some(KeyValue::new(key.to_owned(), value))
}

async fn send(client: reqwest::Client, sink: Arc<Sink>, mut gathered: mpsc::Receiver<Value>, spans: SdkTracerProvider) {
    let url = format!("{}{SCORES_PATH}", sink.host.trim_end_matches('/'));
    while let Some(first) = gathered.recv().await {
        let full_at = Instant::now() + GATHERED_FOR;
        let mut batch = vec![first];
        while batch.len() < MOST_EVENTS {
            match timeout_at(full_at, gathered.recv()).await {
                Ok(Some(score)) => batch.push(score),
                Ok(None) | Err(_) => break,
            }
        }
        let events = batch.len();
        let asked = client.post(&url).basic_auth(&sink.public_key, Some(sink.secret_key.exposed())).json(&json!({ "batch": batch }));
        match asked.send().await {
            Ok(answer) => {
                let status = answer.status();
                let said = answer.json::<Value>().await.unwrap_or(Value::Null);
                if let Some((refused, reason)) = refused(status, &said, events) {
                    warn!(status = status.as_u16(), events, refused, reason, "the trace store refused a part of the scores, and it is lost");
                }
            }
            Err(error) => warn!(error = %error.without_url(), events, "the trace store could not be reached, and a part of the scores is lost"),
        }
    }
    match tokio::task::spawn_blocking(move || spans.shutdown()).await {
        Ok(Ok(())) => {}
        Ok(Err(error)) => warn!(%error, "the last spans were not sent to the trace store"),
        Err(error) => warn!(%error, "the last spans were not sent to the trace store"),
    }
}

fn refused(status: reqwest::StatusCode, said: &Value, events: usize) -> Option<(usize, String)> {
    let reason = |said: Option<&Value>| said.and_then(Value::as_str).unwrap_or_default().chars().take(MOST_REASON).collect::<String>();
    if !status.is_success() {
        return Some((events, reason(said.get("message"))));
    }
    let errors = said.get("errors").and_then(Value::as_array).filter(|errors| !errors.is_empty())?;
    Some((errors.len(), reason(errors.first().and_then(|error| error.get("error").or_else(|| error.get("message"))))))
}
