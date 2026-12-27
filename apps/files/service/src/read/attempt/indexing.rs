use super::screening::{Check, produced};
use super::trouble::{database_trouble, embed_trouble, index_trouble, joined};
use super::{Hands, counted};
use crate::domain::{Document, Outcome};
use crate::outside::embedding;
use crate::outside::index::{Collection, Entry, Others};
use crate::outside::provider::AskError;
use crate::read::understanding::{Learned, PageRead, Progress, transcribe};
use futures::{FutureExt, StreamExt, stream};
use passages::{Drawn, Label, Passage, Source, cut_named, drawings};
use reader::Page;
use std::collections::{BTreeMap, HashMap};
use std::ops::Range;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use tokio::sync::{mpsc, watch};
use tokio::time::{Duration, Instant};
use tracing::{info, warn};

const FIRST_BATCH: usize = 16;

const LATER_BATCH: usize = 64;

const BATCHES_AT_ONCE: usize = 4;

const TOLD_AT_MOST_EVERY: Duration = Duration::from_secs(1);

#[derive(Debug, Default)]
pub(super) struct Shown {
    pub(super) passages: Vec<Passage>,
    pub(super) vectors: Embedded,
    started: bool,
}

pub(super) struct Streaming<'a> {
    pub(super) document: &'a Document,
    pub(super) hands: &'a Hands,
    pub(super) check: &'a Check,
    pub(super) count: usize,
    pub(super) so_far: BTreeMap<u32, PageRead>,
    pub(super) summary: watch::Receiver<bool>,
}

impl Streaming<'_> {
    pub(super) async fn run(mut self, streams: bool, first: Vec<Passage>, mut seen: mpsc::UnboundedReceiver<PageRead>) -> Result<Shown, Outcome> {
        let mut shown = Shown::default();
        if !first.is_empty() {
            self.first(&mut shown, first).await?;
        }
        let mut drawings = streams;
        let (mut told, mut untold, mut summary_open) = (None::<Instant>, streams, true);
        loop {
            let pause = told.map_or(Duration::ZERO, |at| TOLD_AT_MOST_EVERY.saturating_sub(at.elapsed()));
            tokio::select! {
                page = seen.recv() => match page {
                    Some(page) => {
                        if drawings && page.depiction.is_some() {
                            drawings = self.drawing(&mut shown, &page).await;
                        }
                        self.so_far.insert(page.page, page);
                        untold = true;
                    }
                    None => break,
                },
                changed = self.summary.changed(), if summary_open => {
                    summary_open = changed.is_ok();
                    untold = true;
                }
                () = tokio::time::sleep(pause), if untold => {
                    self.tell(&shown).await;
                    (told, untold) = (Some(Instant::now()), false);
                }
            }
        }
        if untold {
            self.tell(&shown).await;
        }
        Ok(shown)
    }

    async fn tell(&self, shown: &Shown) {
        let progress = Progress::of(self.so_far.values(), !*self.summary.borrow());
        let passages = shown.started.then_some(counted(shown.passages.len()));
        match self.hands.db.progressed(self.document, passages, &progress).await {
            Ok(_) => self.hands.news.spread(),
            Err(error) => warn!(document = %self.document.id.0, %error, "how far the read has come was not kept"),
        }
    }

    async fn first(&self, shown: &mut Shown, passages: Vec<Passage>) -> Result<(), Outcome> {
        let texts = embedded_texts(self.document, &passages);
        let mut batches = Vec::new();
        let (mut start, mut size) = (0, FIRST_BATCH);
        while start < texts.len() {
            let end = (start + size).min(texts.len());
            batches.push(start..end);
            (start, size) = (end, LATER_BATCH);
        }
        let (texts, stopped) = (&texts, &AtomicBool::new(false));
        let embed = |range: Range<usize>| async move {
            if stopped.load(Ordering::Relaxed) {
                return None;
            }
            Some((range.clone(), self.hands.embedder.embed(texts.get(range).unwrap_or_default()).await))
        };
        let embedding: Vec<_> = batches.into_iter().map(|range| embed(range).boxed()).collect();
        let mut arriving = stream::iter(embedding).buffer_unordered(BATCHES_AT_ONCE).filter_map(std::future::ready);
        let mut vectors: Vec<Option<Vec<f32>>> = vec![None; passages.len()];
        let mut trouble = None;
        while let Some((range, embedded)) = arriving.next().await {
            if trouble.is_some() {
                continue;
            }
            match self.arrived(shown, passages.get(range.clone()).unwrap_or_default(), range.start, embedded).await {
                Ok(embedded) => {
                    for (at, vector) in range.zip(embedded) {
                        if let Some(slot) = vectors.get_mut(at) {
                            *slot = Some(vector);
                        }
                    }
                }
                Err(outcome) => {
                    stopped.store(true, Ordering::Relaxed);
                    trouble = Some(outcome);
                }
            }
        }
        if let Some(outcome) = trouble {
            return Err(outcome);
        }
        shown.vectors = vectors.into_iter().flatten().collect();
        shown.passages = passages;
        Ok(())
    }

    async fn arrived(
        &self,
        shown: &mut Shown,
        passages: &[Passage],
        from: usize,
        embedded: Result<embedding::Embedded, AskError>,
    ) -> Result<Embedded, Outcome> {
        let embedded = embedded.map_err(|error| embed_trouble(self.document, error))?;
        info!(document = %self.document.id.0, passages = passages.len(), tokens = embedded.tokens(), cost_usd = embedded.cost_usd(), "passages embedded");
        self.write(shown, passages, embedded.vectors.clone(), from).await?;
        Ok(embedded.vectors)
    }

    async fn drawing(&self, shown: &mut Shown, page: &PageRead) -> bool {
        let passages = drawings_of(self.document, page);
        if let Check::Rules(rules) = self.check {
            let said = produced(std::slice::from_ref(page)).1;
            if !rules.screen(&[], &said).is_empty() {
                return false;
            }
        }
        let embedded = match self.hands.embedder.embed(&embedded_texts(self.document, &passages)).await {
            Ok(embedded) => embedded,
            Err(error) => {
                warn!(document = %self.document.id.0, %error, "the description of a page waits for the end of the read");
                return true;
            }
        };
        info!(document = %self.document.id.0, passages = passages.len(), tokens = embedded.tokens(), cost_usd = embedded.cost_usd(), "passages embedded");
        let from = shown.passages.len();
        if self.write(shown, &passages, embedded.vectors.clone(), from).await.is_err() {
            return false;
        }
        shown.passages.extend(passages);
        shown.vectors.extend(embedded.vectors);
        true
    }

    async fn write(&self, shown: &mut Shown, passages: &[Passage], vectors: Embedded, from: usize) -> Result<(), Outcome> {
        let (document, hands) = (self.document, self.hands);
        let others = if shown.started { Others::Kept } else { Others::Removed };
        if !shown.started {
            hands.db.showing(document).await.map_err(|error| database_trouble(document, &error))?;
        }
        hands.index.write(entry(document, None), passages, vectors, from, others).await.map_err(|error| index_trouble(document, &error))?;
        if !shown.started {
            shown.started = true;
            hands.db.shown_so_far(document, counted(self.count), counted(passages.len())).await.map_err(|error| database_trouble(document, &error))?;
            hands.news.spread();
        }
        Ok(())
    }
}

fn embedded_texts(document: &Document, passages: &[Passage]) -> Vec<String> {
    let class = document.reading.0.facts.doc_class.as_deref();
    passages.iter().map(|passage| passage.embedded(&document.name, class)).collect()
}

pub(super) fn drawn(seen: &[PageRead]) -> Vec<Drawn> {
    let drawn = seen.iter().flat_map(|page| {
        let regions = page.depiction.iter().flat_map(|seen| seen.passages());
        regions.map(|region| Drawn {
            page: page.page,
            text: region.text,
            kind: region.drawing_type,
            scale: region.drawing_scale,
            data: region.drawing_data.to_string(),
        })
    });
    drawn.collect()
}

fn drawings_of(document: &Document, page: &PageRead) -> Vec<Passage> {
    let label = Label { file_name: &document.name, doc_class: document.reading.0.facts.doc_class.as_deref() };
    drawings(drawn(std::slice::from_ref(page)), label)
}

pub(super) async fn cut(document: &Document, read: Arc<Vec<Page>>, seen: &[PageRead]) -> Result<Vec<Passage>, Outcome> {
    let (name, class) = (document.name.clone(), document.reading.0.facts.doc_class.clone());
    let source = match Collection::of(document.scope.as_str()) {
        Collection::Corpus => Source::Law,
        Collection::Office => Source::Office,
    };
    let transcripts: Vec<Option<String>> = seen.iter().map(|page| page.transcript.clone()).collect();
    let drawn = drawn(seen);
    let cutting = tokio::task::spawn_blocking(move || {
        let label = Label { file_name: &name, doc_class: class.as_deref() };
        let transcribed =
            |(page, transcript): (&Page, &Option<String>)| transcript.as_ref().map_or_else(|| page.clone(), |text| transcribe::as_page(page, text));
        let replaced: Vec<Page> = if transcripts.iter().any(Option::is_some) { read.iter().zip(&transcripts).map(transcribed).collect() } else { Vec::new() };
        let mut passages = cut_named(if replaced.is_empty() { &read } else { &replaced }, source, label);
        passages.extend(drawings(drawn, label));
        passages
    });
    joined(document, cutting.await)
}

type Embedded = Vec<Vec<f32>>;

pub(super) async fn indexed(
    document: &Document,
    hands: &Hands,
    passages: &[Passage],
    known: Option<(Vec<Passage>, Embedded)>,
    learned: Option<&Learned>,
) -> Result<(), Outcome> {
    let texts = embedded_texts(document, passages);
    let (known_passages, known_vectors) = known.unwrap_or_default();
    let mut known: HashMap<String, Vec<f32>> = embedded_texts(document, &known_passages).into_iter().zip(known_vectors).collect();
    if document.shows_vectors_worth_keeping() {
        let stored = hands.index.stored_vectors(entry(document, learned), passages).await.map_err(|error| index_trouble(document, &error))?;
        known.extend(texts.iter().zip(stored).filter_map(|(text, vector)| Some((text.clone(), vector?))));
    }
    let new: Vec<String> = texts.iter().filter(|text| !known.contains_key(*text)).cloned().collect();
    let embedded = hands.embedder.embed(&new).await.map_err(|error| embed_trouble(document, error))?;
    let kept = texts.len().saturating_sub(new.len());
    info!(document = %document.id.0, passages = new.len(), kept, tokens = embedded.tokens(), cost_usd = embedded.cost_usd(), "passages embedded");
    known.extend(new.into_iter().zip(embedded.vectors));
    let vectors: Embedded = texts.iter().filter_map(|text| known.get(text).cloned()).collect();
    hands.db.showing(document).await.map_err(|error| database_trouble(document, &error))?;
    hands.index.replace(entry(document, learned), passages, vectors).await.map_err(|error| index_trouble(document, &error))?;
    Ok(())
}

pub(super) fn entry<'a>(document: &'a Document, learned: Option<&'a Learned>) -> Entry<'a> {
    Entry {
        id: document.id,
        org: &document.org,
        scope: &document.scope,
        name: &document.name,
        folder: &document.folder,
        size: document.size,
        sha256: &document.sha256,
        facts: &document.reading.0.facts,
        learned,
    }
}
