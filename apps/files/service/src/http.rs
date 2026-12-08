use crate::api::{
    Changed, Declared, DeclaredMany, Document, Form, InForm, Link, LinkWanted, Pages, PagesWanted, PdfWanted, PictureWanted, RefusalCode, Refused,
    Screening, StatesWanted, Upload, Usage, ZipWanted,
};
use crate::db::{Db, DbError};
use crate::domain::{self, Admission, Admitted, BadName, Declaration, DocumentId, File, FileId, Home, Org, PageText, Scope};
use crate::store::{Kept, Store, StoreError};
use axum::body::Body;
use axum::extract::{DefaultBodyLimit, FromRequestParts, Path, Query, State};
use axum::http::header::{CONTENT_LENGTH, CONTENT_TYPE};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use std::sync::Arc;
use subtle::ConstantTimeEq;
use tokio::sync::Notify;
use tracing::error;
use utoipa::OpenApi;
use utoipa_axum::router::{OpenApiRouter, UtoipaMethodRouterExt};
use utoipa_axum::routes;
use uuid::Uuid;

const TOKEN: &str = "x-internal-token";
const ORGANISATION: &str = "x-organization-id";
const UNKNOWN_MEDIA: &str = "application/octet-stream";
const LONGEST_NAME: usize = 255;
const MOST_AT_ONCE: usize = 1000;
const PAGES_AT_ONCE: i32 = 200;
const PDF: &str = "application/pdf";

#[derive(Debug)]
pub struct App {
    pub db: Db,
    pub store: Store,
    pub wake: Arc<Notify>,
    pub token: String,
    pub max_bytes: u64,
}

#[derive(Debug, OpenApi)]
#[openapi(info(title = "file service", version = "1"))]
struct Contract;

fn described() -> OpenApiRouter<Arc<App>> {
    OpenApiRouter::with_openapi(Contract::openapi())
        .routes(routes!(upload, file, forget_file).layer(DefaultBodyLimit::disable()))
        .routes(routes!(bytes))
        .routes(routes!(link))
        .routes(routes!(thumbnail))
        .routes(routes!(pages))
        .routes(routes!(page))
        .routes(routes!(picture))
        .routes(routes!(forget_home))
        .routes(routes!(usage))
        .routes(routes!(declare_many))
        .routes(routes!(states))
        .routes(routes!(declare, document, forget_document))
        .routes(routes!(pdf).layer(DefaultBodyLimit::disable()))
        .routes(routes!(zip))
}

pub fn contract() -> utoipa::openapi::OpenApi {
    described().split_for_parts().1
}

pub fn router(app: Arc<App>) -> Router {
    described().split_for_parts().0.route("/healthz", get(|| async { StatusCode::NO_CONTENT })).with_state(app)
}

#[derive(Debug, thiserror::Error)]
pub enum Refusal {
    #[error("the internal token is missing or wrong")]
    NotAllowed,
    #[error("the header x-organization-id is missing")]
    NoOrganisation,
    #[error(transparent)]
    BadName(#[from] BadName),
    #[error("the document name must be 1 to 255 characters without control characters")]
    BadDocumentName,
    #[error("at most {MOST_AT_ONCE} documents fit in one request")]
    TooMany,
    #[error(transparent)]
    Unusable(#[from] crate::screen::Unusable),
    #[error("a release names the sha256 of other bytes than this file's")]
    ReleasedOtherBytes,
    #[error("no such file")]
    NoSuchFile,
    #[error("no such document")]
    NoSuchDocument,
    #[error("this file has no such form")]
    NoSuchForm,
    #[error("this part of the service is not built yet")]
    NotBuilt,
    #[error("a file with this id is already stored")]
    AlreadyStored(Box<File>),
    #[error("this id is being removed or belongs to another organisation")]
    IdInUse,
    #[error("the organisation stores {used} bytes; with this file it would pass its limit of {limit}")]
    OverLimit { used: i64, limit: i64 },
    #[error(transparent)]
    Store(#[from] StoreError),
    #[error(transparent)]
    Db(#[from] DbError),
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        let (status, error) = match &self {
            Self::NotAllowed => (StatusCode::UNAUTHORIZED, RefusalCode::NotAllowed),
            Self::NoOrganisation | Self::BadName(_) | Self::BadDocumentName | Self::TooMany | Self::Unusable(_) | Self::ReleasedOtherBytes => {
                (StatusCode::BAD_REQUEST, RefusalCode::BadRequest)
            }
            Self::NoSuchFile => (StatusCode::NOT_FOUND, RefusalCode::NoSuchFile),
            Self::NoSuchDocument => (StatusCode::NOT_FOUND, RefusalCode::NoSuchDocument),
            Self::NoSuchForm => (StatusCode::NOT_FOUND, RefusalCode::NoSuchForm),
            Self::NotBuilt => (StatusCode::NOT_IMPLEMENTED, RefusalCode::NotBuilt),
            Self::AlreadyStored(_) => (StatusCode::CONFLICT, RefusalCode::AlreadyStored),
            Self::IdInUse => (StatusCode::CONFLICT, RefusalCode::IdInUse),
            Self::OverLimit { .. } => (StatusCode::INSUFFICIENT_STORAGE, RefusalCode::OverLimit),
            Self::Store(StoreError::TooLarge(_)) => (StatusCode::PAYLOAD_TOO_LARGE, RefusalCode::TooLarge),
            Self::Store(StoreError::Upload(_)) => (StatusCode::BAD_REQUEST, RefusalCode::UploadBrokeOff),
            Self::Store(StoreError::Objects(_)) | Self::Db(_) => (StatusCode::SERVICE_UNAVAILABLE, RefusalCode::Unavailable),
        };
        if status == StatusCode::SERVICE_UNAVAILABLE {
            error!(error = %self, "request failed");
        }
        let message = self.to_string();
        let (file, used, limit) = match self {
            Self::AlreadyStored(file) => (Some(file), None, None),
            Self::OverLimit { used, limit } => (None, Some(used), Some(limit)),
            _ => (None, None, None),
        };
        (status, Json(Refused { error, message, file, used, limit })).into_response()
    }
}

#[derive(Debug)]
struct Caller {
    org: Org,
}

impl FromRequestParts<Arc<App>> for Caller {
    type Rejection = Refusal;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Refusal> {
        let header = |name: &str| parts.headers.get(name).and_then(|value| value.to_str().ok());
        let shown = header(TOKEN).ok_or(Refusal::NotAllowed)?;
        if !bool::from(shown.as_bytes().ct_eq(app.token.as_bytes())) {
            return Err(Refusal::NotAllowed);
        }
        let org = header(ORGANISATION).ok_or(Refusal::NoOrganisation)?;
        Ok(Self { org: Org::parse(org)? })
    }
}

#[utoipa::path(put, path = "/v1/files/{id}", params(("id" = Uuid, Path), Upload), request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 201, body = File), (status = "default", body = Refused)))]
async fn upload(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(id): Path<Uuid>,
    Query(wanted): Query<Upload>,
    headers: HeaderMap,
    body: Body,
) -> Result<(StatusCode, Json<File>), Refusal> {
    let id = FileId(id);
    let home = Home::parse(&wanted.home)?;
    if let Some(refusal) = held(&app, &caller.org, id).await? {
        return Err(refusal);
    }
    let header = |name| headers.get(name).and_then(|value| value.to_str().ok());
    let announced = header(CONTENT_LENGTH).and_then(|length| length.parse::<i64>().ok()).unwrap_or(0);
    if let Some(limit) = wanted.limit {
        let used = app.db.used(&caller.org).await?;
        if used + announced > limit {
            return Err(Refusal::OverLimit { used, limit });
        }
    }
    let key = format!("{}/{}/{}", caller.org.as_str(), id.0, Uuid::new_v4());
    let (kept, media) = match wanted.from {
        Some(source) => {
            let source = app.db.file(&caller.org, FileId(source)).await?.ok_or(Refusal::NoSuchFile)?;
            app.store.copy(&source.key, &key).await?;
            (Kept { size: source.size, sha256: source.sha256 }, source.media)
        }
        None => (app.store.keep(&key, body.into_data_stream(), app.max_bytes).await?, header(CONTENT_TYPE).unwrap_or(UNKNOWN_MEDIA).to_owned()),
    };
    let admission = Admission { id, org: caller.org, home, media, size: kept.size, sha256: kept.sha256, key, limit: wanted.limit };
    let refused = match app.db.admit(&admission).await {
        Ok(Admitted::New(file)) => return Ok((StatusCode::CREATED, Json(file))),
        Ok(Admitted::IdTaken) => held(&app, &admission.org, id).await?.unwrap_or(Refusal::IdInUse),
        Ok(Admitted::OverLimit { used }) => Refusal::OverLimit { used, limit: wanted.limit.unwrap_or(used) },
        Err(error) => error.into(),
    };
    app.store.discard(&admission.key).await?;
    Err(refused)
}

async fn held(app: &App, org: &Org, id: FileId) -> Result<Option<Refusal>, DbError> {
    Ok(match app.db.file(org, id).await? {
        Some(stored) => Some(Refusal::AlreadyStored(Box::new(stored))),
        None if app.db.file_id_taken(id).await? => Some(Refusal::IdInUse),
        None => None,
    })
}

#[utoipa::path(get, path = "/v1/files/{id}", params(("id" = Uuid, Path)), responses((status = 200, body = File), (status = "default", body = Refused)))]
async fn file(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<Json<File>, Refusal> {
    app.db.file(&caller.org, FileId(id)).await?.map(Json).ok_or(Refusal::NoSuchFile)
}

#[utoipa::path(get, path = "/v1/files/{id}/bytes", params(("id" = Uuid, Path), InForm), responses((status = 200, body = Vec<u8>, content_type = "application/octet-stream"), (status = "default", body = Refused)))]
async fn bytes(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>, Query(wanted): Query<InForm>) -> Result<Response, Refusal> {
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    if wanted.form == Form::Pdf && file.media != PDF {
        return Err(Refusal::NotBuilt);
    }
    let stream = app.store.stream(&file.key).await?;
    Ok(([(CONTENT_TYPE, file.media), (CONTENT_LENGTH, file.size.to_string())], Body::from_stream(stream)).into_response())
}

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}", params(("id" = Uuid, Path), ("number" = i32, Path)), responses((status = 200, body = PageText), (status = "default", body = Refused)))]
async fn page(State(app): State<Arc<App>>, caller: Caller, Path((id, number)): Path<(Uuid, i32)>) -> Result<Json<PageText>, Refusal> {
    app.db.page(&caller.org, FileId(id), number).await?.map(Json).ok_or(Refusal::NoSuchFile)
}

#[utoipa::path(get, path = "/v1/files/{id}/pages", params(("id" = Uuid, Path), PagesWanted), responses((status = 200, body = Pages), (status = "default", body = Refused)))]
async fn pages(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>, Query(wanted): Query<PagesWanted>) -> Result<Json<Pages>, Refusal> {
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let (from, limit) = (wanted.from.unwrap_or(1), wanted.limit.unwrap_or(PAGES_AT_ONCE).clamp(1, PAGES_AT_ONCE));
    Ok(Json(Pages { pages: app.db.pages(file.id, from, limit).await? }))
}

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}/picture", params(("id" = Uuid, Path), ("number" = i32, Path), PictureWanted), responses((status = 200, body = Vec<u8>, content_type = "image/jpeg"), (status = "default", body = Refused)))]
async fn picture(_: Caller, Path(_): Path<(Uuid, i32)>, Query(_): Query<PictureWanted>) -> Result<Response, Refusal> {
    Err(Refusal::NotBuilt)
}

#[utoipa::path(get, path = "/v1/files/{id}/thumbnail", params(("id" = Uuid, Path)), responses((status = 200, body = Vec<u8>, content_type = "image/jpeg"), (status = "default", body = Refused)))]
async fn thumbnail(_: Caller, Path(_): Path<Uuid>) -> Result<Response, Refusal> {
    Err(Refusal::NotBuilt)
}

#[utoipa::path(post, path = "/v1/files/{id}/link", params(("id" = Uuid, Path)), request_body = LinkWanted, responses((status = 200, body = Link), (status = "default", body = Refused)))]
async fn link(_: Caller, Path(_): Path<Uuid>, Json(_): Json<LinkWanted>) -> Result<Json<Link>, Refusal> {
    Err(Refusal::NotBuilt)
}

#[utoipa::path(post, path = "/v1/pdf", params(PdfWanted), request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 200, body = Vec<u8>, content_type = "application/pdf"), (status = "default", body = Refused)))]
async fn pdf(_: Caller, Query(_): Query<PdfWanted>, _: Body) -> Result<Response, Refusal> {
    Err(Refusal::NotBuilt)
}

#[utoipa::path(post, path = "/v1/zip", request_body = ZipWanted, responses((status = 200, body = Vec<u8>, content_type = "application/zip"), (status = "default", body = Refused)))]
async fn zip(_: Caller, Json(_): Json<ZipWanted>) -> Result<Response, Refusal> {
    Err(Refusal::NotBuilt)
}

#[utoipa::path(delete, path = "/v1/files/{id}", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = Refused)))]
async fn forget_file(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<StatusCode, Refusal> {
    if !app.db.forget_file(&caller.org, FileId(id)).await? {
        return Err(Refusal::NoSuchFile);
    }
    app.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(delete, path = "/v1/homes/{home}", params(("home" = String, Path)), responses((status = 204), (status = "default", body = Refused)))]
async fn forget_home(State(app): State<Arc<App>>, caller: Caller, Path(home): Path<String>) -> Result<StatusCode, Refusal> {
    app.db.forget_home(&caller.org, &Home::parse(&home)?).await?;
    app.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(get, path = "/v1/usage", responses((status = 200, body = Usage), (status = "default", body = Refused)))]
async fn usage(State(app): State<Arc<App>>, caller: Caller) -> Result<Json<Usage>, Refusal> {
    let homes = app.db.usage(&caller.org).await?;
    Ok(Json(Usage { bytes: homes.iter().map(|home| home.bytes).sum(), homes }))
}

async fn declared(app: &App, org: &Org, id: DocumentId, wanted: Declared) -> Result<Document, Refusal> {
    if wanted.name.is_empty() || wanted.name.chars().count() > LONGEST_NAME || wanted.name.chars().any(char::is_control) {
        return Err(Refusal::BadDocumentName);
    }
    match &wanted.reading.screening {
        Screening::Policy(policy) => drop(crate::screen::Rules::of(policy)?),
        Screening::Released { sha256 } => {
            let file = app.db.file(org, wanted.file).await?.ok_or(Refusal::NoSuchFile)?;
            if !crate::screen::releases(sha256, &file.sha256) {
                return Err(Refusal::ReleasedOtherBytes);
            }
        }
        Screening::Off => {}
    }
    let declaration = Declaration {
        id,
        org: org.clone(),
        file: wanted.file,
        scope: Scope::parse(&wanted.scope)?,
        name: wanted.name,
        folder: wanted.folder,
        wanted: wanted.wanted,
        round: wanted.round,
        reading: wanted.reading,
    };
    match app.db.declare(&declaration).await? {
        domain::Declared::Known(document) => Ok(Document::from(*document)),
        domain::Declared::NoSuchFile => Err(Refusal::NoSuchFile),
        domain::Declared::IdTaken => Err(Refusal::IdInUse),
    }
}

#[utoipa::path(put, path = "/v1/documents/{id}", params(("id" = Uuid, Path)), request_body = Declared, responses((status = 200, body = Document), (status = "default", body = Refused)))]
async fn declare(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>, Json(wanted): Json<Declared>) -> Result<Json<Document>, Refusal> {
    let document = declared(&app, &caller.org, DocumentId(id), wanted).await?;
    app.wake.notify_one();
    Ok(Json(document))
}

#[utoipa::path(put, path = "/v1/documents", request_body = DeclaredMany, responses((status = 200, body = Changed), (status = "default", body = Refused)))]
async fn declare_many(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<DeclaredMany>) -> Result<Json<Changed>, Refusal> {
    if wanted.documents.len() > MOST_AT_ONCE {
        return Err(Refusal::TooMany);
    }
    let mut documents = Vec::with_capacity(wanted.documents.len());
    for one in wanted.documents {
        documents.push(declared(&app, &caller.org, one.id, one.declared).await);
        app.wake.notify_one();
    }
    Ok(Json(Changed { documents: documents.into_iter().collect::<Result<_, _>>()? }))
}

#[utoipa::path(get, path = "/v1/documents/{id}", params(("id" = Uuid, Path)), responses((status = 200, body = Document), (status = "default", body = Refused)))]
async fn document(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<Json<Document>, Refusal> {
    app.db.document(&caller.org, DocumentId(id)).await?.map(Document::from).map(Json).ok_or(Refusal::NoSuchDocument)
}

#[utoipa::path(post, path = "/v1/documents/states", request_body = StatesWanted, responses((status = 200, body = Changed), (status = "default", body = Refused)))]
async fn states(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<StatesWanted>) -> Result<Json<Changed>, Refusal> {
    if wanted.documents.len() > MOST_AT_ONCE {
        return Err(Refusal::TooMany);
    }
    let found = app.db.documents(&caller.org, &wanted.documents).await?;
    Ok(Json(Changed { documents: found.into_iter().map(Document::from).collect() }))
}

#[utoipa::path(delete, path = "/v1/documents/{id}", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = Refused)))]
async fn forget_document(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<StatusCode, Refusal> {
    if !app.db.forget_document(&caller.org, DocumentId(id)).await? {
        return Err(Refusal::NoSuchDocument);
    }
    app.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::contract;
    use crate::api::{Changed, Checked, Declared, Detector, Document, Found, Policy, Priority, Reading, Reason, Screened, Screening, State, Verdict};
    use crate::domain::{DocumentId, Failure, FileId, Waiting, Wanted};
    use crate::index::Facts;
    use crate::understanding::{Coverage, Learned};
    use time::OffsetDateTime;
    use uuid::Uuid;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    fn committed(file: &str, described: &str) -> Outcome {
        let path = format!("{}/{file}", env!("CARGO_MANIFEST_DIR"));
        if std::env::var_os("FILES_WRITE_CONTRACT").is_some() {
            std::fs::write(&path, described)?;
        }
        assert_eq!(std::fs::read_to_string(&path)?, described, "{file} is not what the service writes: run task files:contract and commit the result");
        Ok(())
    }

    #[test]
    fn the_committed_contract_is_the_one_the_routes_describe() -> Outcome {
        committed("../openapi.json", &format!("{}\n", contract().to_pretty_json()?))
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
        };
        let states = [
            (State::Queued, Screening::Off),
            (State::Reading, Screening::Policy(policy.clone())),
            (State::Searchable { pages: 3, passages: 7, screened: Screened::Clean, learned: Some(Box::new(learned)) }, Screening::Policy(policy.clone())),
            (State::Searchable { pages: 1, passages: 1, screened: Screened::Released, learned: None }, Screening::Released { sha256: "ab".repeat(32) }),
            (State::Kept, Screening::Off),
            (State::Held { verdict }, Screening::Policy(policy)),
            (State::Waiting { reason: Waiting::ProviderBusy, retry_at: OffsetDateTime::UNIX_EPOCH }, Screening::Off),
            (State::Failed { reason: Failure::Encrypted }, Screening::Off),
        ];
        let documents = (1u128..).zip(states).map(|(number, (state, screening))| Document {
            id: DocumentId(Uuid::from_u128(number)),
            revision: 5,
            declared: Declared {
                file: FileId(Uuid::from_u128(100 + number)),
                scope: "proj_one".to_owned(),
                name: "plan.pdf".to_owned(),
                folder: "plans/ground floor".to_owned(),
                wanted: Wanted::Searchable,
                round: 1,
                reading: Reading { priority: Priority::Bulk, facts: Facts::default(), screening },
            },
            state,
            searchable_passages: 7,
            changed: OffsetDateTime::UNIX_EPOCH,
        });
        let changed = Changed { documents: documents.collect() };
        committed("../../workspace/tests/fixtures/files-changed.json", &format!("{}\n", serde_json::to_string_pretty(&changed)?))
    }
}
