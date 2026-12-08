use crate::db::Db;
use crate::form::{FormError, Forms, Kind, Original};
use crate::store::{Store, StoreError};
use crate::understanding::DRAWING_AT_ONCE;
use bytes::Bytes;
use reader::{PageError, Pdf, Raster};
use std::sync::Arc;

pub const THUMBNAIL_LONG_SIDE: u32 = 400;
pub const DEFAULT_LONG_SIDE: u32 = 1600;
pub const SHORTEST_SIDE: u32 = 16;
pub const LONGEST_SIDE: u32 = 4000;
const THUMBNAIL_QUALITY: u8 = 80;
const PICTURE_QUALITY: u8 = 85;

#[derive(Debug, thiserror::Error)]
pub enum PictureError {
    #[error(transparent)]
    Form(#[from] FormError),
    #[error("this file has no page {0}")]
    NoSuchPage(u32),
    #[error("this page cannot be drawn")]
    Undrawable,
}

impl From<StoreError> for PictureError {
    fn from(error: StoreError) -> Self {
        Self::Form(error.into())
    }
}

pub fn thumbnail_key(original: &str) -> String {
    format!("{original}.thumb.jpg")
}

pub async fn thumbnail(forms: &Forms, db: &Db, store: &Store, original: Original<'_>) -> Result<Bytes, PictureError> {
    let key = thumbnail_key(original.key);
    match store.bytes(&key).await {
        Ok(kept) => return Ok(kept),
        Err(StoreError::Objects(object_store::Error::NotFound { .. })) => {}
        Err(other) => return Err(other.into()),
    }
    let drawn = drawn(forms, db, store, original, 1, THUMBNAIL_LONG_SIDE, THUMBNAIL_QUALITY).await?;
    store.put(&key, drawn.to_vec()).await?;
    if !db.still_stored(original.id).await.map_err(FormError::from)? {
        store.discard(&key).await?;
    }
    Ok(drawn)
}

pub async fn page(forms: &Forms, db: &Db, store: &Store, original: Original<'_>, number: u32, long_side: Option<u32>) -> Result<Bytes, PictureError> {
    let long_side = long_side.unwrap_or(DEFAULT_LONG_SIDE).clamp(SHORTEST_SIDE, LONGEST_SIDE);
    drawn(forms, db, store, original, number, long_side, PICTURE_QUALITY).await
}

enum Source {
    Pdf(Bytes),
    Picture(Bytes),
}

async fn drawn(forms: &Forms, db: &Db, store: &Store, original: Original<'_>, number: u32, long_side: u32, quality: u8) -> Result<Bytes, PictureError> {
    let source = match forms.kind(db, original).await? {
        Kind::Picture if number == 1 => Source::Picture(store.bytes(original.key).await?),
        Kind::Picture => return Err(PictureError::NoSuchPage(number)),
        Kind::Pdf | Kind::Office(_) | Kind::Drawing => Source::Pdf(forms.pdf(db, store, original).await?),
        Kind::Other => return Err(FormError::NoSuchForm.into()),
    };
    let turn = Arc::clone(&DRAWING_AT_ONCE).acquire_owned().await.map_err(|_| PictureError::Undrawable)?;
    let drawing = tokio::task::spawn_blocking(move || {
        let raster = match source {
            Source::Picture(bytes) => Raster::decode(&bytes).map_err(|_| PictureError::Undrawable)?.fitted(long_side),
            Source::Pdf(bytes) => {
                let pdf = Pdf::open(bytes.to_vec()).map_err(|_| PictureError::Undrawable)?;
                let drawn = pdf.render(number, long_side + 1).map_err(|error| match error {
                    PageError::OutOfRange(_) => PictureError::NoSuchPage(number),
                    PageError::Unreadable { .. } | PageError::TooLarge(_) => PictureError::Undrawable,
                })?;
                drawn.fitted(long_side)
            }
        };
        drop(turn);
        raster.jpeg(quality).map(Bytes::from).map_err(|_| PictureError::Undrawable)
    });
    drawing.await.map_err(|_| PictureError::Undrawable)?
}
