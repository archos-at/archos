use super::values::{Declarations, DocumentIds, DocumentName, LinkSeconds, PackedPath};
use crate::domain::{self, DocumentId, Failure, File, FileId, Home, HomeUsage, PageText, Scope, Waiting, Wanted};
use crate::outside::index::Facts;
use crate::read::understanding::{Learned, Progress};
use reader::{Rect, Words};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    #[default]
    Normal,
    Bulk,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Detector {
    Iban,
    AtSvnr,
    CreditCard,
    DeSvnr,
    DeTaxId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Policy {
    pub content_terms: Vec<String>,
    pub detectors: Vec<Detector>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(tag = "check", rename_all = "snake_case")]
pub enum Screening {
    Off,
    Released { sha256: String },
    Policy(Policy),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Reading {
    #[serde(default)]
    pub priority: Priority,
    #[serde(default)]
    pub facts: Facts,
    pub screening: Screening,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Declared {
    pub file: FileId,
    pub scope: Scope,
    pub name: DocumentName,
    #[serde(default)]
    pub folder: String,
    pub wanted: Wanted,
    #[serde(default)]
    pub round: i32,
    pub reading: Reading,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(tag = "check", rename_all = "snake_case")]
pub enum ScreeningTold {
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
pub struct ReadingTold {
    pub priority: Priority,
    pub facts: Facts,
    pub screening: ScreeningTold,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct DeclaredTold {
    pub file: FileId,
    pub scope: String,
    pub name: String,
    pub folder: String,
    pub wanted: Wanted,
    pub round: i32,
    pub reading: ReadingTold,
}

impl DeclaredTold {
    pub fn of(file: FileId, scope: &domain::Scope, name: String, folder: String, wanted: Wanted, round: i32, reading: Reading) -> Self {
        let reading = ReadingTold { priority: reading.priority, facts: reading.facts, screening: ScreeningTold::from(&reading.screening) };
        Self { file, scope: scope.as_str().to_owned(), name, folder, wanted, round, reading }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub struct DeclaredAs {
    pub id: DocumentId,
    #[serde(flatten)]
    pub declared: Declared,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub struct DeclaredMany {
    pub documents: Declarations,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct Document {
    pub id: DocumentId,
    pub revision: i64,
    #[serde(flatten)]
    pub declared: DeclaredTold,
    #[serde(flatten)]
    pub state: State,
    pub searchable_passages: i32,
    pub progress: Option<Progress>,
    #[serde(with = "time::serde::rfc3339")]
    pub changed: OffsetDateTime,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[sqlx(type_name = "text", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum Screened {
    Clean,
    Partial,
    Unchecked,
    Released,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Found {
    Term,
    Iban,
    AtSvnr,
    CreditCard,
    DeSvnr,
    DeTaxId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Reason {
    pub kind: Found,
    pub term: Option<String>,
    pub count: u32,
    pub pages: Vec<u32>,
    pub pages_truncated: bool,
    pub sample: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Checked {
    Full,
    Partial,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Verdict {
    pub sha256: String,
    pub reasons: Vec<Reason>,
    pub checked: Checked,
    pub omitted: u32,
    pub after_transcription: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum State {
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
pub struct StatesWanted {
    pub documents: DocumentIds,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct Changed {
    pub documents: Vec<Document>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ToSchema)]
#[schema(
    description = "What a listener answers to a Changed push: the documents it could not take now. Every other document counts as heard; a refused one is told again later, on its own, without holding back the rest."
)]
pub struct Heard {
    #[serde(default)]
    pub refused: Vec<DocumentId>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Usage {
    pub bytes: i64,
    pub homes: Vec<HomeUsage>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Form {
    #[default]
    Original,
    Pdf,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct Upload {
    #[param(inline)]
    pub home: Home,
    pub limit: Option<i64>,
    pub from: Option<Uuid>,
    pub adopt: Option<String>,
    pub adopt_bucket: Option<String>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct OldObject {
    pub key: String,
    pub bucket: Option<String>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct InForm {
    #[serde(default)]
    #[param(inline)]
    pub form: Form,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct PagesWanted {
    pub from: Option<i32>,
    pub limit: Option<i32>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Pages {
    pub count: Option<i32>,
    pub pages: Vec<PageText>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct PictureWanted {
    pub long_side: Option<u32>,
}

#[derive(Debug, Clone, Copy, Default, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct Part {
    pub x: Option<f32>,
    pub y: Option<f32>,
    pub width: Option<f32>,
    pub height: Option<f32>,
}

#[derive(Debug, thiserror::Error)]
#[error("a part is x, y, width and height together, as shares of the shown page from its top left, within the page and wider and taller than nothing")]
pub struct BadPart;

impl Part {
    pub fn shares(self) -> Result<Option<Rect>, BadPart> {
        match (self.x, self.y, self.width, self.height) {
            (None, None, None, None) => Ok(None),
            (Some(x), Some(y), Some(width), Some(height)) => Rect::shares(x, y, width, height).map(Some).ok_or(BadPart),
            _ => Err(BadPart),
        }
    }
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct PageWord {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub size: f32,
    pub turn: i16,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct PageWords {
    pub width: f32,
    pub height: f32,
    pub unit: f32,
    pub printed: u32,
    pub widened: bool,
    pub words: Vec<PageWord>,
}

impl From<Words> for PageWords {
    fn from(read: Words) -> Self {
        let words = read.words.into_iter().map(|word| PageWord { text: word.text, x: word.x, y: word.y, size: word.size, turn: word.turn }).collect();
        Self { width: read.width, height: read.height, unit: read.unit, printed: read.printed, widened: read.widened, words }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub struct LinkWanted {
    #[serde(default)]
    pub form: Form,
    pub name: String,
    #[serde(default)]
    pub inline: bool,
    pub seconds: LinkSeconds,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct Link {
    pub url: String,
    #[serde(with = "time::serde::rfc3339")]
    pub expires: OffsetDateTime,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct PdfWanted {
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub struct Packed {
    pub file: FileId,
    pub path: PackedPath,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub struct ZipWanted {
    pub entries: Vec<Packed>,
    #[serde(default)]
    pub directories: Vec<PackedPath>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RefusalCode {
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
pub struct Refused {
    pub error: RefusalCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<Box<File>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub used: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<i64>,
}
