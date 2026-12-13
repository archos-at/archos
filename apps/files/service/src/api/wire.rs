use super::values::{Declarations, DocumentIds, DocumentName, LinkSeconds, PackedPath};
use crate::domain::{self, DocumentId, Failure, File, FileId, Home, HomeUsage, PageText, Scope, Waiting, Wanted};
use crate::outside::index::Facts;
use crate::read::understanding::{Learned, Progress};
use reader::{Rect, Words};
use screening::{Policy, Verdict};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Priority {
    #[default]
    Normal,
    Bulk,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(tag = "check", rename_all = "snake_case")]
pub(crate) enum Screening {
    Off,
    Released { sha256: String },
    Policy(Policy),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Reading {
    #[serde(default)]
    pub(crate) priority: Priority,
    #[serde(default)]
    pub(crate) facts: Facts,
    pub(crate) screening: Screening,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Declared {
    pub(crate) file: FileId,
    pub(crate) scope: Scope,
    pub(crate) name: DocumentName,
    #[serde(default)]
    pub(crate) folder: String,
    pub(crate) wanted: Wanted,
    #[serde(default)]
    pub(crate) round: i32,
    pub(crate) reading: Reading,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(tag = "check", rename_all = "snake_case")]
pub(crate) enum ScreeningTold {
    Off,
    Released,
    Policy,
}

impl From<&Screening> for ScreeningTold {
    fn from(screening: &Screening) -> Self {
        match screening {
            Screening::Off => Self::Off,
            Screening::Released { .. } => Self::Released,
            Screening::Policy(_) => Self::Policy,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub(crate) struct ReadingTold {
    pub(crate) priority: Priority,
    pub(crate) facts: Facts,
    pub(crate) screening: ScreeningTold,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub(crate) struct DeclaredTold {
    pub(crate) file: FileId,
    pub(crate) scope: String,
    pub(crate) name: String,
    pub(crate) folder: String,
    pub(crate) wanted: Wanted,
    pub(crate) round: i32,
    pub(crate) reading: ReadingTold,
}

impl DeclaredTold {
    pub(crate) fn of(file: FileId, scope: &domain::Scope, name: String, folder: String, wanted: Wanted, round: i32, reading: Reading) -> Self {
        let reading = ReadingTold { priority: reading.priority, facts: reading.facts, screening: ScreeningTold::from(&reading.screening) };
        Self { file, scope: scope.as_str().to_owned(), name, folder, wanted, round, reading }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub(crate) struct DeclaredAs {
    pub(crate) id: DocumentId,
    #[serde(flatten)]
    pub(crate) declared: Declared,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub(crate) struct DeclaredMany {
    pub(crate) documents: Declarations,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub(crate) struct Document {
    pub(crate) id: DocumentId,
    pub(crate) revision: i64,
    #[serde(flatten)]
    pub(crate) declared: DeclaredTold,
    #[serde(flatten)]
    pub(crate) state: State,
    pub(crate) searchable_passages: i32,
    pub(crate) progress: Option<Progress>,
    #[serde(with = "time::serde::rfc3339")]
    pub(crate) changed: OffsetDateTime,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[sqlx(type_name = "text", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub(crate) enum Screened {
    Clean,
    Partial,
    Unchecked,
    Released,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(tag = "state", rename_all = "snake_case")]
pub(crate) enum State {
    Queued,
    Reading,
    Searchable {
        pages: i32,
        passages: i32,
        screened: Screened,
        learned: Option<Box<Learned>>,
    },
    Kept,
    Held {
        verdict: Verdict,
    },
    Waiting {
        reason: Waiting,
        #[serde(with = "time::serde::rfc3339")]
        retry_at: OffsetDateTime,
    },
    Failed {
        reason: Failure,
        read_again: bool,
    },
    Forgotten,
}

impl From<domain::Document> for Document {
    fn from(row: domain::Document) -> Self {
        let settled = row.done >= row.asked;
        let searchable_passages = row.passages_shown();
        let progress = row.progress.filter(|_| !settled).map(|progress| progress.0);
        let state = match (row.failed, row.held, row.waiting) {
            (Some(reason), _, _) => State::Failed { reason, read_again: reason.read_again() },
            (None, Some(verdict), _) => State::Held { verdict: verdict.0 },
            (None, None, _) if settled && row.wanted == Wanted::Kept => State::Kept,
            (None, None, _) if settled => State::Searchable {
                pages: row.pages.unwrap_or(0),
                passages: row.passages.unwrap_or(0),
                screened: row.screened.unwrap_or(Screened::Unchecked),
                learned: row.learned.map(|learned| Box::new(learned.0)),
            },
            (None, None, _) if row.active => State::Reading,
            (None, None, Some(reason)) => State::Waiting { reason, retry_at: row.due },
            (None, None, None) => State::Queued,
        };
        let declared = DeclaredTold::of(row.file, &row.scope, row.name, row.folder, row.wanted, row.round, row.reading.0);
        Self { id: row.id, revision: row.revision, declared, state, searchable_passages, progress, changed: row.changed }
    }
}

impl From<domain::Forgotten> for Document {
    fn from(row: domain::Forgotten) -> Self {
        let declared = DeclaredTold::of(row.file, &row.scope, row.name, row.folder, row.wanted, row.round, row.reading.0);
        Self { id: row.id, revision: row.revision, declared, state: State::Forgotten, searchable_passages: 0, progress: None, changed: row.changed }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub(crate) struct StatesWanted {
    pub(crate) documents: DocumentIds,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub(crate) struct Changed {
    pub(crate) documents: Vec<Document>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ToSchema)]
#[schema(
    description = "What a listener answers to a Changed push: the documents it could not take now. Every other document counts as heard; a refused one is told again later, on its own, without holding back the rest."
)]
pub(crate) struct Heard {
    #[serde(default)]
    pub(crate) refused: Vec<DocumentId>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub(crate) struct Usage {
    pub(crate) bytes: i64,
    pub(crate) homes: Vec<HomeUsage>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Form {
    #[default]
    Original,
    Pdf,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub(crate) struct Upload {
    #[param(inline)]
    pub(crate) home: Home,
    pub(crate) limit: Option<i64>,
    pub(crate) from: Option<Uuid>,
    pub(crate) adopt: Option<String>,
    pub(crate) adopt_bucket: Option<String>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub(crate) struct OldObject {
    pub(crate) key: String,
    pub(crate) bucket: Option<String>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub(crate) struct InForm {
    #[serde(default)]
    #[param(inline)]
    pub(crate) form: Form,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub(crate) struct PagesWanted {
    pub(crate) from: Option<i32>,
    pub(crate) limit: Option<i32>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub(crate) struct Pages {
    pub(crate) count: Option<i32>,
    pub(crate) pages: Vec<PageText>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub(crate) struct PictureWanted {
    pub(crate) long_side: Option<u32>,
}

#[derive(Debug, Clone, Copy, Default, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub(crate) struct Part {
    pub(crate) x: Option<f32>,
    pub(crate) y: Option<f32>,
    pub(crate) width: Option<f32>,
    pub(crate) height: Option<f32>,
}

#[derive(Debug, thiserror::Error)]
#[error("a part is x, y, width and height together, as shares of the shown page from its top left, within the page and wider and taller than nothing")]
pub(crate) struct BadPart;

impl Part {
    pub(crate) fn shares(self) -> Result<Option<Rect>, BadPart> {
        match (self.x, self.y, self.width, self.height) {
            (None, None, None, None) => Ok(None),
            (Some(x), Some(y), Some(width), Some(height)) => Rect::shares(x, y, width, height).map(Some).ok_or(BadPart),
            _ => Err(BadPart),
        }
    }
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub(crate) struct PageWord {
    pub(crate) text: String,
    pub(crate) x: f32,
    pub(crate) y: f32,
    pub(crate) size: f32,
    pub(crate) turn: i16,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub(crate) struct PageWords {
    pub(crate) width: f32,
    pub(crate) height: f32,
    pub(crate) unit: f32,
    pub(crate) printed: u32,
    pub(crate) widened: bool,
    pub(crate) words: Vec<PageWord>,
}

impl From<Words> for PageWords {
    fn from(read: Words) -> Self {
        let words = read.words.into_iter().map(|word| PageWord { text: word.text, x: word.x, y: word.y, size: word.size, turn: word.turn }).collect();
        Self { width: read.width, height: read.height, unit: read.unit, printed: read.printed, widened: read.widened, words }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub(crate) struct LinkWanted {
    #[serde(default)]
    pub(crate) form: Form,
    pub(crate) name: String,
    #[serde(default)]
    pub(crate) inline: bool,
    pub(crate) seconds: LinkSeconds,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub(crate) struct Link {
    pub(crate) url: String,
    #[serde(with = "time::serde::rfc3339")]
    pub(crate) expires: OffsetDateTime,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub(crate) struct PdfWanted {
    pub(crate) name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub(crate) struct Packed {
    pub(crate) file: FileId,
    pub(crate) path: PackedPath,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub(crate) struct ZipWanted {
    pub(crate) entries: Vec<Packed>,
    #[serde(default)]
    pub(crate) directories: Vec<PackedPath>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum RefusalCode {
    NotAllowed,
    BadRequest,
    NoSuchFile,
    NoSuchDocument,
    NoSuchForm,
    AlreadyStored,
    IdInUse,
    OverLimit,
    TooLarge,
    UploadBrokeOff,
    Unavailable,
    Internal,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub(crate) struct Refused {
    pub(crate) error: RefusalCode,
    pub(crate) message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) file: Option<Box<File>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) used: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) limit: Option<i64>,
}
