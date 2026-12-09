use super::bytes::{LONGEST_PATH, PACKED_AT_ONCE};
use super::documents::MOST_AT_ONCE;
use super::wire::{BadPart, RefusalCode, Refused};
use crate::domain::{BadName, File};
use crate::read::form::FormError;
use crate::read::picture::PictureError;
use crate::storage::db::DbError;
use crate::storage::link::LONGEST_SECONDS;
use crate::storage::store::StoreError;
use axum::Json;
use axum::http::StatusCode;
use axum::http::header::{CONTENT_RANGE, CONTENT_TYPE};
use axum::response::{IntoResponse, Response};
use tracing::{error, warn};

const REFUSAL_READ_MOST: usize = 16 << 10;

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
    Unusable(#[from] crate::read::screen::Unusable),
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

pub(super) async fn refused_in_the_contract(response: Response) -> Response {
    let status = response.status();
    let json = response.headers().get(CONTENT_TYPE).is_some_and(|kind| kind.as_bytes().starts_with(b"application/json"));
    if json || !(status.is_client_error() || status.is_server_error()) {
        return response;
    }
    let error = match status {
        StatusCode::PAYLOAD_TOO_LARGE => RefusalCode::TooLarge,
        StatusCode::REQUEST_TIMEOUT => RefusalCode::UploadBrokeOff,
        StatusCode::SERVICE_UNAVAILABLE | StatusCode::GATEWAY_TIMEOUT => RefusalCode::Unavailable,
        status if status.is_client_error() => RefusalCode::BadRequest,
        _ => RefusalCode::Internal,
    };
    let said = axum::body::to_bytes(response.into_body(), REFUSAL_READ_MOST).await.unwrap_or_default();
    let message = match String::from_utf8_lossy(&said).trim() {
        "" => status.canonical_reason().unwrap_or("refused").to_owned(),
        said => said.to_owned(),
    };
    if status.is_client_error() {
        warn!(%status, message, "request refused before its handler");
    } else {
        error!(%status, message, "request failed before its handler");
    }
    (status, Json(Refused { error, message, file: None, used: None, limit: None })).into_response()
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::http::{Request, StatusCode, header::CONTENT_TYPE};
    #[derive(Debug, serde::Deserialize)]
    struct Said {
        error: String,
        message: String,
    }

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    async fn asked(method: &str, uri: &str, body: &'static str) -> Result<(StatusCode, Said), Box<dyn std::error::Error>> {
        let mut router = axum::Router::new()
            .route("/v1/documents", axum::routing::put(|axum::Json(_): axum::Json<crate::api::wire::DeclaredMany>| async {}))
            .route("/v1/stalled", axum::routing::get(|| async { StatusCode::SERVICE_UNAVAILABLE }))
            .layer(axum::middleware::map_response(super::refused_in_the_contract));
        let request = Request::builder().method(method).uri(uri).header(CONTENT_TYPE, "application/json").body(Body::from(body))?;
        let response = tower::Service::call(&mut router, request).await?;
        let status = response.status();
        let said = axum::body::to_bytes(response.into_body(), usize::MAX).await?;
        Ok((status, serde_json::from_slice(&said)?))
    }

    #[tokio::test]
    async fn a_document_declared_without_a_file_is_refused_as_bad_request_with_the_field_named() -> Outcome {
        let without_a_file = r#"{"documents":[{"id":"dcd1635f-f285-400e-9327-9add06576a6b","file":null,"scope":"archiv_org_a","name":"Übersicht.jpg","wanted":"searchable","reading":{"screening":{"check":"off"}}}]}"#;
        let (status, refused) = asked("PUT", "/v1/documents", without_a_file).await?;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(refused.error, "bad_request");
        assert!(refused.message.contains("null"), "{refused:?}");
        Ok(())
    }

    #[tokio::test]
    async fn every_answer_outside_2xx_is_a_refused_even_one_no_handler_wrote() -> Outcome {
        let (status, refused) = asked("GET", "/v1/stalled", "").await?;
        assert_eq!((status, refused.error.as_str()), (StatusCode::SERVICE_UNAVAILABLE, "unavailable"));
        let (status, refused) = asked("GET", "/v1/nowhere", "").await?;
        assert_eq!((status, refused.error.as_str()), (StatusCode::NOT_FOUND, "bad_request"));
        let (status, refused) = asked("PUT", "/v1/documents", "{").await?;
        assert_eq!((status, refused.error.as_str()), (StatusCode::BAD_REQUEST, "bad_request"));
        Ok(())
    }
}
