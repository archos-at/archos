mod answer;
mod body;
mod bytes;
mod caller;
mod documents;
mod files;
pub(crate) mod health;
mod pages;
mod refusal;
mod values;
pub(crate) mod wire;
mod zip;

pub(crate) use caller::CallerKeys;

use crate::outside::provider::Secret;
use crate::read::form::Forms;
use crate::read::picture;
use crate::storage::db::Db;
use crate::storage::link::Signer;
use crate::storage::store::{Store, TenantBuckets};
use axum::Router;
use axum::body::Body;
use axum::extract::{DefaultBodyLimit, MatchedPath, State};
use axum::http::StatusCode;
use axum::routing::get;
use caller::CallerToken;
use health::Heartbeat;
use memory::Room;
use metrics_exporter_prometheus::PrometheusHandle;
use std::sync::Arc;
use tokio::sync::Notify;
use tower::ServiceBuilder;
use tower_http::LatencyUnit;
use tower_http::catch_panic::CatchPanicLayer;
use tower_http::request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer};
use tower_http::timeout::{RequestBodyTimeoutLayer, TimeoutLayer};
use tower_http::trace::{DefaultOnResponse, TraceLayer};
use tracing::field::Empty;
use tracing::{Level, Span, info_span};
use utoipa::OpenApi;
use utoipa_axum::router::{OpenApiRouter, UtoipaMethodRouterExt};
use utoipa_axum::routes;

pub(crate) const TOKEN: &str = "x-internal-token";
const UNKNOWN_MEDIA: &str = "application/octet-stream";
const PLATFORM: &str = "platform";
const REQUEST_ID: &str = "x-request-id";
const BODY_STALLED_AFTER: std::time::Duration = std::time::Duration::from_secs(30);
const ANSWERED_WITHIN: std::time::Duration = std::time::Duration::from_secs(300);

#[derive(Debug)]
pub(crate) struct App {
    pub(crate) db: Db,
    pub(crate) store: Store,
    pub(crate) tenant_buckets: TenantBuckets,
    pub(crate) wake: Arc<Notify>,
    pub(crate) callers: Callers,
    pub(crate) max_bytes: u64,
    pub(crate) forms: Forms,
    pub(crate) signer: Signer,
    pub(crate) opened: picture::Opened,
    pub(crate) room: Room,
    pub(crate) heartbeat: Heartbeat,
    pub(crate) meters: PrometheusHandle,
}

impl App {
    fn drawing(&self) -> picture::Drawing<'_> {
        picture::Drawing { forms: &self.forms, db: &self.db, store: &self.store, opened: &self.opened, room: &self.room }
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Callers {
    pub(crate) web: Secret,
    pub(crate) agent: Secret,
    pub(crate) keys: CallerKeys,
}

#[derive(Debug, OpenApi)]
#[openapi(
    info(
        title = "file service",
        version = "1",
        description = "Every answer outside 2xx is a Refused; a request the contract does not allow is refused with bad_request."
    ),
    modifiers(&CallerToken),
    components(schemas(
        wire::Heard,
        wire::Refused,
        wire::Changed,
        wire::Document,
        wire::Link,
        wire::Pages,
        wire::PageWords,
        wire::Usage,
        crate::domain::File,
        crate::domain::PageText
    ))
)]
struct Contract;

fn streamed() -> OpenApiRouter<Arc<App>> {
    OpenApiRouter::new()
        .routes(routes!(files::upload, files::file, files::forget_file).layer(DefaultBodyLimit::disable()))
        .routes(routes!(bytes::pdf).layer(DefaultBodyLimit::disable()))
}

fn answered() -> OpenApiRouter<Arc<App>> {
    OpenApiRouter::new()
        .routes(routes!(bytes::bytes))
        .routes(routes!(bytes::link))
        .routes(routes!(pages::thumbnail))
        .routes(routes!(pages::pages))
        .routes(routes!(pages::page))
        .routes(routes!(pages::picture))
        .routes(routes!(pages::page_words))
        .routes(routes!(files::forget_home))
        .routes(routes!(files::usage))
        .routes(routes!(files::adoptable_object))
        .routes(routes!(documents::declare_many))
        .routes(routes!(documents::states))
        .routes(routes!(documents::declare, documents::document, documents::forget_document))
        .routes(routes!(bytes::zip))
}

#[cfg(test)]
pub(crate) fn contract() -> utoipa::openapi::OpenApi {
    let mut contract = OpenApiRouter::<Arc<App>>::with_openapi(Contract::openapi()).merge(streamed()).merge(answered()).split_for_parts().1;
    refusal::state_what_bodies_refuse(&mut contract);
    contract
}

pub(crate) fn router(app: Arc<App>) -> Router {
    let streamed = streamed().layer(RequestBodyTimeoutLayer::new(BODY_STALLED_AFTER));
    let answered = answered().layer(TimeoutLayer::with_status_code(StatusCode::SERVICE_UNAVAILABLE, ANSWERED_WITHIN));
    let (api, _) = OpenApiRouter::with_openapi(Contract::openapi()).merge(streamed).merge(answered).split_for_parts();
    let observed = ServiceBuilder::new()
        .layer(SetRequestIdLayer::x_request_id(MakeRequestUuid))
        .layer(
            TraceLayer::new_for_http().make_span_with(request_span).on_response(DefaultOnResponse::new().level(Level::INFO).latency_unit(LatencyUnit::Millis)),
        )
        .layer(PropagateRequestIdLayer::x_request_id())
        .layer(CatchPanicLayer::new());
    api.layer(observed)
        .layer(axum::middleware::map_response(refusal::refused_in_the_contract))
        .route("/livez", get(|State(app): State<Arc<App>>| async move { health::alive(&app.heartbeat) }))
        .route("/readyz", get(|State(app): State<Arc<App>>| async move { health::ready(&app.db, &app.store).await }))
        .route("/metrics", get(|State(app): State<Arc<App>>| async move { app.meters.render() }))
        .with_state(app)
}

fn request_span(request: &axum::http::Request<Body>) -> Span {
    let route = request.extensions().get::<MatchedPath>().map_or("", MatchedPath::as_str);
    let request_id = request.headers().get(REQUEST_ID).and_then(|id| id.to_str().ok()).unwrap_or_default();
    info_span!("request", method = %request.method(), route, id = named_id(route, request.uri().path()), request_id, caller = Empty, org = Empty)
}

fn named_id<'a>(route: &str, path: &'a str) -> &'a str {
    route.split('/').zip(path.split('/')).find(|(named, _)| *named == "{id}").map_or("", |(_, id)| id)
}

#[cfg(test)]
mod tests {
    use super::contract;
    use crate::api::wire::{Changed, DeclaredTold, Document, Priority, Reading, Screened, Screening, State};
    use crate::domain::{DocumentId, Failure, FileId, Scope, Waiting, Wanted};
    use crate::outside::index::Facts;
    use crate::read::capture::{Capture, Position};
    use crate::read::references::{Reference, ReferenceKind};
    use crate::read::understanding::{Coverage, Learned, Progress};
    use screening::{Checked, Detector, Found, Policy, Reason, Verdict};
    use time::OffsetDateTime;
    use uuid::Uuid;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    const REPOSITORY: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../..");
    const WRITTEN_APART: &str = "apps/files/target/contract";

    fn committed(file: &str, described: &str) -> Outcome {
        let path = std::path::Path::new(REPOSITORY).join(file);
        let apart = std::path::Path::new(REPOSITORY).join(WRITTEN_APART).join(file);
        if std::env::var_os("FILES_WRITE_CONTRACT").is_some() {
            std::fs::write(&path, described)?;
        }
        let same = std::fs::read_to_string(&path)? == described;
        if same {
            std::fs::remove_file(&apart).ok();
        } else {
            std::fs::create_dir_all(apart.parent().ok_or("a written file has a directory")?)?;
            std::fs::write(&apart, described)?;
        }
        let fetched = std::env::var("GITHUB_RUN_ID").map_or_else(
            |_| "task files:contract puts it and the clients in place".to_owned(),
            |run| format!("task files:contract:from-ci -- {run} puts it in place"),
        );
        assert!(same, "{file} is not what the service writes, which is in {WRITTEN_APART}/{file}: {fetched}, then commit it and the clients");
        Ok(())
    }

    #[test]
    fn the_access_log_names_the_file_or_document_a_request_is_about() {
        let id = "3f0c6a52-6a3e-4b8e-9d8e-2d1a0c9b7f11";
        assert_eq!(super::named_id("/v1/files/{id}/pages/{page}", &format!("/v1/files/{id}/pages/3")), id);
        assert_eq!(super::named_id("/v1/documents/{id}", &format!("/v1/documents/{id}")), id);
        assert_eq!(super::named_id("/v1/files", "/v1/files"), "");
        assert_eq!(super::named_id("", "/nowhere"), "");
    }

    #[test]
    fn the_committed_contract_is_the_one_the_routes_describe() -> Outcome {
        committed("apps/files/openapi.json", &format!("{}\n", contract().to_pretty_json()?))
    }

    fn named_in(described: &serde_json::Value, names: &mut Vec<String>) {
        match described {
            serde_json::Value::Object(fields) => {
                if let Some(serde_json::Value::String(reference)) = fields.get("$ref") {
                    names.extend(reference.strip_prefix("#/components/schemas/").map(str::to_owned));
                }
                fields.values().for_each(|field| named_in(field, names));
            }
            serde_json::Value::Array(items) => items.iter().for_each(|item| named_in(item, names)),
            _ => {}
        }
    }

    #[test]
    fn every_schema_the_contract_names_is_in_it() -> Outcome {
        let described = serde_json::to_value(contract())?;
        let schemas = described.pointer("/components/schemas").and_then(serde_json::Value::as_object).ok_or("the contract holds no schemas")?;
        let mut named = Vec::new();
        named_in(&described, &mut named);
        let missing: Vec<&String> = named.iter().filter(|name| !schemas.contains_key(name.as_str())).collect();
        assert!(missing.is_empty(), "the contract names schemas it does not hold, add them to components(schemas(...)) of Contract: {missing:?}");
        Ok(())
    }

    fn stated_by(operation: &serde_json::Value) -> Vec<&str> {
        operation.pointer("/responses").and_then(serde_json::Value::as_object).map(|answers| answers.keys().map(String::as_str).collect()).unwrap_or_default()
    }

    #[test]
    fn every_operation_states_what_every_layer_refuses_and_never_a_wrong_method() -> Outcome {
        let described = serde_json::to_value(contract())?;
        let operations = described.pointer("/paths").and_then(serde_json::Value::as_object).ok_or("the contract holds no paths")?;
        for (path, methods) in operations {
            for (method, operation) in methods.as_object().ok_or("a path holds no operations")? {
                let stated = stated_by(operation);
                for refused in super::refusal::EVERY_OPERATION.map(super::refusal::RefusalStatus::status) {
                    assert!(stated.contains(&refused.as_str()), "{method} {path} does not state the refusal status {refused}");
                }
                assert!(!stated.contains(&"405"), "{method} {path} states 405, which answers a method that is no operation of the path");
                assert!(!stated.contains(&"default"), "{method} {path} states a default answer, which hides a status the contract does not name");
            }
        }
        Ok(())
    }

    #[test]
    fn an_operation_states_only_what_its_handler_and_its_body_refuse() -> Outcome {
        let described = serde_json::to_value(contract())?;
        let stated = |path: &str, method: &str| described.pointer(&format!("/paths/{}/{method}", path.replace('/', "~1"))).map(stated_by).unwrap_or_default();
        assert_eq!(stated("/v1/usage", "get"), ["200", "400", "401", "403", "500", "503"]);
        assert_eq!(stated("/v1/documents", "put"), ["200", "400", "401", "403", "404", "409", "413", "415", "422", "500", "503"]);
        assert_eq!(stated("/v1/files/{id}", "put"), ["201", "400", "401", "403", "404", "408", "409", "413", "500", "503", "507"]);
        assert_eq!(stated("/v1/files/{id}/bytes", "get"), ["200", "206", "400", "401", "403", "404", "416", "422", "500", "503"]);
        Ok(())
    }

    #[test]
    fn every_operation_states_each_parameter_of_its_path() -> Outcome {
        let described = serde_json::to_value(contract())?;
        let operations = described.pointer("/paths").and_then(serde_json::Value::as_object).ok_or("the contract holds no paths")?;
        for (path, methods) in operations {
            let in_path: Vec<&str> = path.split('/').filter_map(|segment| segment.strip_prefix('{')?.strip_suffix('}')).collect();
            for (method, operation) in methods.as_object().ok_or("a path holds no operations")? {
                let stated: Vec<&str> = operation
                    .pointer("/parameters")
                    .and_then(serde_json::Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter(|parameter| parameter["in"] == "path")
                    .filter_map(|parameter| parameter["name"].as_str())
                    .collect();
                assert_eq!(
                    stated, in_path,
                    "{method} {path} states other path parameters than its path holds: name its Path type in params(...) of #[utoipa::path]"
                );
            }
        }
        Ok(())
    }

    #[test]
    fn the_fixture_the_web_app_reads_is_a_document_in_every_state_as_the_service_writes_it() -> Outcome {
        let policy = Policy { content_terms: vec!["payslip".to_owned()], detectors: vec![Detector::Iban, Detector::AtSvnr] };
        let reason = Reason {
            kind: Found::Term,
            term: Some("payslip".to_owned()),
            count: 2,
            pages: vec![1, 4],
            pages_truncated: false,
            sample: Some("the payslip of".to_owned()),
        };
        let verdict = Verdict { sha256: "ab".repeat(32), reasons: vec![reason], checked: Checked::Partial, omitted: 0, after_transcription: true };
        let learned = Learned {
            coverage: Coverage { pages: 3, text: 2, drawings: 1, drawings_read: 1, ..Coverage::default() },
            sheet: None,
            document: None,
            permit: None,
            references: vec![Reference { kind: ReferenceKind::Norm, key: "oib-rl 2".to_owned(), label: "OIB-Richtlinie 2".to_owned(), pages: vec![1, 3] }],
            capture: Some(Capture {
                captured_at: Some("2026-08-27T10:15:30+02:00".to_owned()),
                position: Some(Position { latitude: 48.208_367, longitude: 16.366_667 }),
                camera: Some("Apple iPhone 15".to_owned()),
            }),
        };
        let states = [
            (State::Queued, Screening::Off),
            (State::Reading, Screening::Policy(policy.clone())),
            (State::Searchable { pages: 3, passages: 7, screened: Screened::Clean, learned: Some(Box::new(learned)) }, Screening::Policy(policy.clone())),
            (State::Searchable { pages: 1, passages: 1, screened: Screened::Released, learned: None }, Screening::Released { sha256: "ab".repeat(32) }),
            (State::Kept, Screening::Off),
            (State::Held { verdict }, Screening::Policy(policy)),
            (State::Waiting { reason: Waiting::ProviderBusy, retry_at: OffsetDateTime::UNIX_EPOCH }, Screening::Off),
            (State::Failed { reason: Failure::Encrypted, read_again: false }, Screening::Off),
            (State::Failed { reason: Failure::Crashed, read_again: true }, Screening::Off),
            (State::Waiting { reason: Waiting::DatabaseUnreachable, retry_at: OffsetDateTime::UNIX_EPOCH }, Screening::Off),
            (State::Failed { reason: Failure::GaveUp, read_again: true }, Screening::Off),
            (State::Forgotten, Screening::Off),
        ];
        let scope = Scope::parse("proj_one")?;
        let documents = (1u128..).zip(states).map(|(number, (state, screening))| {
            let progress = matches!(state, State::Reading).then_some(Progress { drawings: 3, drawings_read: 1, summary_pending: true });
            Document {
                id: DocumentId(Uuid::from_u128(number)),
                revision: 5,
                declared: DeclaredTold::of(
                    FileId(Uuid::from_u128(100 + number)),
                    &scope,
                    "plan.pdf".to_owned(),
                    "plans/ground floor".to_owned(),
                    Wanted::Searchable,
                    1,
                    Reading { priority: Priority::Bulk, facts: Facts::default(), screening },
                ),
                state,
                searchable_passages: 7,
                progress,
                changed: OffsetDateTime::UNIX_EPOCH,
            }
        });
        let changed = Changed { documents: documents.collect() };
        committed("apps/workspace/tests/fixtures/files-changed.json", &format!("{}\n", serde_json::to_string_pretty(&changed)?))
    }
}
