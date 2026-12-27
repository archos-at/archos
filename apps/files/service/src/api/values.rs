use super::wire::DeclaredAs;
use crate::domain::{DocumentId, FileId, Home};
use crate::storage::link::LONGEST_SECONDS;
use axum::extract::FromRequestParts;
use axum::http::header::RANGE;
use axum::http::request::Parts;
use lazy_regex::{Lazy, Regex, lazy_regex};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::convert::Infallible;
use utoipa::openapi::schema::{ArrayBuilder, KnownFormat, ObjectBuilder, Schema, SchemaFormat, Type};
use utoipa::openapi::{Ref, RefOr};
use utoipa::{IntoParams, PartialSchema, ToSchema};

pub(crate) const LONGEST_NAME: usize = 255;
pub(crate) const LONGEST_PATH: usize = 1024;
pub(crate) const MOST_AT_ONCE: usize = 1000;

static WITHOUT_CONTROL: Lazy<Regex> = lazy_regex!(r"^[^\x00-\x1F\x7F-\x9F]*$");
static RELATIVE_PATH: Lazy<Regex> = lazy_regex!(
    r"^(?:\.{0,2}[^/\\.\x00-\x1F\x7F-\x9F][^/\\\x00-\x1F\x7F-\x9F]*|\.{3,}[^/\\\x00-\x1F\x7F-\x9F]*)(?:/(?:\.{0,2}[^/\\.\x00-\x1F\x7F-\x9F][^/\\\x00-\x1F\x7F-\x9F]*|\.{3,}[^/\\\x00-\x1F\x7F-\x9F]*))*$"
);

fn text(pattern: &Regex, longest: usize) -> RefOr<Schema> {
    ObjectBuilder::new().schema_type(Type::String).min_length(Some(1)).max_length(Some(longest)).pattern(Some(pattern.as_str())).into()
}

fn whole_number(least: i64, most: i64) -> RefOr<Schema> {
    ObjectBuilder::new().schema_type(Type::Integer).format(Some(SchemaFormat::KnownFormat(KnownFormat::Int32))).minimum(Some(least)).maximum(Some(most)).into()
}

fn fits(text: &str, pattern: &Regex, longest: usize) -> bool {
    (1..=longest).contains(&text.chars().count()) && pattern.is_match(text)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub(crate) struct DocumentName(String);

#[derive(Debug, thiserror::Error)]
#[error("the document name must be 1 to {LONGEST_NAME} characters without control characters")]
pub(crate) struct BadDocumentName;

impl TryFrom<String> for DocumentName {
    type Error = BadDocumentName;

    fn try_from(name: String) -> Result<Self, BadDocumentName> {
        if fits(&name, &WITHOUT_CONTROL, LONGEST_NAME) { Ok(Self(name)) } else { Err(BadDocumentName) }
    }
}

impl From<DocumentName> for String {
    fn from(name: DocumentName) -> Self {
        name.0
    }
}

impl PartialSchema for DocumentName {
    fn schema() -> RefOr<Schema> {
        text(&WITHOUT_CONTROL, LONGEST_NAME)
    }
}

impl ToSchema for DocumentName {}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize)]
#[serde(try_from = "String")]
pub(crate) struct PackedPath(String);

#[derive(Debug, thiserror::Error)]
#[error("a path in a ZIP is relative, of at most {LONGEST_PATH} characters, without control characters, backslashes or empty, '.' and '..' parts")]
pub(crate) struct BadPackedPath;

impl TryFrom<String> for PackedPath {
    type Error = BadPackedPath;

    fn try_from(path: String) -> Result<Self, BadPackedPath> {
        if fits(&path, &RELATIVE_PATH, LONGEST_PATH) { Ok(Self(path)) } else { Err(BadPackedPath) }
    }
}

impl From<PackedPath> for String {
    fn from(path: PackedPath) -> Self {
        path.0
    }
}

impl PartialSchema for PackedPath {
    fn schema() -> RefOr<Schema> {
        text(&RELATIVE_PATH, LONGEST_PATH)
    }
}

impl ToSchema for PackedPath {}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(try_from = "u32")]
pub(crate) struct LinkSeconds(u32);

#[derive(Debug, thiserror::Error)]
#[error("a link lives 1 to {LONGEST_SECONDS} seconds")]
pub(crate) struct BadLifetime;

impl LinkSeconds {
    pub(crate) const fn get(self) -> u32 {
        self.0
    }
}

impl TryFrom<u32> for LinkSeconds {
    type Error = BadLifetime;

    fn try_from(seconds: u32) -> Result<Self, BadLifetime> {
        if (1..=LONGEST_SECONDS).contains(&seconds) { Ok(Self(seconds)) } else { Err(BadLifetime) }
    }
}

impl PartialSchema for LinkSeconds {
    fn schema() -> RefOr<Schema> {
        whole_number(1, i64::from(LONGEST_SECONDS))
    }
}

impl ToSchema for LinkSeconds {}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(try_from = "i32")]
pub(crate) struct PageNumber(i32);

#[derive(Debug, thiserror::Error)]
#[error("pages are numbered from 1")]
pub(crate) struct BadPageNumber;

impl PageNumber {
    pub(crate) const fn row(self) -> i32 {
        self.0
    }

    pub(crate) const fn get(self) -> u32 {
        self.0.unsigned_abs()
    }
}

impl TryFrom<i32> for PageNumber {
    type Error = BadPageNumber;

    fn try_from(number: i32) -> Result<Self, BadPageNumber> {
        if number >= 1 { Ok(Self(number)) } else { Err(BadPageNumber) }
    }
}

impl PartialSchema for PageNumber {
    fn schema() -> RefOr<Schema> {
        whole_number(1, i64::from(i32::MAX))
    }
}

impl ToSchema for PageNumber {}

#[derive(Debug, thiserror::Error)]
#[error("at most {MOST_AT_ONCE} documents fit in one request")]
pub(crate) struct TooMany;

fn at_most<T: ToSchema>() -> RefOr<Schema> {
    ArrayBuilder::new().items(Ref::from_schema_name(T::name())).max_items(Some(MOST_AT_ONCE)).into()
}

fn with_items<T: ToSchema>(schemas: &mut Vec<(String, RefOr<Schema>)>) {
    schemas.push((T::name().into_owned(), T::schema()));
    T::schemas(schemas);
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(try_from = "Vec<DeclaredAs>")]
pub(crate) struct Declarations(Vec<DeclaredAs>);

impl TryFrom<Vec<DeclaredAs>> for Declarations {
    type Error = TooMany;

    fn try_from(declarations: Vec<DeclaredAs>) -> Result<Self, TooMany> {
        if declarations.len() > MOST_AT_ONCE { Err(TooMany) } else { Ok(Self(declarations)) }
    }
}

impl Declarations {
    pub(crate) fn each_once(&self) -> bool {
        let mut ids = HashSet::with_capacity(self.0.len());
        self.0.iter().all(|declared| ids.insert(declared.id))
    }
}

impl IntoIterator for Declarations {
    type Item = DeclaredAs;
    type IntoIter = std::vec::IntoIter<DeclaredAs>;

    fn into_iter(self) -> Self::IntoIter {
        self.0.into_iter()
    }
}

impl PartialSchema for Declarations {
    fn schema() -> RefOr<Schema> {
        at_most::<DeclaredAs>()
    }
}

impl ToSchema for Declarations {
    fn schemas(schemas: &mut Vec<(String, RefOr<Schema>)>) {
        with_items::<DeclaredAs>(schemas);
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(try_from = "Vec<DocumentId>")]
pub(crate) struct DocumentIds(Vec<DocumentId>);

impl TryFrom<Vec<DocumentId>> for DocumentIds {
    type Error = TooMany;

    fn try_from(ids: Vec<DocumentId>) -> Result<Self, TooMany> {
        if ids.len() > MOST_AT_ONCE { Err(TooMany) } else { Ok(Self(ids)) }
    }
}

impl AsRef<[DocumentId]> for DocumentIds {
    fn as_ref(&self) -> &[DocumentId] {
        &self.0
    }
}

impl PartialSchema for DocumentIds {
    fn schema() -> RefOr<Schema> {
        at_most::<DocumentId>()
    }
}

impl ToSchema for DocumentIds {
    fn schemas(schemas: &mut Vec<(String, RefOr<Schema>)>) {
        with_items::<DocumentId>(schemas);
    }
}

#[derive(Debug, Deserialize, IntoParams)]
pub(crate) struct FileAt {
    #[param(inline)]
    pub(crate) id: FileId,
}

#[derive(Debug, Deserialize, IntoParams)]
pub(crate) struct PageAt {
    #[param(inline)]
    pub(crate) id: FileId,
    #[param(inline)]
    pub(crate) number: PageNumber,
}

#[derive(Debug, Deserialize, IntoParams)]
pub(crate) struct DocumentAt {
    #[param(inline)]
    pub(crate) id: DocumentId,
}

#[derive(Debug, Deserialize, IntoParams)]
pub(crate) struct HomeAt {
    #[param(inline)]
    pub(crate) home: Home,
}

#[derive(Debug, Default, IntoParams)]
#[into_params(parameter_in = Header)]
pub(crate) struct RangeAsked {
    pub(crate) range: Option<String>,
}

impl<S: Send + Sync> FromRequestParts<S> for RangeAsked {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Infallible> {
        Ok(Self { range: parts.headers.get(RANGE).and_then(|asked| asked.to_str().ok()).map(str::to_owned) })
    }
}
