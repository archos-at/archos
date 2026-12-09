use crate::db::Db;
use crate::domain::FileId;
use crate::form::{FormError, Forms, Kind, Original};
use crate::store::{Held, Store, StoreError};
use crate::understanding::DRAWING_AT_ONCE;
use bytes::Bytes;
use reader::{PageError, Pdf, Raster, Rect};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use tokio::task::JoinHandle;
use tokio::time::Instant;

pub const THUMBNAIL_LONG_SIDE: u32 = 400;
pub const DEFAULT_LONG_SIDE: u32 = 1600;
pub const SHORTEST_SIDE: u32 = 16;
pub const LONGEST_SIDE: u32 = 4000;
const THUMBNAIL_QUALITY: u8 = 80;
const PICTURE_QUALITY: u8 = 85;
const OPEN_AT_MOST: usize = 4;
const KEPT_OPEN: Duration = Duration::from_secs(30);
pub const DRAWN_WITHIN: Duration = Duration::from_secs(60);

#[derive(Debug, thiserror::Error)]
pub enum PictureError {
    #[error(transparent)]
    Form(#[from] FormError),
    #[error("this file has no page {0}")]
    NoSuchPage(u32),
    #[error("this page cannot be drawn")]
    Undrawable,
    #[error("drawing the page stopped before it finished: {0}")]
    Stopped(#[from] tokio::task::JoinError),
    #[error("the page took longer than {0:?} to draw or read")]
    TooSlow(Duration),
}

impl From<StoreError> for PictureError {
    fn from(error: StoreError) -> Self {
        Self::Form(error.into())
    }
}

type KeptPdfs = Vec<(FileId, Arc<Pdf>, Instant)>;

#[derive(Debug, Clone, Default)]
pub struct Opened {
    kept: Arc<Mutex<KeptPdfs>>,
}

impl Opened {
    pub async fn pdf<E>(&self, file: FileId, open: impl Future<Output = Result<Pdf, E>>) -> Result<Arc<Pdf>, E> {
        let found = self.kept().iter_mut().find(|(kept, _, _)| *kept == file).map(|(_, pdf, used)| {
            *used = Instant::now();
            Arc::clone(pdf)
        });
        if let Some(pdf) = found {
            self.expire_later();
            return Ok(pdf);
        }
        let pdf = Arc::new(open.await?);
        let mut kept = self.kept();
        kept.retain(|(kept, _, _)| *kept != file);
        kept.push((file, Arc::clone(&pdf), Instant::now()));
        if kept.len() > OPEN_AT_MOST {
            kept.remove(0);
        }
        drop(kept);
        self.expire_later();
        Ok(pdf)
    }

    pub fn held(&self) -> usize {
        self.kept().len()
    }

    fn kept(&self) -> std::sync::MutexGuard<'_, Vec<(FileId, Arc<Pdf>, Instant)>> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn expire_later(&self) {
        let opened = self.clone();
        tokio::spawn(async move {
            tokio::time::sleep(KEPT_OPEN).await;
            opened.kept().retain(|(_, _, used)| used.elapsed() < KEPT_OPEN);
        });
    }
}

pub fn thumbnail_key(original: &str) -> String {
    format!("{original}.thumb.jpg")
}

pub async fn thumbnail(drawing: Drawing<'_>, original: Original<'_>) -> Result<Bytes, PictureError> {
    let Drawing { db, store, .. } = drawing;
    let key = thumbnail_key(original.key);
    match store.held(&key).await {
        Ok(kept) => return Ok(Bytes::clone(&kept)),
        Err(StoreError::Objects(object_store::Error::NotFound { .. })) => {}
        Err(other) => return Err(other.into()),
    }
    let drawn = drawn(drawing, false, original, Asked { number: 1, part: None, long_side: THUMBNAIL_LONG_SIDE, quality: THUMBNAIL_QUALITY }).await?;
    store.put(&key, Bytes::clone(&drawn)).await?;
    if !db.still_stored(original.id).await.map_err(FormError::from)? {
        store.discard(&key).await?;
    }
    Ok(drawn)
}

#[derive(Debug, Clone, Copy)]
pub struct Drawing<'a> {
    pub forms: &'a Forms,
    pub db: &'a Db,
    pub store: &'a Store,
    pub opened: &'a Opened,
}

pub async fn page(drawing: Drawing<'_>, original: Original<'_>, number: u32, part: Option<Rect>, long_side: Option<u32>) -> Result<Bytes, PictureError> {
    let long_side = long_side.unwrap_or(DEFAULT_LONG_SIDE).clamp(SHORTEST_SIDE, LONGEST_SIDE);
    drawn(drawing, true, original, Asked { number, part, long_side, quality: PICTURE_QUALITY }).await
}

enum Source {
    Pdf(Arc<Pdf>),
    Picture(Held),
}

pub async fn pdf(drawing: Drawing<'_>, original: Original<'_>) -> Result<Arc<Pdf>, PictureError> {
    let Drawing { forms, db, store, opened: kept } = drawing;
    match forms.kind(db, original).await? {
        Kind::Pdf | Kind::Office(_) | Kind::Drawing => kept.pdf(original.id, opened(forms, db, store, original)).await,
        Kind::Picture | Kind::Other => Err(FormError::NoSuchForm.into()),
    }
}

pub async fn finished<T>(work: JoinHandle<Result<T, PictureError>>, within: Duration) -> Result<T, PictureError> {
    tokio::time::timeout(within, work).await.map_err(|_| PictureError::TooSlow(within))??
}

async fn opened(forms: &Forms, db: &Db, store: &Store, original: Original<'_>) -> Result<Pdf, PictureError> {
    let held = forms.pdf(db, store, original).await?;
    finished(tokio::task::spawn_blocking(move || Pdf::open(held).map_err(|_| PictureError::Undrawable)), DRAWN_WITHIN).await
}

#[derive(Debug, Clone, Copy)]
struct Asked {
    number: u32,
    part: Option<Rect>,
    long_side: u32,
    quality: u8,
}

async fn drawn(drawing: Drawing<'_>, kept_open: bool, original: Original<'_>, asked: Asked) -> Result<Bytes, PictureError> {
    let Drawing { forms, db, store, opened: kept } = drawing;
    let Asked { number, part, long_side, quality } = asked;
    let source = match forms.kind(db, original).await? {
        Kind::Picture if number == 1 => Source::Picture(store.held(original.key).await?),
        Kind::Picture => return Err(PictureError::NoSuchPage(number)),
        Kind::Pdf | Kind::Office(_) | Kind::Drawing if kept_open => Source::Pdf(kept.pdf(original.id, opened(forms, db, store, original)).await?),
        Kind::Pdf | Kind::Office(_) | Kind::Drawing => Source::Pdf(Arc::new(opened(forms, db, store, original).await?)),
        Kind::Other => return Err(FormError::NoSuchForm.into()),
    };
    let turn = Arc::clone(&DRAWING_AT_ONCE).acquire_owned().await.map_err(|_| PictureError::Undrawable)?;
    let drawing = tokio::task::spawn_blocking(move || {
        let raster = match source {
            Source::Picture(bytes) => {
                let picture = Raster::decode(&bytes).map_err(|_| PictureError::Undrawable)?;
                part.map_or(picture.fitted(long_side), |part| picture.part(part).fitted(long_side))
            }
            Source::Pdf(pdf) => {
                let drawn = match part {
                    None => pdf.render(number, long_side + 1),
                    Some(part) => pdf.render_part(number, part, long_side + 1),
                };
                let drawn = drawn.map_err(|error| match error {
                    PageError::OutOfRange(_) => PictureError::NoSuchPage(number),
                    PageError::Unreadable { .. } | PageError::TooLarge(_) | PageError::TooMuchContent(_) => PictureError::Undrawable,
                })?;
                drawn.fitted(long_side)
            }
        };
        drop(turn);
        raster.jpeg(quality).map(Bytes::from).map_err(|_| PictureError::Undrawable)
    });
    finished(drawing, DRAWN_WITHIN).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use uuid::Uuid;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    fn a_pdf() -> Result<Pdf, reader::OpenError> {
        let content = "BT /F1 12 Tf 72 720 Td (Grundriss) Tj ET";
        let objects = [
            "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_owned(),
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>".to_owned(),
            format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()),
        ];
        let mut pdf = "%PDF-1.4\n".to_owned();
        let mut offsets = Vec::new();
        for (at, object) in objects.iter().enumerate() {
            offsets.push(pdf.len());
            pdf.push_str(&format!("{} 0 obj\n{object}\nendobj\n", at + 1));
        }
        let table_at = pdf.len();
        pdf.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1));
        offsets.iter().for_each(|offset| pdf.push_str(&format!("{offset:010} 00000 n \n")));
        pdf.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{table_at}\n%%EOF\n", objects.len() + 1));
        Pdf::open(pdf.into_bytes())
    }

    #[tokio::test(start_paused = true)]
    async fn the_pages_of_one_file_drawn_one_after_another_open_it_once_and_let_it_go_when_idle() -> Outcome {
        let (opened, fetched) = (Opened::default(), AtomicUsize::new(0));
        let file = FileId(Uuid::new_v4());
        let fetch = || async {
            fetched.fetch_add(1, Ordering::SeqCst);
            a_pdf()
        };
        for _ in 0..3 {
            opened.pdf(file, fetch()).await?;
            tokio::time::sleep(KEPT_OPEN / 2).await;
        }
        assert_eq!(fetched.load(Ordering::SeqCst), 1, "a page drawn soon after the last finds the file open");
        tokio::time::sleep(KEPT_OPEN * 2).await;
        assert_eq!(opened.held(), 0, "an idle file gives back the room its bytes took");
        opened.pdf(file, fetch()).await?;
        assert_eq!(fetched.load(Ordering::SeqCst), 2);
        Ok(())
    }

    #[tokio::test(start_paused = true)]
    async fn only_a_few_files_are_kept_open() -> Outcome {
        let opened = Opened::default();
        for _ in 0..OPEN_AT_MOST + 2 {
            opened.pdf(FileId(Uuid::new_v4()), async { a_pdf() }).await?;
        }
        assert_eq!(opened.held(), OPEN_AT_MOST);
        Ok(())
    }

    #[tokio::test]
    async fn a_page_that_draws_past_its_deadline_is_answered_as_too_slow_and_not_waited_for() {
        let within = Duration::from_millis(50);
        let drawing = tokio::task::spawn_blocking(move || {
            std::thread::sleep(within * 20);
            Ok(())
        });
        let started = Instant::now();
        assert!(matches!(finished(drawing, within).await, Err(PictureError::TooSlow(_))));
        assert!(started.elapsed() < within * 10, "the answer does not wait for the drawing");
    }
}
