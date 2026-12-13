use axum::Json;
use axum::body::Body;
use axum::http::StatusCode;
use axum::http::header::{ACCEPT_RANGES, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE};
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use std::collections::BTreeMap;
use std::marker::PhantomData;
use utoipa::openapi::content::ContentBuilder;
use utoipa::openapi::response::{Response as Described, ResponseBuilder};
use utoipa::openapi::schema::{KnownFormat, ObjectBuilder, Schema, SchemaFormat, Type};
use utoipa::openapi::{Ref, RefOr};
use utoipa::{IntoResponses, PartialSchema, ToSchema};

pub(crate) const JSON: &str = "application/json";
#[cfg(test)]
pub(crate) const OCTETS: &str = "application/octet-stream";
const ANY_MEDIA: &str = "*/*";

pub(crate) type Responses = BTreeMap<String, RefOr<Described>>;

pub(crate) fn described(status: StatusCode, description: &str, media: &str, schema: impl Into<RefOr<Schema>>) -> (String, RefOr<Described>) {
    let content = ContentBuilder::new().schema(Some(schema)).build();
    (status.as_str().to_owned(), ResponseBuilder::new().description(description).content(media, content).into())
}

pub(crate) fn described_as_json<T: ToSchema>(status: StatusCode, description: &str) -> (String, RefOr<Described>) {
    described(status, description, JSON, Ref::from_schema_name(T::name()))
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Octets;

impl PartialSchema for Octets {
    fn schema() -> RefOr<Schema> {
        ObjectBuilder::new().schema_type(Type::String).format(Some(SchemaFormat::KnownFormat(KnownFormat::Binary))).into()
    }
}

impl ToSchema for Octets {}

#[derive(Debug)]
pub(crate) struct Answered<T>(pub(crate) T);

impl<T> Answered<T> {
    const STATUS: StatusCode = StatusCode::OK;
}

impl<T: Serialize> IntoResponse for Answered<T> {
    fn into_response(self) -> Response {
        (Self::STATUS, Json(self.0)).into_response()
    }
}

impl<T: ToSchema> IntoResponses for Answered<T> {
    fn responses() -> Responses {
        Responses::from([described_as_json::<T>(Self::STATUS, "what was asked for")])
    }
}

#[derive(Debug)]
pub(crate) struct Created<T>(pub(crate) T);

impl<T> Created<T> {
    const STATUS: StatusCode = StatusCode::CREATED;
}

impl<T: Serialize> IntoResponse for Created<T> {
    fn into_response(self) -> Response {
        (Self::STATUS, Json(self.0)).into_response()
    }
}

impl<T: ToSchema> IntoResponses for Created<T> {
    fn responses() -> Responses {
        Responses::from([described_as_json::<T>(Self::STATUS, "stored")])
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Forgotten;

impl Forgotten {
    const STATUS: StatusCode = StatusCode::NO_CONTENT;
}

impl IntoResponse for Forgotten {
    fn into_response(self) -> Response {
        Self::STATUS.into_response()
    }
}

impl IntoResponses for Forgotten {
    fn responses() -> Responses {
        Responses::from([(Self::STATUS.as_str().to_owned(), ResponseBuilder::new().description("forgotten").into())])
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Present;

impl Present {
    const STATUS: StatusCode = StatusCode::NO_CONTENT;
}

impl IntoResponse for Present {
    fn into_response(self) -> Response {
        Self::STATUS.into_response()
    }
}

impl IntoResponses for Present {
    fn responses() -> Responses {
        Responses::from([(Self::STATUS.as_str().to_owned(), ResponseBuilder::new().description("it is there").into())])
    }
}

pub(crate) trait Media {
    const TYPE: &'static str;
    const DESCRIPTION: &'static str;
}

#[derive(Debug)]
pub(crate) enum Jpeg {}

impl Media for Jpeg {
    const TYPE: &'static str = "image/jpeg";
    const DESCRIPTION: &'static str = "the picture, as JPEG";
}

#[derive(Debug)]
pub(crate) enum Pdf {}

impl Media for Pdf {
    const TYPE: &'static str = "application/pdf";
    const DESCRIPTION: &'static str = "the PDF";
}

#[derive(Debug)]
pub(crate) enum Zip {}

impl Media for Zip {
    const TYPE: &'static str = "application/zip";
    const DESCRIPTION: &'static str = "the ZIP, streamed as it is packed";
}

#[derive(Debug)]
pub(crate) struct Binary<M: Media> {
    body: Body,
    media: PhantomData<M>,
}

impl<M: Media> Binary<M> {
    const STATUS: StatusCode = StatusCode::OK;

    pub(crate) fn of(body: impl Into<Body>) -> Self {
        Self { body: body.into(), media: PhantomData }
    }
}

impl<M: Media> IntoResponse for Binary<M> {
    fn into_response(self) -> Response {
        (Self::STATUS, [(CONTENT_TYPE, M::TYPE)], self.body).into_response()
    }
}

impl<M: Media> IntoResponses for Binary<M> {
    fn responses() -> Responses {
        Responses::from([described(Self::STATUS, M::DESCRIPTION, M::TYPE, Octets::schema())])
    }
}

#[derive(Debug)]
pub(crate) enum FileBytes {
    Whole { media: String, size: u64, body: Body },
    Part { media: String, first: u64, last: u64, size: u64, body: Body },
}

impl FileBytes {
    const WHOLE: StatusCode = StatusCode::OK;
    const PART: StatusCode = StatusCode::PARTIAL_CONTENT;
}

impl IntoResponse for FileBytes {
    fn into_response(self) -> Response {
        match self {
            Self::Whole { media, size, body } => {
                (Self::WHOLE, [(CONTENT_TYPE, media), (CONTENT_LENGTH, size.to_string()), (ACCEPT_RANGES, "bytes".to_owned())], body).into_response()
            }
            Self::Part { media, first, last, size, body } => {
                let described = [
                    (CONTENT_TYPE, media),
                    (CONTENT_LENGTH, (last - first + 1).to_string()),
                    (ACCEPT_RANGES, "bytes".to_owned()),
                    (CONTENT_RANGE, format!("bytes {first}-{last}/{size}")),
                ];
                (Self::PART, described, body).into_response()
            }
        }
    }
}

impl IntoResponses for FileBytes {
    fn responses() -> Responses {
        Responses::from([
            described(Self::WHOLE, "the whole file, in its own media type", ANY_MEDIA, Octets::schema()),
            described(Self::PART, "the asked range of the file, in its own media type", ANY_MEDIA, Octets::schema()),
        ])
    }
}
