use crate::api::{Changed, Declared, DeclaredMany, Document, StatesWanted, Usage};
use crate::db::{Db, DbError};
use crate::domain::{self, Admission, Admitted, BadName, Declaration, DocumentId, File, FileId, Home, Org, PageText, Scope};
use crate::store::{Kept, Store, StoreError};
use axum::body::Body;
use axum::extract::{DefaultBodyLimit, FromRequestParts, Path, Query, State};
use axum::http::header::{CONTENT_LENGTH, CONTENT_TYPE};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use subtle::ConstantTimeEq;
use tokio::sync::Notify;
use tracing::error;
use uuid::Uuid;

const TOKEN: &str = "x-internal-token";
const ORGANISATION: &str = "x-organization-id";
const UNKNOWN_MEDIA: &str = "application/octet-stream";
const LONGEST_NAME: usize = 255;
const MOST_AT_ONCE: usize = 1000;

#[derive(Debug)]
pub struct App {
    pub db: Db,
    pub store: Store,
    pub wake: Arc<Notify>,
    pub token: String,
    pub max_bytes: u64,
}

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/healthz", get(|| async { StatusCode::NO_CONTENT }))
        .route("/v1/files/{id}", put(upload).get(file).delete(forget_file).layer(DefaultBodyLimit::disable()))
        .route("/v1/files/{id}/bytes", get(bytes))
        .route("/v1/files/{id}/pages/{number}", get(page))
        .route("/v1/homes/{home}", axum::routing::delete(forget_home))
        .route("/v1/usage", get(usage))
        .route("/v1/documents", put(declare_many))
        .route("/v1/documents/states", post(states))
        .route("/v1/documents/{id}", put(declare).get(document).delete(forget_document))
        .with_state(app)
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
    #[error("no such file")]
    NoSuchFile,
    #[error("no such document")]
    NoSuchDocument,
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
        let (status, code) = match &self {
            Self::NotAllowed => (StatusCode::UNAUTHORIZED, "not_allowed"),
            Self::NoOrganisation | Self::BadName(_) | Self::BadDocumentName | Self::TooMany => (StatusCode::BAD_REQUEST, "bad_request"),
            Self::NoSuchFile => (StatusCode::NOT_FOUND, "no_such_file"),
            Self::NoSuchDocument => (StatusCode::NOT_FOUND, "no_such_document"),
            Self::AlreadyStored(_) => (StatusCode::CONFLICT, "already_stored"),
            Self::IdInUse => (StatusCode::CONFLICT, "id_in_use"),
            Self::OverLimit { .. } => (StatusCode::INSUFFICIENT_STORAGE, "over_limit"),
            Self::Store(StoreError::TooLarge(_)) => (StatusCode::PAYLOAD_TOO_LARGE, "too_large"),
            Self::Store(StoreError::Upload(_)) => (StatusCode::BAD_REQUEST, "upload_broke_off"),
            Self::Store(StoreError::Objects(_)) | Self::Db(_) => (StatusCode::SERVICE_UNAVAILABLE, "unavailable"),
        };
        if status.is_server_error() && status != StatusCode::INSUFFICIENT_STORAGE {
            error!(error = %self, "request failed");
        }
        let mut told = serde_json::json!({ "error": code, "message": self.to_string() });
        match (&self, told.as_object_mut()) {
            (Self::AlreadyStored(file), Some(told)) => {
                told.insert("file".to_owned(), serde_json::json!(file));
            }
            (Self::OverLimit { used, limit }, Some(told)) => {
                told.insert("used".to_owned(), serde_json::json!(used));
                told.insert("limit".to_owned(), serde_json::json!(limit));
            }
            _ => {}
        }
        (status, Json(told)).into_response()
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

#[derive(Debug, Deserialize)]
struct Upload {
    home: String,
    limit: Option<i64>,
    from: Option<Uuid>,
}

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

async fn file(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<Json<File>, Refusal> {
    app.db.file(&caller.org, FileId(id)).await?.map(Json).ok_or(Refusal::NoSuchFile)
}

async fn bytes(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<Response, Refusal> {
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let stream = app.store.stream(&file.key).await?;
    Ok(([(CONTENT_TYPE, file.media), (CONTENT_LENGTH, file.size.to_string())], Body::from_stream(stream)).into_response())
}

async fn page(State(app): State<Arc<App>>, caller: Caller, Path((id, number)): Path<(Uuid, i32)>) -> Result<Json<PageText>, Refusal> {
    app.db.page(&caller.org, FileId(id), number).await?.map(Json).ok_or(Refusal::NoSuchFile)
}

async fn forget_file(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<StatusCode, Refusal> {
    if !app.db.forget_file(&caller.org, FileId(id)).await? {
        return Err(Refusal::NoSuchFile);
    }
    app.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

async fn forget_home(State(app): State<Arc<App>>, caller: Caller, Path(home): Path<String>) -> Result<StatusCode, Refusal> {
    app.db.forget_home(&caller.org, &Home::parse(&home)?).await?;
    app.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

async fn usage(State(app): State<Arc<App>>, caller: Caller) -> Result<Json<Usage>, Refusal> {
    let homes = app.db.usage(&caller.org).await?;
    Ok(Json(Usage { bytes: homes.iter().map(|home| home.bytes).sum(), homes }))
}

async fn declared(app: &App, org: &Org, id: DocumentId, wanted: Declared) -> Result<Document, Refusal> {
    if wanted.name.is_empty() || wanted.name.chars().count() > LONGEST_NAME || wanted.name.chars().any(char::is_control) {
        return Err(Refusal::BadDocumentName);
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

async fn declare(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>, Json(wanted): Json<Declared>) -> Result<Json<Document>, Refusal> {
    let document = declared(&app, &caller.org, DocumentId(id), wanted).await?;
    app.wake.notify_one();
    Ok(Json(document))
}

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

async fn document(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<Json<Document>, Refusal> {
    app.db.document(&caller.org, DocumentId(id)).await?.map(Document::from).map(Json).ok_or(Refusal::NoSuchDocument)
}

async fn states(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<StatesWanted>) -> Result<Json<Changed>, Refusal> {
    if wanted.documents.len() > MOST_AT_ONCE {
        return Err(Refusal::TooMany);
    }
    let found = app.db.documents(&caller.org, &wanted.documents).await?;
    Ok(Json(Changed { documents: found.into_iter().map(Document::from).collect() }))
}

async fn forget_document(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<StatusCode, Refusal> {
    if !app.db.forget_document(&caller.org, DocumentId(id)).await? {
        return Err(Refusal::NoSuchDocument);
    }
    app.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}
