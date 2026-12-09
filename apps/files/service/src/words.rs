use crate::db::Db;
use crate::form::{FormError, Forms, Kind, Original};
use crate::picture::PictureError;
use crate::store::Store;
use crate::understanding::DRAWING_AT_ONCE;
use reader::{PageError, Pdf, Rect, Words};
use std::sync::Arc;

pub async fn page(forms: &Forms, db: &Db, store: &Store, original: Original<'_>, number: u32, part: Option<Rect>) -> Result<Words, PictureError> {
    let pdf = match forms.kind(db, original).await? {
        Kind::Pdf | Kind::Office(_) | Kind::Drawing => forms.pdf(db, store, original).await?,
        Kind::Picture | Kind::Other => return Err(FormError::NoSuchForm.into()),
    };
    let turn = Arc::clone(&DRAWING_AT_ONCE).acquire_owned().await.map_err(|_| PictureError::Undrawable)?;
    let reading = tokio::task::spawn_blocking(move || {
        let read = Pdf::open(pdf.to_vec()).map_err(|_| PictureError::Undrawable)?.words(number, part).map_err(|error| match error {
            PageError::OutOfRange(_) => PictureError::NoSuchPage(number),
            PageError::Unreadable { .. } | PageError::TooLarge(_) => PictureError::Undrawable,
        });
        drop(turn);
        read
    });
    reading.await.map_err(|_| PictureError::Undrawable)?
}
