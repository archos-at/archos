use crate::domain::{Document, Failure, File, Outcome, Waiting};
use crate::outside::index::IndexError;
use crate::outside::provider::AskError;
use crate::read::form::FormError;
use crate::storage::db::DbError;
use memory::Stopped;
use tracing::{error, warn};

pub(super) fn joined<T>(document: &Document, ended: Result<T, tokio::task::JoinError>) -> Result<T, Outcome> {
    ended.map_err(|error| {
        error!(document = %document.id.0, %error, "a part of the read stopped before it finished, and the read fails");
        if error.is_panic() { Outcome::Failed(Failure::Crashed) } else { Outcome::Released { attempt_spent: false } }
    })
}

pub(super) fn admitted<T>(document: &Document, ended: Result<T, Stopped>) -> Result<T, Outcome> {
    match ended {
        Ok(done) => Ok(done),
        Err(Stopped::Failed(error)) => joined(document, Err(error)),
        Err(Stopped::Closed) => Err(Outcome::Released { attempt_spent: false }),
    }
}

pub(super) fn embed_trouble(document: &Document, error: AskError) -> Outcome {
    warn!(document = %document.id.0, %error, "passages could not be embedded");
    waiting_for(&error).map_or(Outcome::Failed(Failure::Refused), Outcome::Later)
}

fn waiting_for(error: &AskError) -> Option<Waiting> {
    match error {
        AskError::Busy(_) | AskError::Unreachable(_) => Some(Waiting::ProviderBusy),
        AskError::RefusedPayment(_) => Some(Waiting::ProviderRefusedPayment),
        AskError::AllowanceSpent => Some(Waiting::AllowanceSpent),
        AskError::Rejected { .. } | AskError::Unusable(_) => None,
    }
}

pub(super) fn later(document: &Document, error: &AskError) -> Outcome {
    warn!(document = %document.id.0, %error, "the model provider cannot be asked now");
    Outcome::Later(waiting_for(error).unwrap_or(Waiting::ProviderBusy))
}

pub(super) fn database_trouble(document: &Document, error: &DbError) -> Outcome {
    if error.is_defect() {
        error!(document = %document.id.0, %error, "the database refused what the read keeps or fetches, and the read fails");
    } else {
        warn!(document = %document.id.0, %error, "what was read could not be kept or fetched");
    }
    after_database(error)
}

fn after_database(error: &DbError) -> Outcome {
    match error {
        DbError::Busy(_) => Outcome::Released { attempt_spent: false },
        DbError::Unreachable(_) => Outcome::Later(Waiting::DatabaseUnreachable),
        DbError::Defect(_) | DbError::Migration(_) => Outcome::Failed(Failure::Crashed),
    }
}

pub(super) fn form_trouble(file: &File, error: FormError) -> Outcome {
    match error {
        FormError::NoSuchForm => Outcome::Failed(Failure::Unsupported),
        FormError::Refused => Outcome::Failed(Failure::Unreadable),
        FormError::NoConverter(setting) => {
            warn!(file = %file.id.0, setting, "no converter is configured for this kind of file");
            Outcome::Failed(Failure::Unsupported)
        }
        FormError::Unreachable(_) => Outcome::Later(Waiting::ConverterUnreachable),
        FormError::Store(_) => Outcome::Later(Waiting::StoreUnreachable),
        FormError::Db(error) => {
            warn!(file = %file.id.0, %error, "the PDF form could not be made or found");
            after_database(&error)
        }
    }
}

pub(super) fn index_trouble(document: &Document, error: &IndexError) -> Outcome {
    warn!(document = %document.id.0, %error, "the index did not take the change");
    match error {
        IndexError::Unreachable(_) => Outcome::Later(Waiting::IndexUnreachable),
        IndexError::Refused(_) | IndexError::Different { .. } | IndexError::Uneven { .. } => Outcome::Failed(Failure::Refused),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{Digest, FileId, Home};
    use time::OffsetDateTime;
    use uuid::Uuid;

    #[test]
    fn a_database_that_does_not_answer_is_named_as_the_reason_to_wait() -> Result<(), crate::domain::BadName> {
        let file = File {
            id: FileId(Uuid::new_v4()),
            home: Home::parse("project:one")?,
            media: "application/msword".to_owned(),
            size: 4,
            sha256: Digest(vec![0; 32]),
            key: "org_one/plan".to_owned(),
            pages: None,
            created: OffsetDateTime::UNIX_EPOCH,
        };
        let unreachable = std::io::Error::from(std::io::ErrorKind::ConnectionRefused);
        assert_eq!(form_trouble(&file, FormError::Db(DbError::from(sqlx::Error::Io(unreachable)))), Outcome::Later(Waiting::DatabaseUnreachable));
        Ok(())
    }

    #[test]
    fn a_full_pool_gives_the_read_back_and_a_row_that_cannot_be_decoded_fails_it() {
        assert_eq!(after_database(&DbError::from(sqlx::Error::PoolTimedOut)), Outcome::Released { attempt_spent: false });
        let undecodable = DbError::from(sqlx::Error::ColumnDecode { index: "learned".to_owned(), source: "not a coverage".into() });
        assert_eq!(after_database(&undecodable), Outcome::Failed(Failure::Crashed));
        assert_eq!(after_database(&DbError::from(sqlx::Error::RowNotFound)), Outcome::Failed(Failure::Crashed));
    }
}
