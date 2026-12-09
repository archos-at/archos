use crate::api::{
    BadPart, Changed, Declared, DeclaredMany, Document, Form, InForm, Link, LinkWanted, PageWords, Pages, PagesWanted, Part, PdfWanted, PictureWanted,
    RefusalCode, Refused, Screening, StatesWanted, Upload, Usage, ZipWanted,
};
use crate::db::{Db, DbError};
use crate::domain::{self, Admission, Admitted, BadName, Declaration, DocumentId, File, FileId, Home, NotDeclared, Org, PageText, Scope};
use crate::form::{FormError, Forms, Original};
use crate::health::{self, Heartbeat};
use crate::index::Collection;
use crate::link::{LONGEST_SECONDS, Served, Signer};
use crate::picture::{self, PictureError};
use crate::provider::Secret;
use crate::store::{Kept, Store, StoreError, TenantBuckets};
use crate::words;
use crate::zip::{self, Entry, LARGEST_ENTRY};
use axum::body::Body;
use axum::extract::{DefaultBodyLimit, FromRequestParts, MatchedPath, Path, Query, State};
use axum::http::header::{ACCEPT_RANGES, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, RANGE};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use metrics_exporter_prometheus::PrometheusHandle;
use std::collections::HashSet;
use std::ops::Range;
use std::sync::Arc;
use time::{Duration, OffsetDateTime};
use tokio::sync::Notify;
use tower::ServiceBuilder;
use tower_http::LatencyUnit;
use tower_http::catch_panic::CatchPanicLayer;
use tower_http::request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer};
use tower_http::timeout::{RequestBodyTimeoutLayer, TimeoutLayer};
use tower_http::trace::{DefaultOnResponse, TraceLayer};
use tracing::field::Empty;
use tracing::{Level, Span, info_span};
use tracing::{error, warn};
use utoipa::OpenApi;
use utoipa_axum::router::{OpenApiRouter, UtoipaMethodRouterExt};
use utoipa_axum::routes;
use uuid::Uuid;

pub const TOKEN: &str = "x-internal-token";
const ORGANISATION: &str = "x-organization-id";
const UNKNOWN_MEDIA: &str = "application/octet-stream";
const LONGEST_NAME: usize = 255;
const PLATFORM: &str = "platform";
const LEGACY_OFFICE_KEYS: &str = "org";
const LEGACY_CORPUS_KEYS: &str = "base-corpus";
const OFFICE_SHELVES: [&str; 2] = ["archiv_", "office_shelf_"];
const PERSONAL_SHELF: &str = "personal_";
const MOST_AT_ONCE: usize = 1000;
const PAGES_AT_ONCE: i32 = 200;
const PDF: &str = "application/pdf";
const JPEG: &str = "image/jpeg";
const ZIP: &str = "application/zip";
const LOOSE_MOST: usize = 64 << 20;
const PACKED_AT_ONCE: usize = 10_000;
const LONGEST_PATH: usize = 1024;
const REQUEST_ID: &str = "x-request-id";
const BODY_STALLED_AFTER: std::time::Duration = std::time::Duration::from_secs(30);
const ANSWERED_WITHIN: std::time::Duration = std::time::Duration::from_secs(300);

#[derive(Debug)]
pub struct App {
    pub db: Db,
    pub store: Store,
    pub tenant_buckets: TenantBuckets,
    pub wake: Arc<Notify>,
    pub callers: Callers,
    pub max_bytes: u64,
    pub forms: Forms,
    pub signer: Signer,
    pub opened: picture::Opened,
    pub heartbeat: Heartbeat,
    pub meters: PrometheusHandle,
}

impl App {
    fn drawing(&self) -> picture::Drawing<'_> {
        picture::Drawing { forms: &self.forms, db: &self.db, store: &self.store, opened: &self.opened }
    }
}

#[derive(Debug, Clone)]
pub struct Callers {
    pub web: Secret,
    pub agent: Secret,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Who {
    Web,
    Agent,
}

impl Who {
    const fn name(self) -> &'static str {
        match self {
            Self::Web => "web",
            Self::Agent => "agent",
        }
    }
}

const AGENT_MAY: [(&str, &str); 10] = [
    ("GET", "/v1/files/{id}"),
    ("PUT", "/v1/files/{id}"),
    ("DELETE", "/v1/files/{id}"),
    ("GET", "/v1/files/{id}/bytes"),
    ("GET", "/v1/files/{id}/pages"),
    ("GET", "/v1/files/{id}/pages/{number}/picture"),
    ("GET", "/v1/files/{id}/pages/{number}/words"),
    ("PUT", "/v1/documents/{id}"),
    ("GET", "/v1/documents/{id}"),
    ("DELETE", "/v1/documents/{id}"),
];

#[derive(Debug, OpenApi)]
#[openapi(info(title = "file service", version = "1"), components(schemas(crate::api::Heard)))]
struct Contract;

fn streamed() -> OpenApiRouter<Arc<App>> {
    OpenApiRouter::new().routes(routes!(upload, file, forget_file).layer(DefaultBodyLimit::disable())).routes(routes!(pdf).layer(DefaultBodyLimit::disable()))
}

fn answered() -> OpenApiRouter<Arc<App>> {
    OpenApiRouter::new()
        .routes(routes!(bytes))
        .routes(routes!(link))
        .routes(routes!(thumbnail))
        .routes(routes!(pages))
        .routes(routes!(page))
        .routes(routes!(picture))
        .routes(routes!(page_words))
        .routes(routes!(forget_home))
        .routes(routes!(usage))
        .routes(routes!(declare_many))
        .routes(routes!(states))
        .routes(routes!(declare, document, forget_document))
        .routes(routes!(zip))
}

pub fn contract() -> utoipa::openapi::OpenApi {
    OpenApiRouter::<Arc<App>>::with_openapi(Contract::openapi()).merge(streamed()).merge(answered()).split_for_parts().1
}

pub fn router(app: Arc<App>) -> Router {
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

#[derive(Debug, thiserror::Error)]
pub enum Refusal {
    #[error("the internal token is missing or wrong")]
    NotAllowed,
    #[error("this caller may not do that")]
    NotThisCaller,
    #[error("the header x-organization-id is missing")]
    NoOrganisation,
    #[error(transparent)]
    BadName(#[from] BadName),
    #[error("the document name must be 1 to 255 characters without control characters")]
    BadDocumentName,
    #[error("only the platform declares into the shared corpus, and an office declares only into its own shelves and projects")]
    CorpusScope,
    #[error("at most {MOST_AT_ONCE} documents fit in one request")]
    TooMany,
    #[error("a request declares each document once")]
    Twice,
    #[error(transparent)]
    Unusable(#[from] crate::screen::Unusable),
    #[error("a release names the sha256 of other bytes than this file's")]
    ReleasedOtherBytes,
    #[error("no such file")]
    NoSuchFile,
    #[error(
        "a file comes from at most one of from and adopt, and adopt names an object of the calling office that no file of this service holds, in the shared bucket or the office's own"
    )]
    BadSource,
    #[error("no such document")]
    NoSuchDocument,
    #[error("this file has no such form")]
    NoSuchForm,
    #[error("a link lives 1 to {LONGEST_SECONDS} seconds")]
    BadLifetime,
    #[error("a ZIP holds 1 to {PACKED_AT_ONCE} files, each under its own relative path of at most {LONGEST_PATH} bytes")]
    BadEntries,
    #[error("the asked range is not within the {size} bytes of this file")]
    NotInRange { size: u64 },
    #[error(transparent)]
    BadPart(#[from] BadPart),
    #[error(transparent)]
    Form(#[from] FormError),
    #[error(transparent)]
    Picture(#[from] PictureError),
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
            Self::NotThisCaller => (StatusCode::FORBIDDEN, RefusalCode::NotAllowed),
            Self::NoOrganisation
            | Self::BadName(_)
            | Self::BadDocumentName
            | Self::CorpusScope
            | Self::TooMany
            | Self::Twice
            | Self::BadLifetime
            | Self::BadEntries
            | Self::BadPart(_)
            | Self::Unusable(_)
            | Self::ReleasedOtherBytes
            | Self::BadSource => (StatusCode::BAD_REQUEST, RefusalCode::BadRequest),
            Self::NotInRange { .. } => (StatusCode::RANGE_NOT_SATISFIABLE, RefusalCode::BadRequest),
            Self::Form(form) | Self::Picture(PictureError::Form(form)) => match form {
                FormError::NoSuchForm => (StatusCode::NOT_FOUND, RefusalCode::NoSuchForm),
                FormError::Refused => (StatusCode::UNPROCESSABLE_ENTITY, RefusalCode::NoSuchForm),
                FormError::Db(error) if error.is_defect() => (StatusCode::INTERNAL_SERVER_ERROR, RefusalCode::Internal),
                FormError::Store(error) if error.is_defect() => (StatusCode::INTERNAL_SERVER_ERROR, RefusalCode::Internal),
                FormError::NoConverter(_) | FormError::Unreachable(_) | FormError::Store(_) | FormError::Db(_) => {
                    (StatusCode::SERVICE_UNAVAILABLE, RefusalCode::Unavailable)
                }
            },
            Self::Picture(PictureError::NoSuchPage(_)) => (StatusCode::NOT_FOUND, RefusalCode::NoSuchForm),
            Self::Picture(PictureError::Undrawable | PictureError::TooSlow(_)) => (StatusCode::UNPROCESSABLE_ENTITY, RefusalCode::NoSuchForm),
            Self::Picture(PictureError::Stopped(_)) => (StatusCode::INTERNAL_SERVER_ERROR, RefusalCode::Internal),
            Self::NoSuchFile => (StatusCode::NOT_FOUND, RefusalCode::NoSuchFile),
            Self::NoSuchDocument => (StatusCode::NOT_FOUND, RefusalCode::NoSuchDocument),
            Self::NoSuchForm => (StatusCode::NOT_FOUND, RefusalCode::NoSuchForm),
            Self::AlreadyStored(_) => (StatusCode::CONFLICT, RefusalCode::AlreadyStored),
            Self::IdInUse => (StatusCode::CONFLICT, RefusalCode::IdInUse),
            Self::OverLimit { .. } => (StatusCode::INSUFFICIENT_STORAGE, RefusalCode::OverLimit),
            Self::Store(StoreError::TooLarge(_)) => (StatusCode::PAYLOAD_TOO_LARGE, RefusalCode::TooLarge),
            Self::Store(StoreError::Upload(_)) => (StatusCode::BAD_REQUEST, RefusalCode::UploadBrokeOff),
            Self::Db(error) if error.is_defect() => (StatusCode::INTERNAL_SERVER_ERROR, RefusalCode::Internal),
            Self::Store(error) if error.is_defect() => (StatusCode::INTERNAL_SERVER_ERROR, RefusalCode::Internal),
            Self::Store(StoreError::Objects(_)) | Self::Db(_) => (StatusCode::SERVICE_UNAVAILABLE, RefusalCode::Unavailable),
        };
        if status.is_server_error() {
            error!(error = %self, "request failed");
        }
        let message = self.to_string();
        let whole = match &self {
            Self::NotInRange { size } => Some(format!("bytes */{size}")),
            _ => None,
        };
        let (file, used, limit) = match self {
            Self::AlreadyStored(file) => (Some(file), None, None),
            Self::OverLimit { used, limit } => (None, Some(used), Some(limit)),
            _ => (None, None, None),
        };
        let mut response = (status, Json(Refused { error, message, file, used, limit })).into_response();
        if let Some(whole) = whole.and_then(|whole| whole.parse().ok()) {
            response.headers_mut().insert(CONTENT_RANGE, whole);
        }
        response
    }
}

#[derive(Debug)]
struct Caller {
    org: Org,
    who: Who,
}

impl FromRequestParts<Arc<App>> for Caller {
    type Rejection = Refusal;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Refusal> {
        let header = |name: &str| parts.headers.get(name).and_then(|value| value.to_str().ok());
        let shown = header(TOKEN).ok_or(Refusal::NotAllowed)?;
        let same = |token: &Secret| token.is(shown.as_bytes());
        let who = match (same(&app.callers.web), same(&app.callers.agent)) {
            (true, _) => Who::Web,
            (false, true) => Who::Agent,
            (false, false) => return Err(Refusal::NotAllowed),
        };
        let route = parts.extensions.get::<MatchedPath>().map(MatchedPath::as_str);
        if who == Who::Agent && !AGENT_MAY.iter().any(|&(method, path)| method == parts.method.as_str() && Some(path) == route) {
            return Err(Refusal::NotThisCaller);
        }
        let org = Org::parse(header(ORGANISATION).ok_or(Refusal::NoOrganisation)?)?;
        Span::current().record("caller", who.name()).record("org", org.as_str());
        Ok(Self { org, who })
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
    if caller.who != Who::Web && (wanted.adopt.is_some() || wanted.adopt_bucket.is_some()) {
        return Err(Refusal::NotThisCaller);
    }
    let id = FileId(id);
    let home = Home::parse(&wanted.home)?;
    let adopted = match (&wanted.adopt, wanted.from, wanted.adopt_bucket.as_deref()) {
        (None, _, None) => None,
        (Some(key), None, bucket) => Some(adoptable(&app, &caller.org, key, bucket).await?),
        _ => return Err(Refusal::BadSource),
    };
    if let Some(refusal) = held(&app, &caller.org, id).await? {
        if let (Some(adopted), Refusal::AlreadyStored(stored)) = (&adopted, &refusal) {
            adopted.discard_if_holding(&stored.sha256).await;
        }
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
    let announced_media = || header(CONTENT_TYPE).unwrap_or(UNKNOWN_MEDIA).to_owned();
    let (kept, media) = match (wanted.from, &adopted) {
        (Some(source), _) => {
            let source = app.db.file(&caller.org, FileId(source)).await?.ok_or(Refusal::NoSuchFile)?;
            app.store.copy(&source.key, &key).await?;
            (Kept { size: source.size, sha256: source.sha256 }, source.media)
        }
        (None, Some(adopted)) => {
            let old = match adopted.store.stream(&adopted.key).await {
                Err(StoreError::Objects(object_store::Error::NotFound { .. })) => return Err(Refusal::NoSuchFile),
                other => other?,
            };
            (app.store.keep(&key, old, app.max_bytes).await?, announced_media())
        }
        (None, None) => (app.store.keep(&key, body.into_data_stream(), app.max_bytes).await?, announced_media()),
    };
    let admission = Admission { id, org: caller.org, home, media, size: kept.size, sha256: kept.sha256, key, limit: wanted.limit };
    let refused = match app.db.admit(&admission).await {
        Ok(Admitted::New(file)) => {
            if let Some(adopted) = &adopted {
                adopted.discard().await;
            }
            return Ok((StatusCode::CREATED, Json(file)));
        }
        Ok(Admitted::IdTaken) => held(&app, &admission.org, id).await?.unwrap_or(Refusal::IdInUse),
        Ok(Admitted::OverLimit { used }) => Refusal::OverLimit { used, limit: wanted.limit.unwrap_or(used) },
        Err(error) => error.into(),
    };
    if let Err(left) = app.store.discard(&admission.key).await {
        warn!(key = admission.key, error = %left, "a copy of a file that was not admitted stays in the store");
    }
    Err(refused)
}

#[derive(Debug)]
struct Adopted {
    store: Store,
    key: String,
}

impl Adopted {
    async fn discard(&self) {
        if let Err(left) = self.store.discard(&self.key).await {
            warn!(bucket = self.store.bucket(), key = self.key, error = %left, "an adopted object stays where it was");
        }
    }

    async fn discard_if_holding(&self, sha256: &domain::Digest) {
        match self.store.digest(&self.key).await {
            Ok(held) if held == *sha256 => self.discard().await,
            Ok(_) => warn!(bucket = self.store.bucket(), key = self.key, "an object adopted into a stored file holds other bytes, so it stays"),
            Err(StoreError::Objects(object_store::Error::NotFound { .. })) => {}
            Err(unread) => warn!(bucket = self.store.bucket(), key = self.key, error = %unread, "an adopted object could not be read, so it stays"),
        }
    }
}

async fn adoptable(app: &App, org: &Org, key: &str, bucket: Option<&str>) -> Result<Adopted, Refusal> {
    let segments: Vec<&str> = key.split('/').collect();
    let inside = segments.iter().all(|segment| !matches!(*segment, "" | "." | ".."));
    let office_s = match segments.as_slice() {
        [LEGACY_OFFICE_KEYS, owner, _, ..] => *owner == org.as_str(),
        [LEGACY_CORPUS_KEYS, _, ..] => org.as_str() == PLATFORM,
        _ => false,
    };
    if !(inside && office_s) {
        return Err(Refusal::BadSource);
    }
    let shared = app.store.bucket();
    let store = match bucket {
        None => app.store.clone(),
        Some(named) if named == shared => app.store.clone(),
        Some(named) if named == app.tenant_buckets.of(org) => app.store.in_bucket(named)?,
        Some(_) => return Err(Refusal::BadSource),
    };
    if store.bucket() == shared && owned(app, key).await? {
        return Err(Refusal::BadSource);
    }
    Ok(Adopted { store, key: key.to_owned() })
}

async fn owned(app: &App, key: &str) -> Result<bool, DbError> {
    match key.split('/').nth(1).map(Uuid::parse_str) {
        Some(Ok(file)) => app.db.file_id_taken(FileId(file)).await,
        _ => Ok(false),
    }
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

#[utoipa::path(
    get,
    path = "/v1/files/{id}/bytes",
    params(("id" = Uuid, Path), InForm, ("range" = Option<String>, Header, description = "one range of bytes, e.g. bytes=0-1023")),
    responses(
        (status = 200, body = Vec<u8>, content_type = "application/octet-stream"),
        (status = 206, body = Vec<u8>, content_type = "application/octet-stream"),
        (status = "default", body = Refused),
    )
)]
async fn bytes(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(id): Path<Uuid>,
    Query(wanted): Query<InForm>,
    headers: HeaderMap,
) -> Result<Response, Refusal> {
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let (key, media) = form_of(&app, &file, wanted.form).await?;
    let size = if key == file.key { u64::try_from(file.size).unwrap_or_default() } else { app.store.size(&key).await?.ok_or(FormError::NoSuchForm)? };
    let asked = headers.get(RANGE).and_then(|value| value.to_str().ok());
    let Some(part) = asked.and_then(|asked| range(asked, size)) else {
        let whole = app.store.stream(&key).await?;
        return Ok(([(CONTENT_TYPE, media), (CONTENT_LENGTH, size.to_string()), (ACCEPT_RANGES, "bytes".to_owned())], Body::from_stream(whole)).into_response());
    };
    let part = part.ok_or(Refusal::NotInRange { size })?;
    let (first, last) = (part.start, part.end - 1);
    let piece = app.store.part(&key, part).await?;
    let described = [
        (CONTENT_TYPE, media),
        (CONTENT_LENGTH, (last - first + 1).to_string()),
        (ACCEPT_RANGES, "bytes".to_owned()),
        (CONTENT_RANGE, format!("bytes {first}-{last}/{size}")),
    ];
    Ok((StatusCode::PARTIAL_CONTENT, described, Body::from_stream(piece)).into_response())
}

fn range(asked: &str, size: u64) -> Option<Option<Range<u64>>> {
    let (first, last) = asked.trim().strip_prefix("bytes=")?.split_once('-')?;
    let (first, last) = (first.trim(), last.trim());
    let parsed = |text: &str| text.parse::<u64>().ok();
    let part = match (first.is_empty(), last.is_empty()) {
        (true, false) => {
            let tail = parsed(last)?;
            (tail > 0 && size > 0).then(|| size.saturating_sub(tail)..size)
        }
        (false, _) => {
            let first = parsed(first)?;
            let last = if last.is_empty() { size.saturating_sub(1) } else { parsed(last)?.min(size.saturating_sub(1)) };
            (first < size && first <= last).then(|| first..last + 1)
        }
        (true, true) => return None,
    };
    Some(part)
}

async fn form_of(app: &App, file: &File, form: Form) -> Result<(String, String), Refusal> {
    Ok(match form {
        Form::Original => (file.key.clone(), file.media.clone()),
        Form::Pdf => (app.forms.pdf_at(&app.db, &app.store, Original::from(file)).await?, PDF.to_owned()),
    })
}

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}", params(("id" = Uuid, Path), ("number" = i32, Path)), responses((status = 200, body = PageText), (status = "default", body = Refused)))]
async fn page(State(app): State<Arc<App>>, caller: Caller, Path((id, number)): Path<(Uuid, i32)>) -> Result<Json<PageText>, Refusal> {
    app.db.page(&caller.org, FileId(id), number).await?.map(Json).ok_or(Refusal::NoSuchFile)
}

#[utoipa::path(get, path = "/v1/files/{id}/pages", params(("id" = Uuid, Path), PagesWanted), responses((status = 200, body = Pages), (status = "default", body = Refused)))]
async fn pages(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>, Query(wanted): Query<PagesWanted>) -> Result<Json<Pages>, Refusal> {
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let (from, limit) = (wanted.from.unwrap_or(1), wanted.limit.unwrap_or(PAGES_AT_ONCE).clamp(1, PAGES_AT_ONCE));
    Ok(Json(Pages { count: file.pages, pages: app.db.pages(file.id, from, limit).await? }))
}

fn page_number(number: i32) -> Result<u32, PictureError> {
    u32::try_from(number).ok().filter(|number| *number > 0).ok_or(PictureError::NoSuchPage(0))
}

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}/picture", params(("id" = Uuid, Path), ("number" = i32, Path), PictureWanted, Part), responses((status = 200, body = Vec<u8>, content_type = "image/jpeg"), (status = "default", body = Refused)))]
async fn picture(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path((id, number)): Path<(Uuid, i32)>,
    Query(wanted): Query<PictureWanted>,
    Query(part): Query<Part>,
) -> Result<Response, Refusal> {
    let part = part.shares()?;
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let drawn = picture::page(app.drawing(), Original::from(&file), page_number(number)?, part, wanted.long_side).await?;
    Ok(([(CONTENT_TYPE, JPEG)], drawn).into_response())
}

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}/words", params(("id" = Uuid, Path), ("number" = i32, Path), Part), responses((status = 200, body = PageWords), (status = "default", body = Refused)))]
async fn page_words(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path((id, number)): Path<(Uuid, i32)>,
    Query(part): Query<Part>,
) -> Result<Json<PageWords>, Refusal> {
    let part = part.shares()?;
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let read = words::page(app.drawing(), Original::from(&file), page_number(number)?, part).await?;
    Ok(Json(read.into()))
}

#[utoipa::path(get, path = "/v1/files/{id}/thumbnail", params(("id" = Uuid, Path)), responses((status = 200, body = Vec<u8>, content_type = "image/jpeg"), (status = "default", body = Refused)))]
async fn thumbnail(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<Response, Refusal> {
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let drawn = picture::thumbnail(app.drawing(), Original::from(&file)).await?;
    Ok(([(CONTENT_TYPE, JPEG)], drawn).into_response())
}

#[utoipa::path(post, path = "/v1/files/{id}/link", params(("id" = Uuid, Path)), request_body = LinkWanted, responses((status = 200, body = Link), (status = "default", body = Refused)))]
async fn link(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>, Json(wanted): Json<LinkWanted>) -> Result<Json<Link>, Refusal> {
    if !(1..=LONGEST_SECONDS).contains(&wanted.seconds) {
        return Err(Refusal::BadLifetime);
    }
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let (key, media) = form_of(&app, &file, wanted.form).await?;
    let now = OffsetDateTime::now_utc().replace_nanosecond(0).unwrap_or(OffsetDateTime::now_utc());
    let served = Served { key: &key, name: &wanted.name, inline: wanted.inline, media: &media, seconds: wanted.seconds };
    Ok(Json(Link { url: app.signer.link(served).await?.into(), expires: now + Duration::seconds(i64::from(wanted.seconds)) }))
}

#[utoipa::path(post, path = "/v1/pdf", params(PdfWanted), request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 200, body = Vec<u8>, content_type = "application/pdf"), (status = "default", body = Refused)))]
async fn pdf(State(app): State<Arc<App>>, _: Caller, Query(wanted): Query<PdfWanted>, headers: HeaderMap, body: Body) -> Result<Response, Refusal> {
    let media = headers.get(CONTENT_TYPE).and_then(|value| value.to_str().ok()).unwrap_or(UNKNOWN_MEDIA).to_owned();
    let bytes = async { axum::body::to_bytes(body, LOOSE_MOST).await.map_err(|_| Refusal::from(StoreError::TooLarge(LOOSE_MOST as u64))) };
    let pdf = app.forms.loose(&wanted.name, &media, bytes).await?;
    Ok(([(CONTENT_TYPE, PDF)], pdf).into_response())
}

#[utoipa::path(post, path = "/v1/zip", request_body = ZipWanted, responses((status = 200, body = Vec<u8>, content_type = "application/zip"), (status = "default", body = Refused)))]
async fn zip(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<ZipWanted>) -> Result<Response, Refusal> {
    let mut paths = HashSet::new();
    let fits = |path: &str| {
        let parts_fit = path.split('/').all(|part| !part.is_empty() && part != "." && part != "..");
        path.len() <= LONGEST_PATH && parts_fit && !path.contains('\\') && !path.chars().any(char::is_control)
    };
    let files_fit = wanted.entries.iter().all(|entry| fits(&entry.path) && paths.insert(&entry.path));
    let directories_fit = wanted.directories.iter().all(|directory| fits(directory) && paths.insert(directory));
    if wanted.entries.is_empty() || wanted.entries.len() + wanted.directories.len() > PACKED_AT_ONCE || !files_fit || !directories_fit {
        return Err(Refusal::BadEntries);
    }
    let ids: Vec<FileId> = wanted.entries.iter().map(|entry| entry.file).collect::<HashSet<_>>().into_iter().collect();
    let found = app.db.files(&caller.org, &ids).await?;
    if found.len() != ids.len() {
        return Err(Refusal::NoSuchFile);
    }
    if found.iter().any(|file| u64::try_from(file.size).is_ok_and(|size| size > LARGEST_ENTRY)) {
        return Err(StoreError::TooLarge(LARGEST_ENTRY).into());
    }
    let key_of = |id: FileId| found.iter().find(|file| file.id == id).map(|file| file.key.clone()).unwrap_or_default();
    let entries = wanted.entries.into_iter().map(|entry| Entry { key: key_of(entry.file), path: entry.path }).collect();
    Ok(([(CONTENT_TYPE, ZIP)], Body::from_stream(zip::packed(app.store.clone(), wanted.directories, entries))).into_response())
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

fn open_to(scope: &Scope, org: &Org) -> bool {
    let scope = scope.as_str();
    let office: String = org.as_str().chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' }).collect();
    if Collection::of(scope) == Collection::Corpus {
        return org.as_str() == PLATFORM;
    }
    if let Some(shelf) = OFFICE_SHELVES.iter().find_map(|prefix| scope.strip_prefix(prefix)) {
        return shelf == office;
    }
    match scope.strip_prefix(PERSONAL_SHELF) {
        Some(shelf) => shelf.strip_prefix(&office).and_then(|person| person.strip_prefix("__")).is_some_and(|person| !person.is_empty()),
        None => true,
    }
}

async fn checked(app: &App, org: &Org, id: DocumentId, wanted: Declared) -> Result<Declaration, Refusal> {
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
    let scope = Scope::parse(&wanted.scope)?;
    if !open_to(&scope, org) {
        return Err(Refusal::CorpusScope);
    }
    Ok(Declaration {
        id,
        org: org.clone(),
        file: wanted.file,
        scope,
        name: wanted.name,
        folder: wanted.folder,
        wanted: wanted.wanted,
        round: wanted.round,
        reading: wanted.reading,
    })
}

async fn declared(app: &App, org: &Org, all: &[Declaration]) -> Result<Vec<Document>, Refusal> {
    let declared = match app.db.declare_all(org, all).await? {
        Ok(documents) => documents.into_iter().map(Document::from).collect(),
        Err(NotDeclared::NoSuchFile) => return Err(Refusal::NoSuchFile),
        Err(NotDeclared::IdTaken) => return Err(Refusal::IdInUse),
    };
    app.wake.notify_one();
    Ok(declared)
}

#[utoipa::path(put, path = "/v1/documents/{id}", params(("id" = Uuid, Path)), request_body = Declared, responses((status = 200, body = Document), (status = "default", body = Refused)))]
async fn declare(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>, Json(wanted): Json<Declared>) -> Result<Json<Document>, Refusal> {
    let declaration = checked(&app, &caller.org, DocumentId(id), wanted).await?;
    declared(&app, &caller.org, &[declaration]).await?.pop().map(Json).ok_or(Refusal::IdInUse)
}

#[utoipa::path(put, path = "/v1/documents", request_body = DeclaredMany, responses((status = 200, body = Changed), (status = "default", body = Refused)))]
async fn declare_many(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<DeclaredMany>) -> Result<Json<Changed>, Refusal> {
    if wanted.documents.len() > MOST_AT_ONCE {
        return Err(Refusal::TooMany);
    }
    let mut ids = HashSet::new();
    let mut all = Vec::with_capacity(wanted.documents.len());
    for one in wanted.documents {
        if !ids.insert(one.id) {
            return Err(Refusal::Twice);
        }
        all.push(checked(&app, &caller.org, one.id, one.declared).await?);
    }
    Ok(Json(Changed { documents: declared(&app, &caller.org, &all).await? }))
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
    use crate::api::{Changed, Checked, DeclaredTold, Detector, Document, Found, Policy, Priority, Reading, Reason, Screened, Screening, State, Verdict};
    use crate::domain::{DocumentId, Failure, FileId, Scope, Waiting, Wanted};
    use crate::index::Facts;
    use crate::understanding::{Coverage, Learned, Progress};
    use time::OffsetDateTime;
    use uuid::Uuid;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    #[test]
    fn an_office_declares_only_into_its_own_shelves_and_only_the_platform_into_the_corpus() -> Outcome {
        let office = crate::domain::Org::parse("org_01H8.A")?;
        let platform = crate::domain::Org::parse(super::PLATFORM)?;
        let open = |scope: &str, org: &crate::domain::Org| Scope::parse(scope).map(|scope| super::open_to(&scope, org));
        for own in ["archiv_org_01H8_A", "office_shelf_org_01H8_A", "personal_org_01H8_A__user_1", "proj_0f9e", "s_chat"] {
            assert!(open(own, &office)?, "{own}");
        }
        for foreign in
            ["archiv_org_other", "office_shelf_org_01H8_AB", "personal_org_other__user_1", "personal_org_01H8_A__", "personal_org_01H8_A_user", "oib"]
        {
            assert!(!open(foreign, &office)?, "{foreign}");
        }
        assert!(open("oib", &platform)?);
        Ok(())
    }

    fn committed(file: &str, described: &str) -> Outcome {
        let path = format!("{}/{file}", env!("CARGO_MANIFEST_DIR"));
        if std::env::var_os("FILES_WRITE_CONTRACT").is_some() {
            std::fs::write(&path, described)?;
        }
        assert_eq!(std::fs::read_to_string(&path)?, described, "{file} is not what the service writes: run task files:contract and commit the result");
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
        committed("../../workspace/tests/fixtures/files-changed.json", &format!("{}\n", serde_json::to_string_pretty(&changed)?))
    }
}
