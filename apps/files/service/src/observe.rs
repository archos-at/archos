use crate::domain::{DocumentId, FileId};
use crate::embedding::Secret;
use crate::understanding::model::Observation;
use serde_json::{Value, json};
use std::time::Duration;
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;
use uuid::Uuid;

const TRACE_NAME: &str = "file-read";
const INGESTION_PATH: &str = "/api/public/ingestion";
const SEND_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone)]
pub struct Sink {
    pub host: String,
    pub public_key: String,
    pub secret_key: Secret,
    pub environment: Option<String>,
    pub release: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Copy)]
pub struct FileRead<'a> {
    pub document: DocumentId,
    pub file: FileId,
    pub started: OffsetDateTime,
    pub ended: OffsetDateTime,
    pub outcome: &'a str,
    pub observed: &'a [Observation],
    pub words_stay_out: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum TraceError {
    #[error("the trace store could not be reached: {0}")]
    Unreachable(#[from] reqwest::Error),
    #[error("the trace store refused the trace ({0})")]
    Refused(u16),
}

#[derive(Debug, Clone)]
pub struct Tracer {
    client: reqwest::Client,
    sink: Sink,
}

impl Tracer {
    pub fn new(sink: Sink) -> Result<Self, reqwest::Error> {
        Ok(Self { client: reqwest::Client::builder().timeout(SEND_TIMEOUT).build()?, sink })
    }

    pub async fn tell(&self, reading: FileRead<'_>) -> Result<(), TraceError> {
        let url = format!("{}{INGESTION_PATH}", self.sink.host.trim_end_matches('/'));
        let sent = self.client.post(url).basic_auth(&self.sink.public_key, Some(&self.sink.secret_key.0)).json(&batch(&self.sink, reading)).send().await?;
        if sent.status().is_success() { Ok(()) } else { Err(TraceError::Refused(sent.status().as_u16())) }
    }
}

fn stamp(at: OffsetDateTime) -> String {
    at.format(&Rfc3339).unwrap_or_default()
}

fn event(kind: &str, at: OffsetDateTime, mut body: Value, sink: &Sink) -> Value {
    for (field, value) in [("environment", &sink.environment), ("release", &sink.release)] {
        if let (Some(value), Some(body)) = (value, body.as_object_mut()) {
            body.insert(field.to_owned(), json!(value));
        }
    }
    json!({ "id": Uuid::new_v4().simple().to_string(), "type": kind, "timestamp": stamp(at), "body": body })
}

pub fn batch(sink: &Sink, reading: FileRead<'_>) -> Value {
    let trace = Uuid::new_v4().simple().to_string();
    let cost: f64 = reading.observed.iter().filter_map(|seen| seen.call.as_ref().and_then(|call| call.cost_usd)).sum();
    let opened = json!({
        "id": trace, "timestamp": stamp(reading.started), "name": TRACE_NAME, "tags": sink.tags,
        "metadata": {
            "document_id": reading.document.0, "file_id": reading.file.0, "outcome": reading.outcome, "model_calls": reading.observed.len(),
            "cost_usd": cost, "seconds": (reading.ended - reading.started).as_seconds_f64(),
        },
    });
    let mut events = vec![event("trace-create", reading.started, opened, sink)];
    for seen in reading.observed {
        let seen = if reading.words_stay_out { seen.clone().without_text() } else { seen.clone() };
        let step = serde_json::to_value(seen.step).ok().and_then(|step| step.as_str().map(str::to_owned)).unwrap_or_default();
        let ended = seen.asked + Duration::from_millis(seen.millis);
        let mut body = json!({
            "id": Uuid::new_v4().simple().to_string(), "traceId": trace, "name": format!("file.{step}"), "startTime": stamp(seen.asked), "endTime": stamp(ended),
            "model": seen.call.as_ref().map_or(&seen.requested_model, |call| &call.model), "input": seen.input, "output": seen.output,
            "level": if seen.error.is_some() { "ERROR" } else { "DEFAULT" }, "statusMessage": seen.error,
            "metadata": { "requested_model": seen.requested_model },
        });
        if let (Some(call), Some(body)) = (&seen.call, body.as_object_mut()) {
            let fresh = call.input_tokens.saturating_sub(call.cached_tokens);
            body.insert("usageDetails".to_owned(), json!({ "input": fresh, "input_cache_read": call.cached_tokens, "output": call.output_tokens, "total": call.input_tokens + call.output_tokens }));
            body.insert(
                "metadata".to_owned(),
                json!({ "requested_model": seen.requested_model, "provider_generation_id": call.generation, "own_key": call.own_key }),
            );
            if let Some(cost) = call.cost_usd {
                body.insert("costDetails".to_owned(), json!({ "total": cost }));
            }
        }
        events.push(event("generation-create", seen.asked, body, sink));
    }
    json!({ "batch": events })
}
