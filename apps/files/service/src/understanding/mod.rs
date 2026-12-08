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
use futures::future::Either;
use futures::{Stream, StreamExt, stream};
use look::{LOOK_JPEG_QUALITY, LOOK_LONG_SIDE, PageKind, PageLook, Reading, View};
use model::{Asked, Models};
use reader::{Page, Pdf, Raster};
use serde::{Deserialize, Serialize};
use std::pin::pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};
use title_block::{Frame, TitleBlock};
use tokio::sync::{Semaphore, mpsc};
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
}

impl Default for Limits {
    fn default() -> Self {
        Self { described_pages: 20, transcribed_pages: 500, at_once: 8, look_long_side: LOOK_LONG_SIDE }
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
}

#[derive(Debug, Clone, PartialEq)]
pub struct PagesRead {
    pub pages: Vec<PageRead>,
    pub stopped: Option<AskError>,
    pub observed: Vec<Observation>,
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
enum Stepped<T> {
    Asked(Asked<T>),
    Undrawable,
    Skipped,
}

#[derive(Debug, Default)]
struct Run {
    observed: Vec<Observation>,
    stopped: Option<AskError>,
}

impl Run {
    fn take<T>(&mut self, (number, step): (u32, Stepped<T>), pages: &mut [PageRead], failed: NotRead, keep: impl Fn(&mut PageRead, T)) -> Option<PageRead> {
        let page = pages.iter_mut().find(|page| page.page == number)?;
        let asked = match step {
            Stepped::Asked(asked) => asked,
            Stepped::Undrawable => {
                page.not_read = Some(NotRead::Undrawable);
                return Some(page.clone());
            }
            Stepped::Skipped => return None,
        };
        self.observed.extend(asked.observed);
        match asked.outcome {
            Ok(answer) => keep(page, answer),
            Err(error) if error.worth_asking_again_later() => {
                self.stopped = self.stopped.take().or(Some(error));
                return None;
            }
            Err(_) => page.not_read = Some(failed),
        }
        Some(page.clone())
    }
}

impl Understander {
    pub async fn pages(&self, pictures: Pictures, read: &[Page], earlier: Vec<PageRead>, answered: &mpsc::UnboundedSender<PageRead>) -> PagesRead {
        let mut run = Run::default();
        let stop = AtomicBool::new(false);
        let mut pages: Vec<PageRead> =
            read.iter().map(|page| earlier.iter().find(|known| known.page == page.number).cloned().unwrap_or_else(|| by_rule(page))).collect();
        let own = |number: u32| read.iter().find(|page| page.number == number);

        if !self.models.decides {
            for page in pages.iter_mut().filter(|page| page.look.is_none() && page.not_read.is_none()) {
                page.look = own(page.page).map(look::routed_by_rule);
            }
        }
        let unlooked: Vec<u32> =
            pages.iter().filter(|page| self.models.decides && page.look.is_none() && page.not_read.is_none()).map(|page| page.page).collect();
        let looks = self.each(&pictures, &stop, unlooked, self.limits.look_long_side, LOOK_JPEG_QUALITY, |number, picture| async move {
            let page = own(number)?;
            Some(look::look(&self.asker, &self.models.decision, page, &page.text(), picture).await)
        });
        let described = matches!(pictures, Pictures::Picture(_));
        let mut looks = pin!(looks);
        while let Some(step) = looks.next().await {
            let looked = run.take(step, &mut pages, NotRead::VisionFailed, |page, mut seen| {
                if described && seen.reading == Reading::None {
                    seen.reading = Reading::Describe;
                }
                page.look = Some(seen);
            });
            if let Some(page) = looked {
                answered.send(page).ok();
            }
        }
        if run.stopped.is_some() {
            return PagesRead { pages, stopped: run.stopped, observed: run.observed };
        }

        let wanting = |pages: &[PageRead], reading: Reading| -> Vec<u32> {
            let unread = |page: &&PageRead| page.transcript.is_none() && page.depiction.is_none() && page.not_read.is_none();
            pages.iter().filter(unread).filter(|page| page.look.is_some_and(|look| look.reading == reading)).map(|page| page.page).collect()
        };
        let done = |pages: &[PageRead], holds: &dyn Fn(&PageRead) -> bool| pages.iter().filter(|page| holds(page)).count();
        let mut to_transcribe = wanting(&pages, Reading::Transcribe);
        let mut to_describe = wanting(&pages, Reading::Describe);
        let over_transcribed =
            to_transcribe.split_off(self.limits.transcribed_pages.saturating_sub(done(&pages, &|page| page.transcript.is_some())).min(to_transcribe.len()));
        let over_described =
            to_describe.split_off(self.limits.described_pages.saturating_sub(done(&pages, &|page| page.depiction.is_some())).min(to_describe.len()));
        for page in &mut pages {
            if over_transcribed.contains(&page.page) {
                page.not_read = Some(NotRead::TranscriptionCap);
            }
            if over_described.contains(&page.page) {
                page.not_read = Some(NotRead::RenderCap);
            }
        }

        let transcripts = self.each(&pictures, &stop, to_transcribe, READ_LONG_SIDE, READ_JPEG_QUALITY, |_, picture| async move {
            Some(transcribe::transcribe(&self.asker, &self.models.transcription, picture).await)
        });
        let descriptions = self.each(&pictures, &stop, to_describe, READ_LONG_SIDE, READ_JPEG_QUALITY, |number, picture| async move {
            let page = own(number)?;
            Some(describe::describe(&self.asker, &self.models.vision, page, look::OwnText::of(page).usable(), picture).await)
        });
        let mut read_and_seen = pin!(stream::select(transcripts.map(Either::Left), descriptions.map(Either::Right)));
        while let Some(step) = read_and_seen.next().await {
            let done = match step {
                Either::Left(step) => run.take(step, &mut pages, NotRead::TranscriptionFailed, |page, text| page.transcript = Some(text.unwrap_or_default())),
                Either::Right(step) => run.take(step, &mut pages, NotRead::VisionFailed, |page, depiction| page.depiction = Some(depiction)),
            };
            if let Some(page) = done {
                answered.send(page).ok();
            }
        }
        PagesRead { pages, stopped: run.stopped, observed: run.observed }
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

    fn each<'a, T, Asking>(
        &'a self,
        pictures: &'a Pictures,
        stop: &'a AtomicBool,
        numbers: Vec<u32>,
        long_side: u32,
        quality: u8,
        ask: impl Fn(u32, Vec<u8>) -> Asking + 'a,
    ) -> impl Stream<Item = (u32, Stepped<T>)> + 'a
    where
        Asking: Future<Output = Option<Asked<T>>> + 'a,
        T: 'a,
    {
        let ask = Arc::new(ask);
        let steps = numbers.into_iter().map(move |number| {
            let ask = Arc::clone(&ask);
            async move {
                if stop.load(Ordering::Relaxed) {
                    return (number, Stepped::Skipped);
                }
                let pictures = pictures.clone();
                let turn = Arc::clone(&DRAWING_AT_ONCE).acquire_owned().await;
                let drawing = tokio::task::spawn_blocking(move || {
                    let picture = pictures.draw(number, long_side).and_then(|raster| raster.jpeg(quality).ok());
                    drop(turn);
                    picture
                });
                let drawn = drawing.await;
                let Some(picture) = drawn.ok().flatten() else { return (number, Stepped::Undrawable) };
                let Some(asked) = ask(number, picture).await else { return (number, Stepped::Skipped) };
                if asked.outcome.as_ref().is_err_and(AskError::worth_asking_again_later) {
                    stop.store(true, Ordering::Relaxed);
                }
                (number, Stepped::Asked(asked))
            }
        });
        stream::iter(steps).buffer_unordered(self.limits.at_once.max(1))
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
