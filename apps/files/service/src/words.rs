use crate::form::Original;
use crate::picture::{self, DRAWN_WITHIN, Drawing, PictureError};
use crate::understanding::DRAWING_AT_ONCE;
use reader::{PageError, Rect, Words};
use std::sync::Arc;

pub async fn page(drawing: Drawing<'_>, original: Original<'_>, number: u32, part: Option<Rect>) -> Result<Words, PictureError> {
    let pdf = picture::pdf(drawing, original).await?;
    let turn = Arc::clone(&DRAWING_AT_ONCE).acquire_owned().await.map_err(|_| PictureError::Undrawable)?;
    let reading = tokio::task::spawn_blocking(move || {
        let read = pdf.words(number, part).map_err(|error| match error {
            PageError::OutOfRange(_) => PictureError::NoSuchPage(number),
            PageError::Unreadable { .. } | PageError::TooLarge(_) | PageError::TooMuchContent(_) => PictureError::Undrawable,
        });
        drop(turn);
        read
    });
    picture::finished(reading, DRAWN_WITHIN).await
}
