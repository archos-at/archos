use crate::domain::{Failure, File, Outcome, Waiting};
use crate::form::{FormError, Original};
use crate::work::Hands;
use bytes::Bytes;
use tracing::warn;

pub async fn pdf_form(hands: &Hands, file: &File) -> Result<Bytes, Outcome> {
    hands.forms.pdf(&hands.db, &hands.store, Original::from(file)).await.map_err(|error| match error {
        FormError::NoSuchForm => Outcome::Failed(Failure::Unsupported),
        FormError::Refused => Outcome::Failed(Failure::Unreadable),
        FormError::NoConverter(setting) => {
            warn!(file = %file.id.0, setting, "no converter is configured for this kind of file");
            Outcome::Failed(Failure::Unsupported)
        }
        FormError::Unreachable(_) => Outcome::Later(Waiting::ConverterUnreachable),
        FormError::Store(_) => Outcome::Later(Waiting::StoreUnreachable),
        FormError::Db(_) => Outcome::Later(Waiting::IndexUnreachable),
    })
}
