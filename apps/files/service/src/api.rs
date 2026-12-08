use crate::domain::{self, DocumentId, Failure, FileId, HomeUsage, Waiting, Wanted};
use crate::index::Facts;
use crate::understanding::Learned;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use utoipa::ToSchema;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    #[default]
    Normal,
    Bulk,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, ToSchema)]
pub struct Reading {
    #[serde(default)]
    pub priority: Priority,
    #[serde(default)]
    #[schema(value_type = Object)]
    pub facts: Facts,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Declared {
    pub file: FileId,
    pub scope: String,
    pub name: String,
    #[serde(default)]
    pub folder: String,
    pub wanted: Wanted,
    #[serde(default)]
    pub round: i32,
    #[serde(default)]
    pub reading: Reading,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub struct DeclaredAs {
    pub id: DocumentId,
    #[serde(flatten)]
    pub declared: Declared,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub struct DeclaredMany {
    pub documents: Vec<DeclaredAs>,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct Document {
    pub id: DocumentId,
    pub revision: i64,
    #[serde(flatten)]
    pub declared: Declared,
    #[serde(flatten)]
    pub state: State,
    pub searchable_passages: i32,
    #[serde(with = "time::serde::rfc3339")]
    pub changed: OffsetDateTime,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum State {
    Queued,
    Reading,
    Searchable {
        pages: i32,
        passages: i32,
        #[schema(value_type = Option<Object>)]
        learned: Option<Box<Learned>>,
    },
    Kept,
    Waiting {
        reason: Waiting,
        #[serde(with = "time::serde::rfc3339")]
        retry_at: OffsetDateTime,
    },
    Failed {
        reason: Failure,
    },
}

impl From<domain::Document> for Document {
    fn from(row: domain::Document) -> Self {
        let settled = row.done >= row.asked;
        let searchable_passages = row.passages_shown();
        let state = match (row.failed, row.waiting) {
            (Some(reason), _) => State::Failed { reason },
            (None, _) if settled && row.wanted == Wanted::Kept => State::Kept,
            (None, _) if settled => State::Searchable {
                pages: row.pages.unwrap_or(0),
                passages: row.passages.unwrap_or(0),
                learned: row.learned.map(|learned| Box::new(learned.0)),
            },
            (None, _) if row.active => State::Reading,
            (None, Some(reason)) => State::Waiting { reason, retry_at: row.due },
            (None, None) => State::Queued,
        };
        let declared = Declared {
            file: row.file,
            scope: row.scope.as_str().to_owned(),
            name: row.name,
            folder: row.folder,
            wanted: row.wanted,
            round: row.round,
            reading: row.reading.0,
        };
        Self { id: row.id, revision: row.revision, declared, state, searchable_passages, changed: row.changed }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
pub struct StatesWanted {
    pub documents: Vec<DocumentId>,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct Changed {
    pub documents: Vec<Document>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Usage {
    pub bytes: i64,
    pub homes: Vec<HomeUsage>,
}
