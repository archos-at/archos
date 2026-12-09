use super::answer::{Responses, described_as_json};
use super::bytes::PACKED_AT_ONCE;
use super::wire::{BadPart, RefusalCode, Refused};
use crate::domain::{BadName, File};
use crate::read::form::FormError;
use crate::read::picture::PictureError;
use crate::storage::db::DbError;
use crate::storage::store::StoreError;
use axum::Json;
use axum::http::StatusCode;
use axum::http::header::{CONTENT_RANGE, CONTENT_TYPE};
use axum::response::{IntoResponse, Response};
use std::marker::PhantomData;
use strum::IntoEnumIterator;
use tracing::{error, warn};
use utoipa::openapi::RefOr;
use utoipa::openapi::response::Response as Described;

const REFUSAL_READ_MOST: usize = 16 << 10;

#[derive(Debug, thiserror::Error)]
pub(crate) enum Refusal {
    #[error("the internal token is missing or wrong")]
    NotAllowed,
    #[error("this caller may not do that")]
    NotThisCaller,
    #[error("the header x-organization-id is missing")]
    NoOrganisation,
    #[error(transparent)]
    BadName(#[from] BadName),
    #[error("only the platform declares into the shared corpus, and an office declares only into its own shelves and projects")]
    CorpusScope,
    #[error("a request declares each document once")]
    DeclaredTwice,
    #[error(transparent)]
    Unusable(#[from] screening::Unusable),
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
    #[error("a ZIP holds 1 to {PACKED_AT_ONCE} files and directories, each under a path of its own")]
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, strum::EnumIter)]
pub(super) enum RefusalStatus {
    BadRequest,
    NotAllowed,
    NotThisCaller,
    NotFound,
    WrongMethod,
    BodyStalled,
    Conflict,
    TooLarge,
    WrongMedia,
    NotInRange,
    Unprocessable,
    Internal,
    Unavailable,
    OverLimit,
}

impl RefusalStatus {
    pub(super) const fn status(self) -> StatusCode {
        match self {
            Self::BadRequest => StatusCode::BAD_REQUEST,
            Self::NotAllowed => StatusCode::UNAUTHORIZED,
            Self::NotThisCaller => StatusCode::FORBIDDEN,
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::WrongMethod => StatusCode::METHOD_NOT_ALLOWED,
            Self::BodyStalled => StatusCode::REQUEST_TIMEOUT,
            Self::Conflict => StatusCode::CONFLICT,
            Self::TooLarge => StatusCode::PAYLOAD_TOO_LARGE,
            Self::WrongMedia => StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Self::NotInRange => StatusCode::RANGE_NOT_SATISFIABLE,
            Self::Unprocessable => StatusCode::UNPROCESSABLE_ENTITY,
            Self::Internal => StatusCode::INTERNAL_SERVER_ERROR,
            Self::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
            Self::OverLimit => StatusCode::INSUFFICIENT_STORAGE,
        }
    }

    const fn description(self) -> &'static str {
        match self {
            Self::BadRequest => "the request breaks a rule of the contract its schema cannot state",
            Self::NotAllowed => "the internal token is missing or wrong",
            Self::NotThisCaller => "this caller may not do that",
            Self::NotFound => "no such file, document, form or page",
            Self::WrongMethod => "the path does not take this method",
            Self::BodyStalled => "the body stopped arriving",
            Self::Conflict => "the id is taken",
            Self::TooLarge => "the body or a file it names is larger than the service takes",
            Self::WrongMedia => "a JSON body without the media type application/json",
            Self::NotInRange => "the asked range is not within the file",
            Self::Unprocessable => "a body that does not fit its schema, or a file that cannot be read in the asked form",
            Self::Internal => "a defect of the service",
            Self::Unavailable => "a store or a converter is unavailable, or the answer took too long; ask again",
            Self::OverLimit => "the organisation would pass its storage limit",
        }
    }

    fn of(status: StatusCode) -> Self {
        let class = if status.is_client_error() { Self::BadRequest } else { Self::Internal };
        match status {
            StatusCode::BAD_GATEWAY | StatusCode::GATEWAY_TIMEOUT => Self::Unavailable,
            _ => Self::iter().find(|known| known.status() == status).unwrap_or(class),
        }
    }

    #[cfg(test)]
    fn of_a_body(media: &str) -> &'static [Self] {
        match media {
            super::answer::JSON => &[Self::TooLarge, Self::WrongMedia, Self::Unprocessable],
            super::answer::OCTETS => &[Self::BodyStalled],
            _ => &[],
        }
    }

    fn described(self) -> (String, RefOr<Described>) {
        described_as_json::<Refused>(self.status(), self.description())
    }

    const fn code(self) -> RefusalCode {
        match self {
            Self::TooLarge => RefusalCode::TooLarge,
            Self::BodyStalled => RefusalCode::UploadBrokeOff,
            Self::Unavailable => RefusalCode::Unavailable,
            Self::Internal => RefusalCode::Internal,
            Self::OverLimit => RefusalCode::OverLimit,
            Self::NotAllowed | Self::NotThisCaller => RefusalCode::NotAllowed,
            Self::BadRequest | Self::NotFound | Self::WrongMethod | Self::Conflict | Self::WrongMedia | Self::NotInRange | Self::Unprocessable => {
                RefusalCode::BadRequest
            }
        }
    }
}

impl Refusal {
    fn answered(&self) -> (RefusalStatus, RefusalCode) {
        match self {
            Self::NotAllowed => (RefusalStatus::NotAllowed, RefusalCode::NotAllowed),
            Self::NotThisCaller => (RefusalStatus::NotThisCaller, RefusalCode::NotAllowed),
            Self::NoOrganisation
            | Self::BadName(_)
            | Self::CorpusScope
            | Self::DeclaredTwice
            | Self::BadEntries
            | Self::BadPart(_)
            | Self::Unusable(_)
            | Self::ReleasedOtherBytes
            | Self::BadSource => (RefusalStatus::BadRequest, RefusalCode::BadRequest),
            Self::NotInRange { .. } => (RefusalStatus::NotInRange, RefusalCode::BadRequest),
            Self::Form(form) | Self::Picture(PictureError::Form(form)) => match form {
                FormError::NoSuchForm => (RefusalStatus::NotFound, RefusalCode::NoSuchForm),
                FormError::Refused => (RefusalStatus::Unprocessable, RefusalCode::NoSuchForm),
                FormError::Db(error) if error.is_defect() => (RefusalStatus::Internal, RefusalCode::Internal),
                FormError::Store(error) if error.is_defect() => (RefusalStatus::Internal, RefusalCode::Internal),
                FormError::NoConverter(_) | FormError::Unreachable(_) | FormError::Store(_) | FormError::Db(_) => {
                    (RefusalStatus::Unavailable, RefusalCode::Unavailable)
                }
            },
            Self::Picture(PictureError::NoSuchPage(_)) => (RefusalStatus::NotFound, RefusalCode::NoSuchForm),
            Self::Picture(PictureError::Undrawable | PictureError::TooSlow(_)) => (RefusalStatus::Unprocessable, RefusalCode::NoSuchForm),
            Self::Picture(PictureError::Stopped(_)) => (RefusalStatus::Internal, RefusalCode::Internal),
            Self::NoSuchFile => (RefusalStatus::NotFound, RefusalCode::NoSuchFile),
            Self::NoSuchDocument => (RefusalStatus::NotFound, RefusalCode::NoSuchDocument),
            Self::AlreadyStored(_) => (RefusalStatus::Conflict, RefusalCode::AlreadyStored),
            Self::IdInUse => (RefusalStatus::Conflict, RefusalCode::IdInUse),
            Self::OverLimit { .. } => (RefusalStatus::OverLimit, RefusalCode::OverLimit),
            Self::Store(StoreError::TooLarge(_)) => (RefusalStatus::TooLarge, RefusalCode::TooLarge),
            Self::Store(StoreError::Upload(_)) => (RefusalStatus::BadRequest, RefusalCode::UploadBrokeOff),
            Self::Db(error) if error.is_defect() => (RefusalStatus::Internal, RefusalCode::Internal),
            Self::Store(error) if error.is_defect() => (RefusalStatus::Internal, RefusalCode::Internal),
            Self::Store(StoreError::Objects(_)) | Self::Db(_) => (RefusalStatus::Unavailable, RefusalCode::Unavailable),
        }
    }
}

pub(super) const EVERY_OPERATION: [RefusalStatus; 5] =
    [RefusalStatus::BadRequest, RefusalStatus::NotAllowed, RefusalStatus::NotThisCaller, RefusalStatus::Internal, RefusalStatus::Unavailable];

pub(super) trait Stated {
    fn stated(statuses: &mut Vec<RefusalStatus>);
}

macro_rules! stated {
    ($($refused:ident),+) => {$(
        #[derive(Debug)]
        pub(super) enum $refused {}

        impl Stated for $refused {
            fn stated(statuses: &mut Vec<RefusalStatus>) {
                statuses.push(RefusalStatus::$refused);
            }
        }
    )+};
}

stated!(NotFound, Conflict, TooLarge, NotInRange, Unprocessable, OverLimit);

impl Stated for () {
    fn stated(_: &mut Vec<RefusalStatus>) {}
}

macro_rules! stated_together {
    ($($each:ident),+) => {
        impl<$($each: Stated),+> Stated for ($($each,)+) {
            fn stated(statuses: &mut Vec<RefusalStatus>) {
                $($each::stated(statuses);)+
            }
        }
    };
}

stated_together!(A, B);
stated_together!(A, B, C);
stated_together!(A, B, C, D);

fn stated_by<S: Stated>() -> Vec<RefusalStatus> {
    let mut statuses = EVERY_OPERATION.to_vec();
    S::stated(&mut statuses);
    statuses
}

#[derive(Debug)]
pub(super) struct Refuses<S>(Refusal, PhantomData<S>);

impl<S, E> From<E> for Refuses<S>
where
    Refusal: From<E>,
{
    fn from(refused: E) -> Self {
        Self(Refusal::from(refused), PhantomData)
    }
}

impl<S: Stated> utoipa::IntoResponses for Refuses<S> {
    fn responses() -> Responses {
        stated_by::<S>().into_iter().map(RefusalStatus::described).collect()
    }
}

impl<S: Stated> IntoResponse for Refuses<S> {
    fn into_response(self) -> Response {
        let (refused, _) = self.0.answered();
        if !stated_by::<S>().contains(&refused) {
            error!(status = %refused.status(), error = %self.0, "the operation refused with a status its contract does not state");
        }
        self.0.into_response()
    }
}

#[cfg(test)]
pub(super) fn state_what_bodies_refuse(contract: &mut utoipa::openapi::OpenApi) {
    for item in contract.paths.paths.values_mut() {
        for operation in [&mut item.get, &mut item.put, &mut item.post, &mut item.delete].into_iter().flatten() {
            let media: Vec<String> = operation
                .request_body
                .iter()
                .filter_map(|body| match body {
                    RefOr::T(body) => Some(body),
                    RefOr::Ref(_) => None,
                })
                .flat_map(|body| body.content.keys().cloned())
                .collect();
            for refused in media.iter().flat_map(|media| RefusalStatus::of_a_body(media)) {
                let (status, described) = refused.described();
                operation.responses.responses.entry(status).or_insert(described);
            }
        }
    }
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        let (refused, error) = self.answered();
        let status = refused.status();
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
    let refused = RefusalStatus::of(status);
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
    (refused.status(), Json(Refused { error: refused.code(), message, file: None, used: None, limit: None })).into_response()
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

    #[test]
    fn a_gateway_that_failed_or_timed_out_is_unavailable_as_the_bff_reads_it() {
        use super::RefusalStatus;
        assert_eq!(RefusalStatus::of(StatusCode::BAD_GATEWAY), RefusalStatus::Unavailable);
        assert_eq!(RefusalStatus::of(StatusCode::GATEWAY_TIMEOUT), RefusalStatus::Unavailable);
        assert_eq!(RefusalStatus::of(StatusCode::HTTP_VERSION_NOT_SUPPORTED), RefusalStatus::Internal);
        assert_eq!(RefusalStatus::of(StatusCode::IM_A_TEAPOT), RefusalStatus::BadRequest);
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
