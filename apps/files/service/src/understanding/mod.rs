pub mod describe;
pub mod document;
pub mod look;
pub mod model;
pub mod relate;
pub mod title_block;
pub mod transcribe;

use crate::provider::{AskError, Call, Observation, Provider};
use describe::Depiction;
use document::{PageWords, PermitRecord, Understood};
use futures::{FutureExt, StreamExt, stream};
use look::{LOOK_JPEG_QUALITY, LOOK_LONG_SIDE, PageKind, PageLook, Reading, View};
use model::{Asked, Models};
use reader::{Page, Pdf, Raster};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::Duration;
use title_block::{Frame, TitleBlock};
use tokio::sync::Semaphore;
use transcribe::{READ_JPEG_QUALITY, READ_LONG_SIDE};
use utoipa::ToSchema;

pub(crate) static DRAWING_AT_ONCE: LazyLock<Arc<Semaphore>> =
    LazyLock::new(|| Arc::new(Semaphore::new(std::thread::available_parallelism().map_or(1, usize::from))));

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Limits {
    pub described_pages: usize,
    pub transcribed_pages: usize,
    pub at_once: usize,
    pub look_long_side: u32,
    pub slow_down: Duration,
}

pub const PAGES_AT_ONCE: usize = 32;
const ROUNDS_WHEN_BUSY: u32 = 3;

impl Default for Limits {
    fn default() -> Self {
        Self { described_pages: 20, transcribed_pages: 500, at_once: PAGES_AT_ONCE, look_long_side: LOOK_LONG_SIDE, slow_down: Duration::from_secs(5) }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum NotRead {
    RenderCap,
    VisionFailed,
    TranscriptionFailed,
    TranscriptionCap,
    Undrawable,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct PageRead {
    pub page: u32,
    pub look: Option<PageLook>,
    pub title_block: TitleBlock,
    pub title_block_frame: Option<Frame>,
    pub transcript: Option<String>,
    pub depiction: Option<Depiction>,
    pub not_read: Option<NotRead>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Coverage {
    pub pages: u32,
    pub text: u32,
    pub transcribed: u32,
    pub drawings: u32,
    pub drawings_read: u32,
    pub not_read: u32,
    pub render_cap: u32,
    pub vision_failed: u32,
    pub transcription_failed: u32,
    pub transcription_cap: u32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Progress {
    pub drawings: u32,
    pub drawings_read: u32,
    pub summary_pending: bool,
}

impl Progress {
    pub fn of<'a>(pages: impl IntoIterator<Item = &'a PageRead>, summary_pending: bool) -> Self {
        let (mut drawings, mut drawings_read) = (0, 0);
        for page in pages {
            let describes = page.look.is_some_and(|look| look.reading == Reading::Describe);
            drawings += u32::from(describes && (page.depiction.is_some() || page.not_read.is_none()));
            drawings_read += u32::from(page.depiction.is_some());
        }
        Self { drawings, drawings_read, summary_pending }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Understanding {
    pub pages: Vec<PageRead>,
    pub document: Option<Understood>,
    pub permit: Option<PermitRecord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Learned {
    pub coverage: Coverage,
    pub sheet: Option<SheetFacts>,
    pub document: Option<Understood>,
    pub permit: Option<PermitRecord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct SheetFacts {
    pub page: u32,
    #[serde(flatten)]
    pub printed: TitleBlock,
}

impl Understanding {
    pub fn learned(self) -> Learned {
        Learned { coverage: self.coverage(), sheet: self.sheet_facts(), document: self.document, permit: self.permit }
    }

    pub fn coverage(&self) -> Coverage {
        let count = |holds: &dyn Fn(&PageRead) -> bool| u32::try_from(self.pages.iter().filter(|page| holds(page)).count()).unwrap_or(u32::MAX);
        let reading = |page: &PageRead| page.look.map_or(Reading::None, |look| look.reading);
        let failed = |reason: NotRead| count(&|page| page.not_read == Some(reason));
        Coverage {
            pages: count(&|_| true),
            text: count(&|page| page.look.is_some_and(|look| look.reading == Reading::None)),
            transcribed: count(&|page| page.transcript.is_some()),
            drawings: count(&|page| reading(page) == Reading::Describe),
            drawings_read: count(&|page| page.depiction.is_some()),
            not_read: count(&|page| page.not_read.is_some() || page.look.is_none()),
            render_cap: failed(NotRead::RenderCap),
            vision_failed: failed(NotRead::VisionFailed) + failed(NotRead::Undrawable),
            transcription_failed: failed(NotRead::TranscriptionFailed),
            transcription_cap: failed(NotRead::TranscriptionCap),
        }
    }

    pub fn sheet_facts(&self) -> Option<SheetFacts> {
        let of = |page: &PageRead| page.title_block.clone().or(page.depiction.as_ref().and_then(|seen| seen.title_block.clone()).unwrap_or_default());
        let sheets = self.pages.iter().map(|page| SheetFacts { page: page.page, printed: of(page) });
        let mut sheets: Vec<SheetFacts> = sheets.filter(|sheet| !sheet.printed.is_empty()).collect();
        let at = sheets.iter().position(|sheet| sheet.printed.names_the_sheet()).unwrap_or(0);
        (at < sheets.len()).then(|| sheets.swap_remove(at))
    }

    pub fn words(&self, read: &[Page]) -> Vec<PageWords> {
        let own = |number: u32| read.iter().find(|page| page.number == number).map(Page::text).unwrap_or_default();
        let words = self.pages.iter().map(|page| {
            let seen = page.depiction.as_ref().map(|seen| seen.words.clone());
            let text = [Some(own(page.page)).filter(|text| page.transcript.is_none() && !text.is_empty()), page.transcript.clone(), seen];
            PageWords { number: page.page, text: text.into_iter().flatten().collect::<Vec<_>>().join("\n") }
        });
        words.collect()
    }
}

#[derive(Debug, Clone)]
pub enum Pictures {
    Pdf(Arc<Pdf>),
    Picture(Arc<Raster>),
    None,
}

impl Pictures {
    fn draw(&self, number: u32, long_side: u32) -> Option<Raster> {
        match self {
            Self::Pdf(pdf) => pdf.render(number, long_side).ok(),
            Self::Picture(picture) => (number == 1).then(|| picture.fitted(long_side)),
            Self::None => None,
        }
    }

    async fn drawn(&self, number: u32, look_long_side: Option<u32>) -> Option<Drawn> {
        let pictures = self.clone();
        let turn = Arc::clone(&DRAWING_AT_ONCE).acquire_owned().await;
        let drawing = tokio::task::spawn_blocking(move || {
            let raster = pictures.draw(number, READ_LONG_SIDE)?;
            let look = match look_long_side {
                Some(side) => raster.fitted(side).jpeg(LOOK_JPEG_QUALITY).ok()?,
                None => Vec::new(),
            };
            let read = raster.jpeg(READ_JPEG_QUALITY).ok()?;
            drop(turn);
            Some(Drawn { look, read })
        });
        drawing.await.ok().flatten()
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct PagesRead {
    pub pages: Vec<PageRead>,
    pub stopped: Option<AskError>,
    pub observed: Vec<Observation>,
    pub drawn: usize,
}

pub fn calls(observed: &[Observation]) -> impl Iterator<Item = &Call> {
    observed.iter().filter_map(|observation| observation.call.as_ref())
}

#[derive(Debug, Clone)]
pub struct Understander {
    pub asker: Provider,
    pub models: Models,
    pub limits: Limits,
}

#[derive(Debug)]
struct Pace {
    slots: Semaphore,
    allowed: AtomicUsize,
    stop: AtomicBool,
    pause: Duration,
}

impl Pace {
    fn new(at_once: usize, pause: Duration) -> Self {
        Self { slots: Semaphore::new(at_once), allowed: AtomicUsize::new(at_once), stop: AtomicBool::new(false), pause }
    }

    async fn ask<T, Asking>(&self, asking: impl Fn() -> Asking) -> Option<Asked<T>>
    where
        Asking: Future<Output = Asked<T>>,
    {
        let mut observed = Vec::new();
        let mut pause = self.pause;
        for round in 1..=ROUNDS_WHEN_BUSY {
            if self.stop.load(Ordering::Relaxed) {
                return None;
            }
            let slot = self.slots.acquire().await.ok()?;
            let asked = asking().await;
            drop(slot);
            observed.extend(asked.observed);
            let unpaid = matches!(asked.outcome, Err(AskError::RefusedPayment(_)));
            self.stop.fetch_or(unpaid, Ordering::Relaxed);
            let busy = !unpaid && asked.outcome.as_ref().is_err_and(AskError::worth_asking_again_later);
            if !busy || round == ROUNDS_WHEN_BUSY {
                return Some(Asked { outcome: asked.outcome, observed });
            }
            self.slow_down().await;
            tokio::time::sleep(pause).await;
            pause = pause.saturating_mul(2);
        }
        None
    }

    async fn slow_down(&self) {
        let halved = self.allowed.try_update(Ordering::SeqCst, Ordering::SeqCst, |allowed| (allowed > 1).then_some(allowed / 2));
        let Ok(was) = halved else { return };
        if let Ok(shed) = self.slots.acquire_many(u32::try_from(was - was / 2).unwrap_or(u32::MAX)).await {
            shed.forget();
        }
    }
}

#[derive(Debug)]
struct Allowance(AtomicUsize);

impl Allowance {
    fn take(&self) -> bool {
        self.0.try_update(Ordering::SeqCst, Ordering::SeqCst, |left| left.checked_sub(1)).is_ok()
    }
}

#[derive(Debug, Default)]
struct Step {
    observed: Vec<Observation>,
    stopped: Option<AskError>,
    drawn: usize,
}

impl Step {
    fn took<T>(&mut self, asked: Asked<T>, page: &mut PageRead, failed: NotRead, keep: impl FnOnce(&mut PageRead, T)) -> bool {
        self.observed.extend(asked.observed);
        match asked.outcome {
            Ok(answer) => keep(page, answer),
            Err(error) if error.worth_asking_again_later() => {
                self.stopped = Some(error);
                return false;
            }
            Err(_) => page.not_read = Some(failed),
        }
        true
    }
}

#[derive(Debug)]
struct Drawn {
    look: Vec<u8>,
    read: Vec<u8>,
}

impl Understander {
    pub async fn pages(&self, pictures: Pictures, read: &[Page], earlier: Vec<PageRead>) -> PagesRead {
        self.pages_told(pictures, read, earlier, &|_| {}).await
    }

    pub async fn pages_told(&self, pictures: Pictures, read: &[Page], earlier: Vec<PageRead>, tell: &(dyn Fn(&PageRead) + Sync)) -> PagesRead {
        let mut pages: Vec<PageRead> =
            read.iter().map(|page| earlier.iter().find(|known| known.page == page.number).cloned().unwrap_or_else(|| by_rule(page))).collect();
        if !self.models.decides {
            for page in pages.iter_mut().filter(|page| page.look.is_none() && page.not_read.is_none()) {
                page.look = read.iter().find(|own| own.number == page.page).map(look::routed_by_rule);
            }
        }
        let done = |holds: &dyn Fn(&PageRead) -> bool| pages.iter().filter(|page| holds(page)).count();
        let allowed = |most: usize, holds: &dyn Fn(&PageRead) -> bool| Allowance(AtomicUsize::new(most.saturating_sub(done(holds))));
        let transcripts = allowed(self.limits.transcribed_pages, &|page| page.transcript.is_some());
        let descriptions = allowed(self.limits.described_pages, &|page| page.depiction.is_some());
        let pace = Pace::new(self.limits.at_once.max(1), self.limits.slow_down);
        let wanted: Vec<(&Page, PageRead)> =
            pages.iter().filter(|page| self.wants(page)).filter_map(|page| Some((read.iter().find(|own| own.number == page.page)?, page.clone()))).collect();
        let (pictures, pace, transcripts, descriptions) = (&pictures, &pace, &transcripts, &descriptions);
        let steps: Vec<_> = wanted.into_iter().map(|(own, page)| self.page(page, own, pictures, pace, (transcripts, descriptions), tell).boxed()).collect();
        let steps: Vec<(PageRead, Step)> = stream::iter(steps).buffer_unordered(self.limits.at_once.max(1)).collect().await;
        let (mut observed, mut stopped, mut drawn) = (Vec::new(), None, 0);
        for (page, step) in steps {
            if let Some(at) = pages.iter_mut().find(|known| known.page == page.page) {
                *at = page;
            }
            observed.extend(step.observed);
            stopped = stopped.or(step.stopped);
            drawn += step.drawn;
        }
        PagesRead { pages, stopped, observed, drawn }
    }

    fn wants(&self, page: &PageRead) -> bool {
        let unread = page.transcript.is_none() && page.depiction.is_none() && page.not_read.is_none();
        let to_look = self.models.decides && page.look.is_none();
        let to_read = page.look.is_some_and(|look| look.reading != Reading::None);
        unread && (to_look || to_read)
    }

    async fn page(
        &self,
        mut page: PageRead,
        own: &Page,
        pictures: &Pictures,
        pace: &Pace,
        (transcripts, descriptions): (&Allowance, &Allowance),
        tell: &(dyn Fn(&PageRead) + Sync),
    ) -> (PageRead, Step) {
        let mut step = Step::default();
        let mut picture = None;
        if page.look.is_none() {
            let Some(drawn) = pictures.drawn(page.page, Some(self.limits.look_long_side)).await else {
                page.not_read = Some(NotRead::Undrawable);
                tell(&page);
                return (page, step);
            };
            step.drawn += 1;
            let text = own.text();
            let looking = || look::look(&self.asker, &self.models.decision, own, &text, drawn.look.clone());
            let Some(asked) = pace.ask(looking).await else { return (page, step) };
            let described = matches!(pictures, Pictures::Picture(_));
            let looked = step.took(asked, &mut page, NotRead::VisionFailed, |page, mut seen| {
                if described && seen.reading == Reading::None {
                    seen.reading = Reading::Describe;
                }
                page.look = Some(seen);
            });
            if !looked {
                return (page, step);
            }
            tell(&page);
            picture = Some(drawn.read);
        }
        let reading = page.look.map(|look| look.reading).filter(|_| page.not_read.is_none());
        let (allowance, over) = match reading {
            Some(Reading::Transcribe) => (transcripts, NotRead::TranscriptionCap),
            Some(Reading::Describe) => (descriptions, NotRead::RenderCap),
            Some(Reading::None) | None => return (page, step),
        };
        if !allowance.take() {
            page.not_read = Some(over);
            tell(&page);
            return (page, step);
        }
        let picture = match picture {
            Some(picture) => picture,
            None => match pictures.drawn(page.page, None).await {
                Some(drawn) => {
                    step.drawn += 1;
                    drawn.read
                }
                None => {
                    page.not_read = Some(NotRead::Undrawable);
                    tell(&page);
                    return (page, step);
                }
            },
        };
        let read = if reading == Some(Reading::Transcribe) {
            let transcribing = || transcribe::transcribe(&self.asker, &self.models.transcription, picture.clone());
            let Some(asked) = pace.ask(transcribing).await else { return (page, step) };
            step.took(asked, &mut page, NotRead::TranscriptionFailed, |page, text| page.transcript = Some(text.unwrap_or_default()))
        } else {
            let lettered = look::OwnText::of(own).usable();
            let describing = || describe::describe(&self.asker, &self.models.vision, own, lettered, picture.clone());
            let Some(asked) = pace.ask(describing).await else { return (page, step) };
            step.took(asked, &mut page, NotRead::VisionFailed, |page, depiction| page.depiction = Some(depiction))
        };
        if read {
            tell(&page);
        }
        (page, step)
    }

    pub async fn document(&self, file_name: &str, words: &[PageWords], known_topics: &[String]) -> Asked<Understood> {
        document::understand(&self.asker, &self.models.text, file_name, words, known_topics).await
    }

    pub async fn permit(&self, words: &[PageWords]) -> Asked<Option<PermitRecord>> {
        document::permit(&self.asker, &self.models.text, words).await
    }

    pub async fn relation(&self, new: &relate::Version, candidates: &[relate::Version]) -> Asked<Option<relate::Relation>> {
        relate::relate(&self.asker, &self.models.text, new, candidates).await
    }
}

fn by_rule(page: &Page) -> PageRead {
    let printed = title_block::printed(page);
    PageRead {
        page: page.number,
        look: look::settled_by_rule(page),
        title_block: printed.title_block,
        title_block_frame: printed.frame,
        transcript: None,
        depiction: None,
        not_read: None,
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SheetRow {
    pub page: u32,
    pub kind: Option<PageKind>,
    pub view: Option<View>,
    pub storey: Option<look::Storey>,
    pub drawing_number: Option<String>,
    pub revision_index: Option<String>,
    pub scale: Option<String>,
    pub title_block: Option<Frame>,
}

impl PageRead {
    pub fn sheet_row(&self) -> Option<SheetRow> {
        let look = self.look?;
        let printed = self.title_block.clone().or(self.depiction.as_ref().and_then(|seen| seen.title_block.clone()).unwrap_or_default());
        Some(SheetRow {
            page: self.page,
            kind: look.kind,
            view: look.view,
            storey: look.storey,
            drawing_number: printed.document_number,
            revision_index: printed.revision,
            scale: printed.scale,
            title_block: self.title_block_frame,
        })
    }
}

#[cfg(test)]
mod understand_coverage {
    use super::*;

    fn page(number: u32, look: Option<Reading>) -> PageRead {
        let look = look.map(|reading| PageLook { kind: None, view: None, storey: None, needs_looking: 0.0, settled_by: look::SettledBy::Rule, reading });
        PageRead { page: number, look, title_block: TitleBlock::default(), title_block_frame: None, transcript: None, depiction: None, not_read: None }
    }

    #[test]
    fn a_page_nobody_looked_at_counts_as_not_read_and_not_as_text() {
        let understanding = Understanding { pages: vec![page(1, Some(Reading::None)), page(2, None)], document: None, permit: None };
        let coverage = understanding.coverage();
        assert_eq!((coverage.pages, coverage.text, coverage.not_read), (2, 1, 1));
    }
}
