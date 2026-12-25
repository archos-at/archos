use crate::domain::FileId;
use crate::read::form::{FormError, Forms, Kind, Original, by_sheets};
use crate::storage::db::Db;
use crate::storage::store::{Held, Store, StoreError};
use bytes::Bytes;
use memory::{Room, Stopped};
use moka::future::Cache;
use moka::policy::EvictionPolicy;
use reader::{Footprint, PageError, Pdf, Raster, Rect, Words};
use std::fmt;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::watch;
use tokio::task::{JoinError, JoinHandle};

pub(crate) const THUMBNAIL_LONG_SIDE: u32 = 400;
pub(crate) const DEFAULT_LONG_SIDE: u32 = 1600;
pub(crate) const SHORTEST_SIDE: u32 = 16;
pub(crate) const LONGEST_SIDE: u32 = 4000;
const THUMBNAIL_QUALITY: u8 = 80;
const MOST_STRETCHED: f32 = 3.0;
const BEGINNING_SHAPE: f32 = std::f32::consts::SQRT_2;
const PICTURE_QUALITY: u8 = 85;
const OPEN_AT_MOST: u64 = 4;
const KEPT_OPEN: Duration = Duration::from_secs(30);
pub(crate) const DRAWN_WITHIN: Duration = Duration::from_secs(60);

#[derive(Debug, thiserror::Error)]
pub(crate) enum PictureError {
    #[error(transparent)]
    Form(#[from] FormError),
    #[error("this file has no page {0}")]
    NoSuchPage(u32),
    #[error("this page cannot be drawn")]
    Undrawable,
    #[error("drawing the page stopped before it finished: {0}")]
    Stopped(Arc<JoinError>),
    #[error("the page took longer than {0:?} to draw or read")]
    TooSlow(Duration),
}

impl From<Arc<PictureError>> for PictureError {
    fn from(shared: Arc<Self>) -> Self {
        Arc::try_unwrap(shared).unwrap_or_else(|shared| match shared.as_ref() {
            Self::Form(form) => Self::Form(form.retold()),
            Self::NoSuchPage(number) => Self::NoSuchPage(*number),
            Self::Undrawable => Self::Undrawable,
            Self::Stopped(stopped) => Self::Stopped(Arc::clone(stopped)),
            Self::TooSlow(within) => Self::TooSlow(*within),
        })
    }
}

impl From<JoinError> for PictureError {
    fn from(stopped: JoinError) -> Self {
        Self::Stopped(Arc::new(stopped))
    }
}

impl From<StoreError> for PictureError {
    fn from(error: StoreError) -> Self {
        Self::Form(error.into())
    }
}

impl From<Stopped> for PictureError {
    fn from(stopped: Stopped) -> Self {
        match stopped {
            Stopped::Failed(error) => error.into(),
            Stopped::Closed => Self::Undrawable,
        }
    }
}

impl From<PageError> for PictureError {
    fn from(error: PageError) -> Self {
        match error {
            PageError::OutOfRange(number) => Self::NoSuchPage(number),
            PageError::Unreadable { .. } | PageError::TooLarge(_) | PageError::TooMuchContent(_) => Self::Undrawable,
        }
    }
}

#[derive(Clone)]
pub(crate) struct Opened {
    kept: Cache<FileId, Arc<Pdf>>,
    idle: Duration,
}

impl fmt::Debug for Opened {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.debug_struct("Opened").field("kept", &self.kept.entry_count()).field("idle", &self.idle).finish()
    }
}

impl Default for Opened {
    fn default() -> Self {
        Self::kept_while_used_within(KEPT_OPEN)
    }
}

impl Opened {
    fn kept_while_used_within(idle: Duration) -> Self {
        Self { kept: Cache::builder().max_capacity(OPEN_AT_MOST).eviction_policy(EvictionPolicy::lru()).time_to_idle(idle).build(), idle }
    }

    pub(crate) async fn pdf<E>(&self, file: FileId, open: impl Future<Output = Result<Pdf, E>>) -> Result<Arc<Pdf>, E>
    where
        E: From<Arc<E>> + Send + Sync + 'static,
    {
        self.kept.try_get_with(file, async { open.await.map(Arc::new) }).await.map_err(E::from)
    }

    #[cfg(test)]
    pub(crate) async fn held(&self) -> u64 {
        self.kept.run_pending_tasks().await;
        self.kept.entry_count()
    }

    pub(crate) async fn let_idle_files_go(self, mut stop: watch::Receiver<bool>) {
        while !*stop.borrow() {
            tokio::select! {
                () = tokio::time::sleep(self.idle) => self.kept.run_pending_tasks().await,
                _ = stop.changed() => {}
            }
        }
    }
}

pub(crate) fn thumbnail_key(original: &str, kind: Kind) -> String {
    let layout = if kind == Kind::Picture { ".upright" } else { by_sheets(kind) };
    format!("{original}{layout}.thumb.jpg")
}

fn beginning((width, height): (f32, f32)) -> Option<Rect> {
    let stretched = |long: f32, short: f32| short > 0.0 && long / short > MOST_STRETCHED;
    match () {
        () if stretched(height, width) => Rect::shares(0.0, 0.0, 1.0, width * BEGINNING_SHAPE / height),
        () if stretched(width, height) => Rect::shares(0.0, 0.0, height * BEGINNING_SHAPE / width, 1.0),
        () => None,
    }
}

pub(crate) async fn thumbnail(drawing: Drawing<'_>, original: Original<'_>) -> Result<Bytes, PictureError> {
    let Drawing { forms, db, store, .. } = drawing;
    let key = thumbnail_key(original.key, forms.kind(db, original).await?);
    match store.held(&key).await {
        Ok(kept) => return Ok(Bytes::clone(&kept)),
        Err(StoreError::Objects(object_store::Error::NotFound { .. })) => {}
        Err(other) => return Err(other.into()),
    }
    let drawn = drawn(drawing, false, original, Asked { number: 1, part: Part::Beginning, long_side: THUMBNAIL_LONG_SIDE, quality: THUMBNAIL_QUALITY }).await?;
    store.put(&key, Bytes::clone(&drawn)).await?;
    if !db.still_stored(original.id).await.map_err(FormError::from)? {
        store.discard(&key).await?;
    }
    Ok(drawn)
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Drawing<'a> {
    pub(crate) forms: &'a Forms,
    pub(crate) db: &'a Db,
    pub(crate) store: &'a Store,
    pub(crate) opened: &'a Opened,
    pub(crate) room: &'a Room,
}

pub(crate) async fn page(drawing: Drawing<'_>, original: Original<'_>, number: u32, part: Option<Rect>, long_side: Option<u32>) -> Result<Bytes, PictureError> {
    let long_side = long_side.unwrap_or(DEFAULT_LONG_SIDE).clamp(SHORTEST_SIDE, LONGEST_SIDE);
    drawn(drawing, true, original, Asked { number, part: Part::Shares(part), long_side, quality: PICTURE_QUALITY }).await
}

enum Source {
    Pdf(Arc<Pdf>),
    Picture(Held),
}

pub(crate) async fn pdf(drawing: Drawing<'_>, original: Original<'_>) -> Result<Arc<Pdf>, PictureError> {
    let Drawing { forms, db, store, opened: kept, .. } = drawing;
    match forms.kind(db, original).await? {
        Kind::Pdf | Kind::Office(_) | Kind::Drawing => kept.pdf(original.id, opened(forms, db, store, original)).await,
        Kind::Picture | Kind::Other => Err(FormError::NoSuchForm.into()),
    }
}

pub(crate) async fn finished<T>(work: JoinHandle<Result<T, PictureError>>, within: Duration) -> Result<T, PictureError> {
    tokio::time::timeout(within, work).await.map_err(|_| PictureError::TooSlow(within))??
}

async fn opened(forms: &Forms, db: &Db, store: &Store, original: Original<'_>) -> Result<Pdf, PictureError> {
    let held = forms.pdf(db, store, original).await?;
    finished(tokio::task::spawn_blocking(move || Pdf::open(held).map_err(|_| PictureError::Undrawable)), DRAWN_WITHIN).await
}

#[derive(Debug, Clone, Copy)]
enum Part {
    Shares(Option<Rect>),
    Beginning,
}

#[derive(Debug, Clone, Copy)]
struct Asked {
    number: u32,
    part: Part,
    long_side: u32,
    quality: u8,
}

async fn drawn(drawing: Drawing<'_>, kept_open: bool, original: Original<'_>, asked: Asked) -> Result<Bytes, PictureError> {
    let Drawing { forms, db, store, opened: kept, room } = drawing;
    let Asked { number, part, long_side, quality } = asked;
    let source = match forms.kind(db, original).await? {
        Kind::Picture if number == 1 => Source::Picture(store.held(original.key).await?),
        Kind::Picture => return Err(PictureError::NoSuchPage(number)),
        Kind::Pdf | Kind::Office(_) | Kind::Drawing if kept_open => Source::Pdf(kept.pdf(original.id, opened(forms, db, store, original)).await?),
        Kind::Pdf | Kind::Office(_) | Kind::Drawing => Source::Pdf(Arc::new(opened(forms, db, store, original).await?)),
        Kind::Other => return Err(FormError::NoSuchForm.into()),
    };
    let drawing = async {
        let measured = match source {
            Source::Picture(bytes) => Measured::Picture(bytes),
            Source::Pdf(pdf) => {
                let measuring = Arc::clone(&pdf);
                let (footprint, _) = room.run(pdf.page_reading_bytes(number)?, move || measuring.footprint(number)).await?;
                Measured::Page(pdf, footprint?)
            }
        };
        let part = match part {
            Part::Shares(shares) => shares,
            Part::Beginning => measured.beginning(),
        };
        let needs = measured.drawing_bytes(part, long_side)?;
        let (drawn, _) =
            room.run(needs, move || measured.drawn(number, part, long_side)?.jpeg(quality).map(Bytes::from).map_err(|_| PictureError::Undrawable)).await?;
        drawn
    };
    tokio::time::timeout(DRAWN_WITHIN, drawing).await.map_err(|_| PictureError::TooSlow(DRAWN_WITHIN))?
}

enum Measured {
    Page(Arc<Pdf>, Footprint),
    Picture(Held),
}

impl Measured {
    fn beginning(&self) -> Option<Rect> {
        match self {
            Self::Page(_, footprint) => beginning(footprint.size()),
            Self::Picture(_) => None,
        }
    }

    fn drawing_bytes(&self, part: Option<Rect>, long_side: u32) -> Result<u64, PictureError> {
        match self {
            Self::Page(_, footprint) => {
                let drawing = part.map_or_else(|| footprint.drawing(long_side + 1), |part| footprint.part_drawing(part, long_side + 1));
                Ok(drawing + Raster::fitting_bytes(long_side + 1, long_side))
            }
            Self::Picture(bytes) => Raster::drawing_bytes(bytes, part, long_side).map_err(|_| PictureError::Undrawable),
        }
    }

    fn drawn(&self, number: u32, part: Option<Rect>, long_side: u32) -> Result<Raster, PictureError> {
        match self {
            Self::Page(pdf, footprint) => Ok(pdf.render_measured(number, footprint, part, long_side + 1)?.fitted(long_side)),
            Self::Picture(bytes) => Raster::decode_fitted(bytes, part, long_side).map_err(|_| PictureError::Undrawable),
        }
    }
}

pub(crate) async fn words(drawing: Drawing<'_>, original: Original<'_>, number: u32, part: Option<Rect>) -> Result<Words, PictureError> {
    let room = drawing.room;
    let pdf = pdf(drawing, original).await?;
    let reading = room.run(pdf.page_reading_bytes(number)?, move || pdf.words(number, part));
    let (read, _) = tokio::time::timeout(DRAWN_WITHIN, reading).await.map_err(|_| PictureError::TooSlow(DRAWN_WITHIN))??;
    Ok(read?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use uuid::Uuid;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    fn a_pdf() -> Result<Pdf, PictureError> {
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
        Pdf::open(pdf.into_bytes()).map_err(|_| PictureError::Undrawable)
    }

    #[test]
    fn a_long_list_is_recognised_by_its_beginning_and_a_plan_is_shown_whole() {
        assert_eq!(beginning((595.0, 842.0)), None);
        assert_eq!(beginning((2384.0, 1684.0)), None);
        let list = beginning((500.0, 5000.0)).map(|part| part.on_page(500.0, 5000.0));
        assert!(list.is_some_and(|part| part.y0 == 0.0 && part.width() == 500.0 && (part.height() - 707.0).abs() < 1.0), "{list:?}");
        let schedule = beginning((6000.0, 400.0)).map(|part| part.on_page(6000.0, 400.0));
        assert!(schedule.is_some_and(|part| part.x0 == 0.0 && part.height() == 400.0 && (part.width() - 565.7).abs() < 1.0), "{schedule:?}");
    }

    const SOON_IDLE: Duration = Duration::from_millis(300);

    #[tokio::test]
    async fn the_pages_of_one_file_drawn_one_after_another_open_it_once_and_let_it_go_when_idle() -> Outcome {
        let (opened, fetched) = (Opened::kept_while_used_within(SOON_IDLE), AtomicUsize::new(0));
        let (stopping, stop) = watch::channel(false);
        let tidying = tokio::spawn(opened.clone().let_idle_files_go(stop));
        let file = FileId(Uuid::new_v4());
        let fetch = || async {
            fetched.fetch_add(1, Ordering::SeqCst);
            a_pdf()
        };
        for _ in 0..3 {
            opened.pdf(file, fetch()).await?;
            tokio::time::sleep(SOON_IDLE / 3).await;
        }
        assert_eq!(fetched.load(Ordering::SeqCst), 1, "a page drawn soon after the last finds the file open");
        tokio::time::sleep(SOON_IDLE * 3).await;
        assert_eq!(opened.kept.entry_count(), 0, "an idle file gives back the room its bytes took without being asked for again");
        opened.pdf(file, fetch()).await?;
        assert_eq!(fetched.load(Ordering::SeqCst), 2);
        stopping.send_replace(true);
        tidying.await?;
        Ok(())
    }

    #[tokio::test]
    async fn the_same_file_asked_for_at_once_is_opened_once() -> Outcome {
        let (opened, fetched) = (Opened::default(), AtomicUsize::new(0));
        let file = FileId(Uuid::new_v4());
        let fetch = || async {
            fetched.fetch_add(1, Ordering::SeqCst);
            tokio::time::sleep(SOON_IDLE / 3).await;
            a_pdf()
        };
        let (first, second) = tokio::join!(opened.pdf(file, fetch()), opened.pdf(file, fetch()));
        assert!(Arc::ptr_eq(&first?, &second?));
        assert_eq!(fetched.load(Ordering::SeqCst), 1);
        Ok(())
    }

    #[tokio::test]
    async fn only_a_few_files_are_kept_open() -> Outcome {
        let opened = Opened::default();
        for _ in 0..OPEN_AT_MOST + 2 {
            opened.pdf(FileId(Uuid::new_v4()), async { a_pdf() }).await?;
        }
        assert_eq!(opened.held().await, OPEN_AT_MOST);
        Ok(())
    }

    #[tokio::test]
    async fn a_page_that_draws_past_its_deadline_is_answered_as_too_slow_and_not_waited_for() {
        let within = Duration::from_millis(50);
        let drawing = tokio::task::spawn_blocking(move || {
            std::thread::sleep(within * 20);
            Ok(())
        });
        let started = tokio::time::Instant::now();
        assert!(matches!(finished(drawing, within).await, Err(PictureError::TooSlow(_))));
        assert!(started.elapsed() < within * 10, "the answer does not wait for the drawing");
    }
}
