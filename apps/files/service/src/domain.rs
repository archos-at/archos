use crate::api::wire::{Reading, Screened, Screening};
use crate::read::understanding::{Learned, PageRead, Progress};
use lazy_regex::{Lazy, Regex, lazy_regex};
use screening::Verdict;
use serde::{Deserialize, Serialize, Serializer};
use sqlx::types::Json;
use time::OffsetDateTime;
use utoipa::openapi::RefOr;
use utoipa::openapi::schema::{ObjectBuilder, Schema, Type};
use utoipa::{PartialSchema, ToSchema};
use uuid::Uuid;

pub(crate) const WAITING_AT_MOST: time::Duration = time::Duration::days(1);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[sqlx(transparent)]
#[serde(transparent)]
pub(crate) struct FileId(pub Uuid);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[sqlx(transparent)]
#[serde(transparent)]
pub(crate) struct DocumentId(pub Uuid);

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, sqlx::Type)]
#[sqlx(transparent)]
pub(crate) struct Cut(pub(crate) i32);

impl Cut {
    pub(crate) fn current() -> Self {
        Self(i32::from(passages::CUT_VERSION))
    }

    fn has_the_current_header(self) -> bool {
        (Self(i32::from(passages::HEADER_SINCE_CUT))..=Self::current()).contains(&self)
    }
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[error("{what} must be 1 to 200 letters, digits, '_', '-', '.' or ':'")]
pub struct BadName {
    what: &'static str,
}

static PLAIN_NAME: Lazy<Regex> = lazy_regex!("^[A-Za-z0-9_.:-]{1,200}$");

fn named(what: &'static str, text: &str) -> Result<String, BadName> {
    if PLAIN_NAME.is_match(text) { Ok(text.to_owned()) } else { Err(BadName { what }) }
}

macro_rules! name {
    ($vis:vis $name:ident, $what:literal) => {
        #[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, sqlx::Type)]
        #[sqlx(transparent)]
        #[serde(try_from = "String", into = "String")]
        $vis struct $name(String);

        impl $name {
            $vis fn parse(text: &str) -> Result<Self, BadName> {
                named($what, text).map(Self)
            }
        }

        impl TryFrom<String> for $name {
            type Error = BadName;

            fn try_from(text: String) -> Result<Self, BadName> {
                Self::parse(&text)
            }
        }

        impl From<$name> for String {
            fn from(name: $name) -> Self {
                name.0
            }
        }

        impl PartialSchema for $name {
            fn schema() -> RefOr<Schema> {
                ObjectBuilder::new().schema_type(Type::String).pattern(Some(PLAIN_NAME.as_str())).into()
            }
        }

        impl ToSchema for $name {}
    };
}

name!(pub Org, "organisation");
name!(pub(crate) Home, "home");
name!(pub(crate) Scope, "scope");

impl Org {
    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }
}

impl Scope {
    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Debug, Clone, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub(crate) struct Digest(pub Vec<u8>);

impl Serialize for Digest {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&hex::encode(&self.0))
    }
}

impl AsRef<[u8]> for Digest {
    fn as_ref(&self) -> &[u8] {
        &self.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[sqlx(type_name = "text", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub(crate) enum Wanted {
    Searchable,
    Kept,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, sqlx::Type, ToSchema, strum::EnumIter, strum::IntoStaticStr)]
#[sqlx(type_name = "text", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
#[strum(serialize_all = "snake_case")]
pub(crate) enum Waiting {
    StoreUnreachable,
    IndexUnreachable,
    ProviderBusy,
    ProviderRefusedPayment,
    ConverterUnreachable,
    DatabaseUnreachable,
    KeyUnreachable,
    AllowanceSpent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, sqlx::Type, ToSchema)]
#[sqlx(type_name = "text", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub(crate) enum Failure {
    Encrypted,
    Unreadable,
    Unsupported,
    BytesMissing,
    Refused,
    Crashed,
    GaveUp,
}

impl Failure {
    pub(crate) fn read_again(self) -> bool {
        match self {
            Self::Encrypted | Self::Unreadable | Self::Unsupported => false,
            Self::BytesMissing | Self::Refused | Self::Crashed | Self::GaveUp => true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, strum::EnumString, strum::VariantNames)]
#[strum(serialize_all = "snake_case")]
pub(crate) enum Claims {
    #[default]
    All,
    Interactive,
    Bulk,
}

impl Claims {
    #[must_use]
    pub(crate) fn only_bulk(self) -> Option<bool> {
        match self {
            Self::All => None,
            Self::Interactive => Some(false),
            Self::Bulk => Some(true),
        }
    }
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct File {
    pub(crate) id: FileId,
    pub(crate) home: Home,
    pub(crate) media: String,
    pub(crate) size: i64,
    #[schema(value_type = String)]
    pub(crate) sha256: Digest,
    #[serde(skip)]
    pub(crate) key: String,
    pub(crate) pages: Option<i32>,
    #[serde(with = "time::serde::rfc3339")]
    pub(crate) created: OffsetDateTime,
}

#[derive(Debug, Clone)]
pub(crate) struct Admission {
    pub(crate) id: FileId,
    pub(crate) org: Org,
    pub(crate) home: Home,
    pub(crate) media: String,
    pub(crate) size: i64,
    pub(crate) sha256: Digest,
    pub(crate) key: String,
    pub(crate) limit: Option<i64>,
}

#[derive(Debug)]
pub(crate) enum Admitted {
    New(File),
    IdTaken,
    OverLimit { used: i64 },
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub(crate) struct Document {
    pub(crate) id: DocumentId,
    pub(crate) org: Org,
    pub(crate) file: FileId,
    pub(crate) scope: Scope,
    pub(crate) name: String,
    pub(crate) folder: String,
    pub(crate) wanted: Wanted,
    pub(crate) round: i32,
    pub(crate) reading: Json<Reading>,
    pub(crate) gone: bool,
    pub(crate) asked: i64,
    pub(crate) done: i64,
    pub(crate) shown: Option<Scope>,
    pub(crate) shown_file: Option<FileId>,
    pub(crate) shown_round: Option<i32>,
    pub(crate) shown_label: Option<String>,
    pub(crate) shown_cut: Option<Cut>,
    pub(crate) pages: Option<i32>,
    pub(crate) passages: Option<i32>,
    pub(crate) learned: Option<Json<Learned>>,
    pub(crate) progress: Option<Json<Progress>>,
    pub(crate) claim: i64,
    pub(crate) attempts: i16,
    pub(crate) due: OffsetDateTime,
    pub(crate) active: bool,
    pub(crate) waiting: Option<Waiting>,
    pub(crate) waiting_since: Option<OffsetDateTime>,
    pub(crate) failed: Option<Failure>,
    pub(crate) held: Option<Json<Verdict>>,
    pub(crate) screened: Option<Screened>,
    pub(crate) screened_with: Option<Json<Screening>>,
    pub(crate) revision: i64,
    pub(crate) changed: OffsetDateTime,
    pub(crate) media: String,
    pub(crate) size: i64,
    pub(crate) sha256: Digest,
    pub(crate) key: String,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub(crate) struct Forgotten {
    pub(crate) id: DocumentId,
    pub(crate) org: Org,
    pub(crate) file: FileId,
    pub(crate) scope: Scope,
    pub(crate) name: String,
    pub(crate) folder: String,
    pub(crate) wanted: Wanted,
    pub(crate) round: i32,
    pub(crate) reading: Json<Reading>,
    pub(crate) revision: i64,
    pub(crate) changed: OffsetDateTime,
}

impl Document {
    pub(crate) fn searchable(&self) -> bool {
        !self.gone && self.wanted == Wanted::Searchable
    }

    pub(crate) fn shows_these_bytes(&self) -> bool {
        self.shown.as_ref() == Some(&self.scope) && self.shown_file == Some(self.file) && self.shown_round == Some(self.round)
    }

    pub(crate) fn shows_this_file(&self) -> bool {
        self.shown.as_ref() == Some(&self.scope) && self.shown_file == Some(self.file)
    }

    pub(crate) fn fully_read(&self) -> bool {
        self.shows_these_bytes() && self.learned.is_some()
    }

    pub(crate) fn label(&self) -> String {
        format!("{}\u{1f}{}", self.name, self.reading.0.facts.doc_class.as_deref().unwrap_or_default())
    }

    pub(crate) fn shows_this_cut(&self) -> bool {
        self.shows_this_label() && self.shown_cut == Some(Cut::current())
    }

    pub(crate) fn shows_vectors_worth_keeping(&self) -> bool {
        self.shows_this_file() && self.shows_this_label() && self.shown_cut.is_some_and(Cut::has_the_current_header)
    }

    fn shows_this_label(&self) -> bool {
        self.shown_label.as_deref() == Some(self.label().as_str())
    }

    pub(crate) fn read_before(&self) -> bool {
        self.learned.is_some() && self.shown_file == Some(self.file) && self.shown_round == Some(self.round)
    }

    pub(crate) fn waited_too_long(&self) -> bool {
        self.waiting_since.is_some_and(|since| OffsetDateTime::now_utc() - since > WAITING_AT_MOST)
    }

    pub(crate) fn passages_shown(&self) -> i32 {
        self.shown.as_ref().and(self.passages).unwrap_or(0)
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Declaration {
    pub(crate) id: DocumentId,
    pub(crate) file: FileId,
    pub(crate) scope: Scope,
    pub(crate) name: String,
    pub(crate) folder: String,
    pub(crate) wanted: Wanted,
    pub(crate) round: i32,
    pub(crate) reading: Reading,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NotDeclared {
    NoSuchFile,
    IdTaken,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Outcome {
    Searchable { pages: i32, passages: i32, screened: Screened, learned: Box<Learned> },
    Placed,
    Kept,
    Dropped,
    Later(Waiting),
    Failed(Failure),
    Held(Verdict),
    Released { attempt_spent: bool },
}

impl Outcome {
    pub(crate) fn name(&self) -> &'static str {
        match self {
            Self::Searchable { .. } => "searchable",
            Self::Placed => "placed",
            Self::Kept => "kept",
            Self::Dropped => "dropped",
            Self::Later(_) => "waiting",
            Self::Failed(_) => "failed",
            Self::Held(_) => "held",
            Self::Released { .. } => "released",
        }
    }
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct PageText {
    pub(crate) number: i32,
    pub(crate) width: f32,
    pub(crate) height: f32,
    pub(crate) text: String,
    #[schema(value_type = Option<PageRead>)]
    pub(crate) read: Option<Json<PageRead>>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct HomeUsage {
    pub(crate) home: Home,
    pub(crate) files: i64,
    pub(crate) bytes: i64,
}

#[cfg(test)]
mod tests {
    use super::Cut;

    #[test]
    fn vectors_are_kept_only_from_cuts_that_embedded_under_the_same_header() {
        let (since, now) = (i32::from(passages::HEADER_SINCE_CUT), i32::from(passages::CUT_VERSION));
        assert!(Cut(since).has_the_current_header() && Cut(now).has_the_current_header());
        assert!(!Cut(since - 1).has_the_current_header() && !Cut(now + 1).has_the_current_header());
    }
}
