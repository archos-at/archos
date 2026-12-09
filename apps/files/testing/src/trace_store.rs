use opentelemetry_proto::tonic::collector::trace::v1::ExportTraceServiceRequest;
use opentelemetry_proto::tonic::common::v1::AnyValue;
use opentelemetry_proto::tonic::common::v1::any_value::Value as Any;
use prost::Message;
use serde_json::{Map, Value, json};

pub fn spans(export: &[u8]) -> Result<Vec<Value>, prost::DecodeError> {
    let export = ExportTraceServiceRequest::decode(export)?;
    let spans = export.resource_spans.into_iter().flat_map(|resource| resource.scope_spans).flat_map(|scope| scope.spans);
    Ok(spans
        .map(|span| {
            let attributes: Map<String, Value> = span.attributes.into_iter().map(|said| (said.key, said.value.as_ref().map_or(Value::Null, plain))).collect();
            json!({
                "name": span.name, "traceId": hex(&span.trace_id), "spanId": hex(&span.span_id), "parentSpanId": hex(&span.parent_span_id),
                "failed": span.status.is_some_and(|status| status.code == 2), "attributes": attributes,
            })
        })
        .collect())
}

pub fn ingested(body: &Value) -> Value {
    let events = body.get("batch").and_then(Value::as_array).cloned().unwrap_or_default();
    let (scores, others): (Vec<_>, Vec<_>) = events.iter().partition(|event| event.get("type") == Some(&json!("score-create")));
    let answer = |events: Vec<&Value>, status: u16| -> Vec<Value> {
        events.into_iter().map(|event| json!({ "id": event.get("id"), "status": status, "message": "Event type not accepted" })).collect()
    };
    json!({ "successes": answer(scores, 201), "errors": answer(others, 400) })
}

fn plain(value: &AnyValue) -> Value {
    match &value.value {
        Some(Any::StringValue(text)) => json!(text),
        Some(Any::BoolValue(yes)) => json!(yes),
        Some(Any::IntValue(number)) => json!(number),
        Some(Any::DoubleValue(number)) => json!(number),
        Some(Any::ArrayValue(values)) => Value::Array(values.values.iter().map(plain).collect()),
        _ => Value::Null,
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}
