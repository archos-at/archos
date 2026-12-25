pub(crate) mod describe;
pub(crate) mod document;
pub(crate) mod look;
pub(crate) mod model;
#[cfg(test)]
pub(crate) mod relate;
pub(crate) mod title_block;
pub(crate) mod transcribe;

#[cfg(test)]
mod proof;
#[cfg(test)]
mod tests;

use crate::outside::provider::{AskError, Call, Observation, Provider};
use crate::read::capture::Capture;
use crate::read::references::{Reference, references};
use crate::storage::store::Held;
use describe::Depiction;
use document::{PageWords, PermitRecord, Understood};
use futures::{FutureExt, StreamExt, stream};
use look::{LOOK_JPEG_QUALITY, LOOK_LONG_SIDE, PageLook, Reading, SettledBy};
use memory::{Claim, Room, Stopped};
use model::{Asked, Models};
use passages::Passage;
use reader::{Footprint, Page, Pdf, Raster};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use title_block::{Frame, TitleBlock};
use tokio::sync::Semaphore;
use tracing::{error, warn};
use transcribe::{READ_JPEG_QUALITY, READ_LONG_SIDE};
use utoipa::ToSchema;

const HELD_PER_SENT_BYTE: u64 = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Limits {
    pub(crate) described_pages: usize,
    pub(crate) transcribed_pages: usize,
    pub(crate) at_once: usize,
    pub(crate) look_long_side: u32,
}

pub(crate) const PAGES_AT_ONCE: usize = 32;

impl Default for Limits {
    fn default() -> Self {
        Self { described_pages: 20, transcribed_pages: 500, at_once: PAGES_AT_ONCE, look_long_side: LOOK_LONG_SIDE }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum NotRead {
    RenderCap,
    VisionFailed,
    TranscriptionFailed,
    TranscriptionCap,
    Undrawable,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub(crate) struct PageRead {
    pub(crate) page: u32,
    pub(crate) look: Option<PageLook>,
    pub(crate) title_block: TitleBlock,
    pub(crate) title_block_frame: Option<Frame>,
    pub(crate) transcript: Option<String>,
    pub(crate) depiction: Option<Depiction>,
    pub(crate) not_read: Option<NotRead>,
    #[serde(default)]
    #[schema(required)]
    pub(crate) versions: Versions,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[schema(as = PageReadVersions)]
pub(crate) struct Versions {
    pub(crate) look: u32,
    pub(crate) transcript: u32,
    pub(crate) depiction: u32,
}

impl Versions {
    pub(crate) const CURRENT: Self = Self { look: look::VERSION, transcript: transcribe::VERSION, depiction: describe::VERSION };
}

fn still_current(stored: u32, current: u32) -> bool {
    stored >= current
}

impl PageRead {
    fn looked(&mut self, seen: PageLook) {
        self.look = Some(seen);
        self.versions.look = look::VERSION;
    }

    fn transcribed(&mut self, text: String) {
        self.transcript = Some(text);
        self.versions.transcript = transcribe::VERSION;
    }

    fn described(&mut self, seen: Depiction) {
        self.depiction = Some(seen);
        self.versions.depiction = describe::VERSION;
    }

    fn keeping_what_is_current(mut self, earlier: Option<&Self>) -> Self {
        let Some(earlier) = earlier else { return self };
        let (stored, current) = (earlier.versions, Versions::CURRENT);
        let looked_by_the_model = earlier.look.filter(|seen| seen.settled_by == SettledBy::Model);
        if self.look.is_none()
            && still_current(stored.look, current.look)
            && let Some(seen) = looked_by_the_model
        {
            self.look = Some(seen);
            self.versions.look = stored.look;
        }
        if still_current(stored.transcript, current.transcript)
            && let Some(transcript) = &earlier.transcript
        {
            self.transcript = Some(transcript.clone());
            self.versions.transcript = stored.transcript;
        }
        if still_current(stored.depiction, current.depiction)
            && let Some(depiction) = &earlier.depiction
        {
            self.depiction = Some(depiction.clone());
            self.versions.depiction = stored.depiction;
        }
        self
    }

    fn routed(mut self) -> Self {
        let asks_for = |reading: Reading| self.look.map_or(self.not_read.is_none(), |seen| seen.reading == reading);
        let (transcribes, describes) = (asks_for(Reading::Transcribe), asks_for(Reading::Describe));
        if !transcribes {
            self.transcript = None;
        }
        if !describes {
            self.depiction = None;
        }
        self
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Coverage {
    pub(crate) pages: u32,
    #[serde(default)]
    #[schema(required)]
    pub(crate) unreadable: u32,
    pub(crate) text: u32,
    pub(crate) transcribed: u32,
    pub(crate) drawings: u32,
    pub(crate) drawings_read: u32,
    pub(crate) not_read: u32,
    pub(crate) render_cap: u32,
    pub(crate) vision_failed: u32,
    pub(crate) transcription_failed: u32,
    pub(crate) transcription_cap: u32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Progress {
    pub(crate) drawings: u32,
    pub(crate) drawings_read: u32,
    pub(crate) summary_pending: bool,
}

impl Progress {
    pub(crate) fn of<'a>(pages: impl IntoIterator<Item = &'a PageRead>, summary_pending: bool) -> Self {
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
pub(crate) struct Understanding {
    pub(crate) pages: Vec<PageRead>,
    pub(crate) document: Option<Understood>,
    pub(crate) permit: Option<PermitRecord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Learned {
    pub(crate) coverage: Coverage,
    pub(crate) sheet: Option<SheetFacts>,
    pub(crate) document: Option<Understood>,
    pub(crate) permit: Option<PermitRecord>,
    #[serde(default)]
    pub(crate) references: Vec<Reference>,
    pub(crate) capture: Option<Capture>,
}

impl Learned {
    pub(crate) fn naming(self, passages: &[Passage]) -> Self {
        let own_type = self.document.as_ref().map(|understood| understood.facts.document_type);
        Self { references: references(passages, own_type), ..self }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub(crate) struct SheetFacts {
    pub(crate) page: u32,
    #[serde(flatten)]
    pub(crate) printed: TitleBlock,
}

impl Understanding {
    pub(crate) fn learned(self, unreadable: u32, passages: &[Passage], capture: Option<Capture>) -> Learned {
        let coverage = Coverage { unreadable, ..self.coverage() };
        let learned = Learned { coverage, sheet: self.sheet_facts(), document: self.document, permit: self.permit, references: Vec::new(), capture };
        learned.naming(passages)
    }

    pub(crate) fn coverage(&self) -> Coverage {
        let count = |holds: &dyn Fn(&PageRead) -> bool| u32::try_from(self.pages.iter().filter(|page| holds(page)).count()).unwrap_or(u32::MAX);
        let reading = |page: &PageRead| page.look.map_or(Reading::None, |look| look.reading);
        let failed = |reason: NotRead| count(&|page| page.not_read == Some(reason));
        Coverage {
            pages: count(&|_| true),
            unreadable: 0,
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

    pub(crate) fn sheet_facts(&self) -> Option<SheetFacts> {
        let of = |page: &PageRead| page.title_block.clone().or(page.depiction.as_ref().and_then(|seen| seen.title_block.clone()).unwrap_or_default());
        let sheets = self.pages.iter().map(|page| SheetFacts { page: page.page, printed: of(page) });
        let mut sheets: Vec<SheetFacts> = sheets.filter(|sheet| !sheet.printed.is_empty()).collect();
        let at = sheets.iter().position(|sheet| sheet.printed.names_the_sheet()).unwrap_or(0);
        (at < sheets.len()).then(|| sheets.swap_remove(at))
    }

    pub(crate) fn words(&self, read: &[Page]) -> Vec<PageWords> {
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
pub(crate) enum Pictures {
    Pdf(Arc<Pdf>),
    Picture(Arc<Held>),
    None,
}

enum Source {
    Page(Arc<Pdf>, Footprint),
    Picture(Arc<Held>),
}

impl Pictures {
    async fn source(&self, room: &Room, number: u32) -> Result<Source, Undrawn> {
        match self {
            Self::Pdf(pdf) => {
                let measuring = Arc::clone(pdf);
                let (footprint, _) = room.run(pdf.page_reading_bytes(number)?, move || measuring.footprint(number)).await?;
                Ok(Source::Page(Arc::clone(pdf), footprint?))
            }
            Self::Picture(bytes) if number == 1 => Ok(Source::Picture(Arc::clone(bytes))),
            Self::Picture(_) | Self::None => Err(Undrawn::NoPicture),
        }
    }

    async fn drawn(&self, room: &Room, number: u32, look_long_side: Option<u32>) -> Option<Drawn> {
        match self.drawing(room, number, look_long_side).await {
            Ok(drawn) => Some(drawn),
            Err(Undrawn::Stopped(error)) => {
                error!(page = number, %error, "drawing a page for the models stopped before it finished");
                None
            }
            Err(error) => {
                warn!(page = number, %error, "a page could not be drawn for the models");
                None
            }
        }
    }

    async fn drawing(&self, room: &Room, number: u32, look_long_side: Option<u32>) -> Result<Drawn, Undrawn> {
        let source = self.source(room, number).await?;
        let looking = look_long_side.map_or(0, |side| Raster::fitting_bytes(READ_LONG_SIDE, side));
        let (drawn, mut claim) = room
            .run(source.drawing_bytes()? + looking, move || {
                let raster = source.drawn(number)?;
                let look = match look_long_side {
                    Some(side) => raster.fitted(side).jpeg(LOOK_JPEG_QUALITY)?,
                    None => Vec::new(),
                };
                Ok::<_, Undrawn>((look, raster.jpeg(READ_JPEG_QUALITY)?))
            })
            .await?;
        let (look, read) = drawn?;
        claim.shrink_to(u64::try_from(look.len() + read.len()).unwrap_or(u64::MAX).saturating_mul(HELD_PER_SENT_BYTE));
        Ok(Drawn { look, read, _held: claim })
    }
}

impl Source {
    fn drawing_bytes(&self) -> Result<u64, Undrawn> {
        match self {
            Self::Page(_, footprint) => Ok(footprint.drawing(READ_LONG_SIDE)),
            Self::Picture(bytes) => Ok(Raster::drawing_bytes(bytes, None, READ_LONG_SIDE)?),
        }
    }

    fn drawn(&self, number: u32) -> Result<Raster, Undrawn> {
        match self {
            Self::Page(pdf, footprint) => Ok(pdf.render_measured(number, footprint, None, READ_LONG_SIDE)?),
            Self::Picture(bytes) => Ok(Raster::decode_fitted(bytes, None, READ_LONG_SIDE)?),
        }
    }
}

#[derive(Debug, thiserror::Error)]
enum Undrawn {
    #[error("there is no picture of this page")]
    NoPicture,
    #[error(transparent)]
    Page(#[from] reader::PageError),
    #[error("the picture could not be decoded or written as JPEG: {0}")]
    Picture(#[from] reader::ImageError),
    #[error(transparent)]
    Stopped(#[from] Stopped),
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct PagesRead {
    pub(crate) pages: Vec<PageRead>,
    pub(crate) stopped: Option<AskError>,
    pub(crate) observed: Vec<Observation>,
    pub(crate) drawn: usize,
}

pub(crate) fn calls(observed: &[Observation]) -> impl Iterator<Item = &Call> {
    observed.iter().filter_map(|observation| observation.call.as_ref())
}

#[derive(Debug, Clone)]
pub(crate) struct Understander {
    pub(crate) asker: Provider,
    pub(crate) models: Models,
    pub(crate) limits: Limits,
    pub(crate) room: Room,
}

#[derive(Debug)]
struct Pace {
    slots: Semaphore,
    stopped: AtomicBool,
}

impl Pace {
    fn new(at_once: usize) -> Self {
        Self { slots: Semaphore::new(at_once), stopped: AtomicBool::new(false) }
    }

    async fn ask<T>(&self, asking: impl Future<Output = Asked<T>>) -> Option<Asked<T>> {
        let slot = self.slots.acquire().await.ok()?;
        if self.stopped.load(Ordering::Relaxed) {
            return None;
        }
        let asked = asking.await;
        drop(slot);
        self.stopped.fetch_or(asked.outcome.as_ref().is_err_and(AskError::worth_asking_again_later), Ordering::Relaxed);
        Some(asked)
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
    _held: Claim,
}

impl Understander {
    #[cfg(test)]
    pub(crate) async fn pages(&self, pictures: Pictures, read: &[Page], earlier: Vec<PageRead>) -> PagesRead {
        self.pages_told(pictures, read, earlier, &|_| {}).await
    }

    pub(crate) async fn pages_told(&self, pictures: Pictures, read: &[Page], earlier: Vec<PageRead>, tell: &(dyn Fn(&PageRead) + Sync)) -> PagesRead {
        let mut pages: Vec<PageRead> = read
            .iter()
            .map(|page| {
                let mut kept = by_rule(page).keeping_what_is_current(earlier.iter().find(|known| known.page == page.number));
                if !self.models.decides && kept.look.is_none() {
                    kept.looked(look::routed_by_rule(page));
                }
                kept.routed()
            })
            .collect();
        let done = |holds: &dyn Fn(&PageRead) -> bool| pages.iter().filter(|page| holds(page)).count();
        let allowed = |most: usize, holds: &dyn Fn(&PageRead) -> bool| Allowance(AtomicUsize::new(most.saturating_sub(done(holds))));
        let transcripts = allowed(self.limits.transcribed_pages, &|page| page.transcript.is_some());
        let descriptions = allowed(self.limits.described_pages, &|page| page.depiction.is_some());
        let pace = Pace::new(self.limits.at_once.max(1));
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
        let to_look = self.models.decides && page.look.is_none();
        let to_read = match page.look.map(|look| look.reading) {
            Some(Reading::Transcribe) => page.transcript.is_none(),
            Some(Reading::Describe) => page.depiction.is_none(),
            Some(Reading::None) | None => false,
        };
        page.not_read.is_none() && (to_look || to_read)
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
            let Some(drawn) = pictures.drawn(&self.room, page.page, Some(self.limits.look_long_side)).await else {
                page.not_read = Some(NotRead::Undrawable);
                let page = page.routed();
                tell(&page);
                return (page, step);
            };
            step.drawn += 1;
            let looking = look::look(&self.asker, &self.models.decision, own, drawn.look.clone());
            let Some(asked) = pace.ask(looking).await else { return (page, step) };
            let described = matches!(pictures, Pictures::Picture(_));
            let looked = step.took(asked, &mut page, NotRead::VisionFailed, |page, mut seen| {
                if described && seen.reading == Reading::None {
                    seen.reading = Reading::Describe;
                }
                page.looked(seen);
            });
            if !looked {
                return (page, step);
            }
            page = page.routed();
            tell(&page);
            picture = Some(drawn);
        }
        let reading = page.look.map(|look| look.reading).filter(|_| page.not_read.is_none());
        let (allowance, over) = match reading {
            Some(Reading::Transcribe) if page.transcript.is_none() => (transcripts, NotRead::TranscriptionCap),
            Some(Reading::Describe) if page.depiction.is_none() => (descriptions, NotRead::RenderCap),
            Some(Reading::None | Reading::Transcribe | Reading::Describe) | None => return (page, step),
        };
        if !allowance.take() {
            page.not_read = Some(over);
            tell(&page);
            return (page, step);
        }
        let picture = match picture {
            Some(picture) => picture,
            None => match pictures.drawn(&self.room, page.page, None).await {
                Some(drawn) => {
                    step.drawn += 1;
                    drawn
                }
                None => {
                    page.not_read = Some(NotRead::Undrawable);
                    tell(&page);
                    return (page, step);
                }
            },
        };
        let read = if reading == Some(Reading::Transcribe) {
            let transcribing = transcribe::transcribe(&self.asker, &self.models.transcription, picture.read.clone());
            let Some(asked) = pace.ask(transcribing).await else { return (page, step) };
            step.took(asked, &mut page, NotRead::TranscriptionFailed, |page, text| page.transcribed(text.unwrap_or_default()))
        } else {
            let lettered = look::OwnText::of(own).usable();
            let describing = describe::describe(&self.asker, &self.models.vision, own, lettered, picture.read.clone());
            let Some(asked) = pace.ask(describing).await else { return (page, step) };
            step.took(asked, &mut page, NotRead::VisionFailed, |page, depiction| page.described(depiction))
        };
        if read {
            tell(&page);
        }
        (page, step)
    }

    pub(crate) async fn document(&self, file_name: &str, words: &[PageWords], known_topics: &[String]) -> Asked<Understood> {
        document::understand(&self.asker, &self.models.text, file_name, words, known_topics).await
    }

    pub(crate) async fn permit(&self, words: &[PageWords]) -> Asked<Option<PermitRecord>> {
        document::permit(&self.asker, &self.models.text, words).await
    }

    #[cfg(test)]
    pub(crate) async fn relation(&self, new: &relate::Version, candidates: &[relate::Version]) -> Asked<Option<relate::Relation>> {
        relate::relate(&self.asker, &self.models.text, new, candidates).await
    }
}

fn by_rule(page: &Page) -> PageRead {
    let printed = title_block::printed(page);
    let mut read = PageRead {
        page: page.number,
        look: None,
        title_block: printed.title_block,
        title_block_frame: printed.frame,
        transcript: None,
        depiction: None,
        not_read: None,
        versions: Versions::default(),
    };
    if let Some(settled) = look::settled_by_rule(page) {
        read.looked(settled);
    }
    read
}

#[cfg(test)]
pub(crate) const RAISE_THE_VERSION: &str = "what this step asks, or how its answer is judged, changed: when the answers it stored are out of date, \
raise the step's VERSION so that reading a document again asks them again, then pin the version and digest shown here";

#[cfg(test)]
pub(crate) fn pinned(version: u32, decided_by: &[&str]) -> (u32, String) {
    use sha2::{Digest as _, Sha256};
    (version, hex::encode(Sha256::digest(decided_by.join("\u{1f}").as_bytes())))
}

#[cfg(test)]
#[derive(Debug, Clone, PartialEq, Serialize)]
pub(crate) struct SheetRow {
    pub(crate) page: u32,
    pub(crate) kind: Option<look::PageKind>,
    pub(crate) view: Option<look::View>,
    pub(crate) storey: Option<look::Storey>,
    pub(crate) drawing_number: Option<String>,
    pub(crate) revision_index: Option<String>,
    pub(crate) scale: Option<String>,
    pub(crate) title_block: Option<Frame>,
}

#[cfg(test)]
impl PageRead {
    pub(crate) fn sheet_row(&self) -> Option<SheetRow> {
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
        PageRead {
            page: number,
            look,
            title_block: TitleBlock::default(),
            title_block_frame: None,
            transcript: None,
            depiction: None,
            not_read: None,
            versions: Versions::default(),
        }
    }

    #[test]
    fn a_page_nobody_looked_at_counts_as_not_read_and_not_as_text() {
        let understanding = Understanding { pages: vec![page(1, Some(Reading::None)), page(2, None)], document: None, permit: None };
        let coverage = understanding.coverage();
        assert_eq!((coverage.pages, coverage.text, coverage.not_read), (2, 1, 1));
    }

    #[test]
    fn what_an_older_read_kept_in_its_row_still_decodes() -> Result<(), serde_json::Error> {
        let kept = r#"{"coverage": {"pages": 3, "text": 2, "transcribed": 0, "drawings": 1, "drawings_read": 1, "not_read": 0, "render_cap": 0,
            "vision_failed": 0, "transcription_failed": 0, "transcription_cap": 0}, "sheet": null, "document": null, "permit": null}"#;
        let learned: Learned = serde_json::from_str(kept)?;
        assert_eq!(learned.coverage, Coverage { pages: 3, text: 2, drawings: 1, drawings_read: 1, ..Coverage::default() });
        Ok(())
    }
}
