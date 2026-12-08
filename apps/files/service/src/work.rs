use crate::api::{Checked, Screened, Screening};
use crate::db::{Db, DbError};
use crate::domain::{Document, Failure, Outcome, PageText, Waiting};
use crate::embedding::{EmbedError, Embedder};
use crate::form::{Forms, pdf_key};
use crate::index::{Collection, Entry, Index, IndexError, Licence, Others};
use crate::key::OfficeKeys;
use crate::kind::{self, Kind};
use crate::observe::{FileRead, Tracer};
use crate::passage::{self, Drawn, Label, Passage, Source};
use crate::picture::thumbnail_key;
use crate::screen::{self, Rules};
use crate::spend;
use crate::store::{Store, StoreError};
use crate::understanding::document::{PageWords, PermitRecord, Understood};
use crate::understanding::model::{AskError, Asked, Observation};
use crate::understanding::{PageRead, PagesRead, Pictures, Progress, Understander, Understanding, calls, look, transcribe};
use bytes::Bytes;
use futures::{FutureExt, StreamExt, stream};
use reader::{Ink, OpenError, Page, Pdf, Raster};
use serde_json::Value;
use sqlx::types::Json;
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use time::OffsetDateTime;
use tokio::sync::{Notify, mpsc, watch};
use tokio::time::{Duration, Instant};
use tracing::{info, warn};

const KNOWN_TOPICS: i64 = 200;
const FIRST_BATCH: usize = 16;
const LATER_BATCH: usize = 64;
const BATCHES_AT_ONCE: usize = 4;
const TOLD_AT_MOST_EVERY: Duration = Duration::from_secs(1);

#[derive(Debug, Clone)]
pub struct Hands {
    pub db: Db,
    pub store: Store,
    pub embedder: Embedder,
    pub index: Index,
    pub understander: Understander,
    pub tracer: Option<Tracer>,
    pub forms: Forms,
    pub office: Option<OfficeKeys>,
    pub news: Arc<Notify>,
}

pub async fn run(document: &Document, hands: &Hands) -> Outcome {
    let office = hands.office.as_ref().filter(|_| Collection::of(document.scope.as_str()) == Collection::Office);
    let own = match office {
        Some(keys) => keys.understander(&document.org, &hands.understander).await,
        None => None,
    };
    let keyed = own.map(|understander| Hands { understander, ..hands.clone() });
    let hands = keyed.as_ref().unwrap_or(hands);
    spend::booked(&hands.db, office.is_some(), document, async {
        match attempted(document, hands).await {
            outcome @ (Outcome::Failed(_) | Outcome::Held(_)) => withdrawn(document, hands, outcome).await,
            outcome => outcome,
        }
    })
    .await
}

pub async fn failed(document: &Document, hands: &Hands, failure: Failure) -> Outcome {
    withdrawn(document, hands, Outcome::Failed(failure)).await
}

async fn withdrawn(document: &Document, hands: &Hands, outcome: Outcome) -> Outcome {
    let shown_elsewhere = document.shown.as_ref().filter(|shown| **shown != document.scope);
    for scope in [Some(&document.scope), shown_elsewhere].into_iter().flatten() {
        if let Err(error) = hands.index.remove(scope, document.id).await {
            warn!(document = %document.id.0, %error, outcome = outcome.name(), "a document that may not be found is still shown by the index");
            return Outcome::Later(Waiting::IndexUnreachable);
        }
    }
    outcome
}

async fn attempted(document: &Document, hands: &Hands) -> Outcome {
    let stays = document.searchable() && document.shown.as_ref() == Some(&document.scope);
    if let Some(shown) = document.shown.as_ref().filter(|_| !stays)
        && let Err(error) = hands.index.remove(shown, document.id).await
    {
        return index_trouble(document, &error);
    }
    if document.gone {
        return Outcome::Dropped;
    }
    if !document.searchable() {
        return Outcome::Kept;
    }
    if document.fully_read() && document.screened_with.as_ref().is_some_and(|with| with.0 == document.reading.0.screening) {
        return match hands.index.place(entry(document)).await {
            Ok(()) => Outcome::Placed,
            Err(error) => index_trouble(document, &error),
        };
    }
    let started = OffsetDateTime::now_utc();
    let mut observed = Vec::new();
    let outcome = read(document, hands, &mut observed).await.unwrap_or_else(|stopped| stopped);
    if !observed.is_empty() {
        let cost_usd: f64 = calls(&observed).filter_map(|call| call.cost_usd).sum();
        info!(document = %document.id.0, outcome = outcome.name(), asked = observed.len(), cost_usd, "models were asked about the file");
    }
    if let Some(tracer) = hands.tracer.as_ref().filter(|_| !observed.is_empty()) {
        let reading = FileRead {
            document: document.id,
            file: document.file,
            started,
            ended: OffsetDateTime::now_utc(),
            outcome: outcome.name(),
            observed: &observed,
            words_stay_out: document.reading.0.facts.licence == Some(Licence::Licensed),
        };
        if let Err(error) = tracer.tell(reading).await {
            warn!(document = %document.id.0, %error, "the trace of this file read was not stored");
        }
    }
    outcome
}

#[derive(Debug)]
enum Check {
    Unchecked,
    Released,
    Rules(Box<Rules>),
}

fn check(document: &Document) -> Result<Check, Outcome> {
    match &document.reading.0.screening {
        Screening::Off => Ok(Check::Unchecked),
        Screening::Released { sha256 } if screen::releases(sha256, &document.sha256) => Ok(Check::Released),
        Screening::Released { .. } => Err(Outcome::Failed(Failure::Refused)),
        Screening::Policy(policy) => match Rules::of(policy) {
            Ok(Some(rules)) => Ok(Check::Rules(Box::new(rules))),
            Ok(None) => Ok(Check::Unchecked),
            Err(error) => {
                warn!(document = %document.id.0, %error, "the screening policy cannot be used, so the file is not read");
                Err(Outcome::Failed(Failure::Refused))
            }
        },
    }
}

fn held(
    document: &Document,
    rules: &Rules,
    stream: &[screen::PageText],
    beside: &[screen::PageText],
    checked: Checked,
    after_model: bool,
) -> Result<(), Outcome> {
    let reasons = rules.screen(stream, beside);
    if reasons.is_empty() {
        return Ok(());
    }
    info!(document = %document.id.0, reasons = reasons.len(), after_model, "the file holds what the office screens for and is held");
    Err(Outcome::Held(screen::verdict(&hex::encode(&document.sha256.0), reasons, checked, after_model)))
}

fn strings(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::String(text) => out.push(text.clone()),
        Value::Array(items) => items.iter().for_each(|item| strings(item, out)),
        Value::Object(fields) => fields.values().for_each(|field| strings(field, out)),
        Value::Null | Value::Bool(_) | Value::Number(_) => {}
    }
}

fn produced(pages: &[PageRead]) -> (Vec<screen::PageText>, Vec<screen::PageText>) {
    let transcribed = pages.iter().filter_map(|page| Some(screen::PageText { page: page.page, text: page.transcript.clone()? }));
    let described = pages.iter().filter_map(|page| {
        let mut said = Vec::new();
        strings(&serde_json::to_value(page.depiction.as_ref()?).ok()?, &mut said);
        Some(screen::PageText { page: page.page, text: said.join("\n") })
    });
    (transcribed.collect(), described.collect())
}

async fn read(document: &Document, hands: &Hands, observed: &mut Vec<Observation>) -> Result<Outcome, Outcome> {
    let check = check(document)?;
    let Opened { pages: read, count, pictures } = opened(document, hands).await?;
    let settled = read.iter().all(|page| look::settled_by_rule(page).is_some());
    if let Check::Rules(rules) = &check {
        let own: Vec<screen::PageText> = read.iter().map(|page| screen::PageText { page: page.number, text: page.text() }).collect();
        held(document, rules, &own, &[], if settled { Checked::Full } else { Checked::Partial }, false)?;
    }
    let read = Arc::new(read);
    let office = Collection::of(document.scope.as_str()) == Collection::Office;
    let asks = office || !settled;
    let streams = asks && !document.shows_this_file();
    let first = if streams { cut(document, Arc::clone(&read), &[]).await? } else { Vec::new() };

    let mut earlier = hands.db.pages_read(document.file).await.map_err(|error| database_trouble(document, &error))?;
    earlier.iter_mut().for_each(|page| page.not_read = None);
    let so_far: BTreeMap<u32, PageRead> = earlier.iter().map(|page| (page.page, page.clone())).collect();
    let (seen_page, seen) = mpsc::unbounded_channel();
    let reading = {
        let (read, understander) = (Arc::clone(&read), &hands.understander);
        async move {
            let tell = move |page: &PageRead| drop(seen_page.send(page.clone()));
            understander.pages_told(pictures, &read, earlier, &tell).await
        }
    };
    let (summary_done, summary) = watch::channel(!office);
    let mut summary_seen = Vec::new();
    let summarising = async {
        if !(office && settled) {
            return None;
        }
        let words: Vec<PageWords> = read.iter().map(|page| PageWords { number: page.number, text: page.text() }).collect();
        let summary = summarised(document, hands, &words, &mut summary_seen).await;
        drop(summary_done.send(true));
        Some(summary)
    };
    let streaming = Streaming { document, hands, check: &check, count, so_far, summary }.run(streams, first, seen);
    let (pages_read, shown, summarised_early) = tokio::join!(reading, streaming, summarising);
    observed.extend(summary_seen);
    let PagesRead { pages, stopped, observed: asked, drawn } = pages_read;
    observed.extend(asked);
    info!(document = %document.id.0, drawn, "pages were drawn for the models");
    let (transcribed, described) = produced(&pages);
    if let Check::Rules(rules) = &check {
        held(document, rules, &transcribed, &described, Checked::Partial, true)?;
    }
    let screened = match check {
        Check::Unchecked => Screened::Unchecked,
        Check::Released => Screened::Released,
        Check::Rules(_) if transcribed.is_empty() && described.is_empty() => Screened::Clean,
        Check::Rules(_) => Screened::Partial,
    };
    let mut understanding = Understanding { pages, document: None, permit: None };
    let words = understanding.words(&read);
    hands.db.keep_pages(document.file, &kept(count, &read, &understanding, &words)).await.map_err(|error| database_trouble(document, &error))?;
    let shown = shown?;
    if let Some(error) = stopped {
        return Err(later(document, &error));
    }
    (understanding.document, understanding.permit) = match summarised_early {
        Some(summary) => summary?,
        None if office => summarised(document, hands, &words, observed).await?,
        None => (None, None),
    };

    let passages = cut(document, read, &understanding.pages).await?;
    if !shown.started || shown.passages != passages {
        indexed(document, hands, &passages, Some((shown.passages, shown.vectors))).await?;
    }
    Ok(Outcome::Searchable { pages: count as i32, passages: passages.len() as i32, screened, learned: Box::new(understanding.learned()) })
}

type Summary = (Option<Understood>, Option<PermitRecord>);

async fn summarised(document: &Document, hands: &Hands, words: &[PageWords], observed: &mut Vec<Observation>) -> Result<Summary, Outcome> {
    if words.iter().all(|page| page.text.trim().is_empty()) {
        return Ok((None, None));
    }
    let topics = hands.db.topics(&document.org, KNOWN_TOPICS).await.map_err(|error| database_trouble(document, &error))?;
    let understood = answered(hands.understander.document(&document.name, words, &topics).await, observed, document)?;
    let permit = match understood.as_ref().is_some_and(|known| known.facts.is_a_notice()) {
        true => answered(hands.understander.permit(words).await, observed, document)?.flatten(),
        false => None,
    };
    Ok((understood, permit))
}

#[derive(Debug, Default)]
struct Shown {
    passages: Vec<Passage>,
    vectors: Embedded,
    started: bool,
}

struct Streaming<'a> {
    document: &'a Document,
    hands: &'a Hands,
    check: &'a Check,
    count: usize,
    so_far: BTreeMap<u32, PageRead>,
    summary: watch::Receiver<bool>,
}

impl Streaming<'_> {
    async fn run(mut self, streams: bool, first: Vec<Passage>, mut seen: mpsc::UnboundedReceiver<PageRead>) -> Result<Shown, Outcome> {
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
        let passages = shown.started.then(|| shown.passages.len() as i32);
        match self.hands.db.progressed(self.document, passages, &progress).await {
            Ok(_) => self.hands.news.notify_one(),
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
        let texts = &texts;
        let embedding: Vec<_> = batches
            .into_iter()
            .map(|range| async move { (range.clone(), self.hands.embedder.embed(texts.get(range).unwrap_or_default()).await) }.boxed())
            .collect();
        let mut arriving = stream::iter(embedding).buffer_unordered(BATCHES_AT_ONCE);
        let mut vectors: Vec<Option<Vec<f32>>> = vec![None; passages.len()];
        while let Some((range, embedded)) = arriving.next().await {
            let embedded = embedded.map_err(|error| embed_trouble(self.document, error))?;
            info!(document = %self.document.id.0, passages = range.len(), tokens = embedded.tokens(), cost_usd = embedded.cost_usd(), "passages embedded");
            let batch = passages.get(range.clone()).unwrap_or_default();
            self.write(shown, batch, embedded.vectors.clone(), range.start).await?;
            for (at, vector) in range.zip(embedded.vectors) {
                if let Some(slot) = vectors.get_mut(at) {
                    *slot = Some(vector);
                }
            }
        }
        shown.vectors = vectors.into_iter().flatten().collect();
        shown.passages = passages;
        Ok(())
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
        hands.index.write(entry(document), passages, vectors, from, others).await.map_err(|error| index_trouble(document, &error))?;
        if !shown.started {
            shown.started = true;
            let passages = i32::try_from(passages.len()).unwrap_or(i32::MAX);
            hands.db.shown_so_far(document, self.count as i32, passages).await.map_err(|error| database_trouble(document, &error))?;
            hands.news.notify_one();
        }
        Ok(())
    }
}

fn embedded_texts(document: &Document, passages: &[Passage]) -> Vec<String> {
    let class = document.reading.0.facts.doc_class.as_deref();
    passages.iter().map(|passage| passage.embedded(&document.name, class)).collect()
}

fn drawn(seen: &[PageRead]) -> Vec<Drawn> {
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
    passage::drawings(drawn(std::slice::from_ref(page)), label)
}

async fn cut(document: &Document, read: Arc<Vec<Page>>, seen: &[PageRead]) -> Result<Vec<Passage>, Outcome> {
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
        let mut passages = passage::cut_named(if replaced.is_empty() { &read } else { &replaced }, source, label);
        passages.extend(passage::drawings(drawn, label));
        passages
    });
    cutting.await.map_err(|_| Outcome::Failed(Failure::Unreadable))
}

type Embedded = Vec<Vec<f32>>;

fn embed_trouble(document: &Document, error: EmbedError) -> Outcome {
    warn!(document = %document.id.0, %error, "passages could not be embedded");
    match error {
        EmbedError::Busy(_) | EmbedError::Unreachable(_) => Outcome::Later(Waiting::ProviderBusy),
        EmbedError::RefusedPayment(_) => Outcome::Later(Waiting::ProviderRefusedPayment),
        EmbedError::Rejected { .. } => Outcome::Failed(Failure::Refused),
    }
}

async fn indexed(document: &Document, hands: &Hands, passages: &[Passage], known: Option<(Vec<Passage>, Embedded)>) -> Result<Embedded, Outcome> {
    let texts = embedded_texts(document, passages);
    let (known_passages, known_vectors) = known.unwrap_or_default();
    let mut known: HashMap<String, Vec<f32>> = embedded_texts(document, &known_passages).into_iter().zip(known_vectors).collect();
    let new: Vec<String> = texts.iter().filter(|text| !known.contains_key(*text)).cloned().collect();
    let embedded = hands.embedder.embed(&new).await.map_err(|error| embed_trouble(document, error))?;
    info!(document = %document.id.0, passages = new.len(), tokens = embedded.tokens(), cost_usd = embedded.cost_usd(), "passages embedded");
    known.extend(new.into_iter().zip(embedded.vectors));
    let vectors: Embedded = texts.iter().filter_map(|text| known.get(text).cloned()).collect();
    hands.db.showing(document).await.map_err(|error| database_trouble(document, &error))?;
    hands.index.replace(entry(document), passages, vectors.clone()).await.map_err(|error| index_trouble(document, &error))?;
    Ok(vectors)
}

#[derive(Debug)]
struct Opened {
    pages: Vec<Page>,
    count: usize,
    pictures: Pictures,
}

async fn opened(document: &Document, hands: &Hands) -> Result<Opened, Outcome> {
    let bytes = hands.store.bytes(&document.key).await.map_err(|error| match error {
        StoreError::Objects(object_store::Error::NotFound { .. }) => Outcome::Failed(Failure::BytesMissing),
        error => {
            warn!(document = %document.id.0, %error, "file bytes could not be fetched");
            Outcome::Later(Waiting::StoreUnreachable)
        }
    })?;
    let kind = kind::of(&document.media, &document.name, &bytes).ok_or(Outcome::Failed(Failure::Unsupported))?;
    let form = match kind {
        Kind::Form { .. } => {
            let file = hands.db.file(&document.org, document.file).await.map_err(|error| database_trouble(document, &error))?;
            Some(crate::office::pdf_form(hands, &file.ok_or(Outcome::Failed(Failure::BytesMissing))?).await?)
        }
        Kind::Pdf | Kind::Text | Kind::Sheet | Kind::Image => None,
    };
    let name = document.name.clone();
    let opening = tokio::task::spawn_blocking(move || opened_as(kind, &name, &bytes, form));
    opening.await.unwrap_or(Err(Failure::Unreadable)).map_err(Outcome::Failed)
}

fn opened_as(kind: Kind, name: &str, bytes: &Bytes, form: Option<Bytes>) -> Result<Opened, Failure> {
    let unpictured = |pages: Vec<Page>| Opened { count: pages.len(), pages, pictures: Pictures::None };
    match kind {
        Kind::Pdf => opened_pdf(bytes.to_vec(), Vec::new()),
        Kind::Form { notes } => opened_pdf(form.ok_or(Failure::Unsupported)?.to_vec(), if notes { kind::notes(bytes) } else { Vec::new() }),
        Kind::Text => Ok(unpictured(kind::text_pages(name, bytes))),
        Kind::Sheet => kind::sheet_pages(bytes).map(unpictured).ok_or(Failure::Unreadable),
        Kind::Image => {
            let picture = Raster::decode(bytes).map_err(|_| Failure::Unreadable)?;
            let ink = Ink { pictures: 1, picture_cover: 1.0, ..Ink::default() };
            let page = Page { number: 1, width: picture.width() as f32, height: picture.height() as f32, blocks: Vec::new(), ink };
            Ok(Opened { pages: vec![page], count: 1, pictures: Pictures::Picture(Arc::new(picture)) })
        }
    }
}

fn opened_pdf(bytes: Vec<u8>, notes: Vec<(u32, String)>) -> Result<Opened, Failure> {
    let pdf = Pdf::open(bytes).map_err(|error| match error {
        OpenError::Encrypted => Failure::Encrypted,
        OpenError::Invalid => Failure::Unreadable,
    })?;
    let pages = pdf.pages();
    let count = pages.len();
    let mut pages: Vec<Page> = pages.into_iter().flatten().collect();
    kind::with_notes(&mut pages, notes);
    Ok(Opened { pages, count, pictures: Pictures::Pdf(Arc::new(pdf)) })
}

fn kept(count: usize, read: &[Page], understanding: &Understanding, words: &[PageWords]) -> Vec<PageText> {
    let unread = |number| PageText { number, width: 0.0, height: 0.0, text: String::new(), read: None };
    let mut rows: Vec<PageText> = (1..=count as i32).map(unread).collect();
    for ((page, seen), words) in read.iter().zip(&understanding.pages).zip(words) {
        let row = PageText { number: page.number as i32, width: page.width, height: page.height, text: words.text.clone(), read: Some(Json(seen.clone())) };
        if let Some(at) = (page.number as usize).checked_sub(1).and_then(|at| rows.get_mut(at)) {
            *at = row;
        }
    }
    rows
}

fn answered<T>(asked: Asked<T>, observed: &mut Vec<Observation>, document: &Document) -> Result<Option<T>, Outcome> {
    observed.extend(asked.observed);
    match asked.outcome {
        Ok(answer) => Ok(Some(answer)),
        Err(error) if error.worth_asking_again_later() => Err(later(document, &error)),
        Err(error) => {
            warn!(document = %document.id.0, %error, "a model gave no usable answer about the document, and the file is read without it");
            Ok(None)
        }
    }
}

fn later(document: &Document, error: &AskError) -> Outcome {
    warn!(document = %document.id.0, %error, "the model provider cannot be asked now");
    Outcome::Later(if matches!(error, AskError::RefusedPayment(_)) { Waiting::ProviderRefusedPayment } else { Waiting::ProviderBusy })
}

fn database_trouble(document: &Document, error: &DbError) -> Outcome {
    warn!(document = %document.id.0, %error, "what was read could not be kept or fetched");
    Outcome::Later(Waiting::IndexUnreachable)
}

fn index_trouble(document: &Document, error: &IndexError) -> Outcome {
    warn!(document = %document.id.0, %error, "the index did not take the change");
    match error {
        IndexError::Unreachable(_) => Outcome::Later(Waiting::IndexUnreachable),
        IndexError::Refused(_) | IndexError::Different { .. } | IndexError::Uneven { .. } => Outcome::Failed(Failure::Refused),
    }
}

fn entry(document: &Document) -> Entry<'_> {
    Entry {
        id: document.id,
        org: &document.org,
        scope: &document.scope,
        name: &document.name,
        folder: &document.folder,
        size: document.size,
        sha256: &document.sha256,
        facts: &document.reading.0.facts,
    }
}

pub async fn erase_forgotten(hands: &Hands, most: i64) -> Result<usize, Box<dyn std::error::Error + Send + Sync>> {
    let forgotten = hands.db.forgotten_files(most).await?;
    for (file, key) in &forgotten {
        hands.store.discard(key).await?;
        hands.store.discard(&pdf_key(key)).await?;
        hands.store.discard(&thumbnail_key(key)).await?;
        hands.db.erase(*file).await?;
    }
    Ok(forgotten.len())
}
