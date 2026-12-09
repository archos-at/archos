use crate::allowance::{self, Allowances};
use crate::api::{Checked, Screened, Screening};
use crate::breaker::{Breakers, Dependency};
use crate::db::{Db, DbError};
use crate::domain::{Document, Failure, File, Org, Outcome, PageText, Waiting};
use crate::embedding::Embedder;
use crate::form::{FormError, Forms, Original, pdf_key};
use crate::index::{Collection, Entry, Index, IndexError, Others};
use crate::key::OfficeKeys;
use crate::kind::{self, Kind};
use crate::observe::{self, FileRead, Tracer};
use crate::passage::{self, Drawn, Label, Passage, Source};
use crate::picture::thumbnail_key;
use crate::provider::{AskError, Observation};
use crate::screen::{self, Rules};
use crate::spend;
use crate::store::{Held, Store, StoreError};
use crate::tell::News;
use crate::understanding::document::{PageWords, PermitRecord, Understood};
use crate::understanding::model::Asked;
use crate::understanding::{Learned, PageRead, PagesRead, Pictures, Progress, Understander, Understanding, calls, look, transcribe};
use futures::{FutureExt, StreamExt, stream};
use reader::{Ink, OpenError, Page, Pdf, Raster};
use serde_json::Value;
use sqlx::types::Json;
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use tokio::sync::{mpsc, watch};
use tokio::time::{Duration, Instant};
use tracing::{error, info, warn};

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
    pub office: Option<Office>,
    pub breakers: Breakers,
    pub news: News,
}

#[derive(Debug, Clone)]
pub struct Office {
    pub keys: OfficeKeys,
    pub allowances: Allowances,
}

const NEEDED_TO_READ: [Waiting; 5] =
    [Waiting::StoreUnreachable, Waiting::DatabaseUnreachable, Waiting::IndexUnreachable, Waiting::ProviderBusy, Waiting::ProviderRefusedPayment];

fn dependency(waiting: Waiting, own_key: Option<&Org>) -> Dependency {
    let paid_by_the_office = matches!(waiting, Waiting::ProviderBusy | Waiting::ProviderRefusedPayment);
    Dependency { waiting, own_key: own_key.filter(|_| paid_by_the_office).cloned() }
}

pub async fn run(document: &Document, hands: &Hands) -> Outcome {
    let office = hands.office.as_ref().filter(|_| Collection::of(document.scope.as_str()) == Collection::Office);
    let working = spend::booked(&hands.db, office.is_some(), document, async {
        match attempted(document, hands, office).await {
            outcome @ (Outcome::Failed(_) | Outcome::Held(_)) => withdrawn(document, hands, outcome).await,
            Outcome::Later(waiting) if document.waited_too_long() => {
                warn!(document = %document.id.0, waiting = ?waiting, "the document waited longer than any read may, and is given up");
                withdrawn(document, hands, Outcome::Failed(Failure::GaveUp)).await
            }
            outcome => outcome,
        }
    });
    allowance::watched(office.map(|office| &office.allowances), &document.org, working).await
}

pub async fn failed(document: &Document, hands: &Hands, failure: Failure) -> Outcome {
    withdrawn(document, hands, Outcome::Failed(failure)).await
}

async fn withdrawn(document: &Document, hands: &Hands, outcome: Outcome) -> Outcome {
    if matches!(outcome, Outcome::Held(_))
        && let Err(error) = hands.db.forget_pages(document.file).await
    {
        return database_trouble(document, &error);
    }
    let shown_elsewhere = document.shown.as_ref().filter(|shown| **shown != document.scope);
    for scope in [Some(&document.scope), shown_elsewhere].into_iter().flatten() {
        if let Err(error) = hands.index.remove(scope, document.id).await {
            warn!(document = %document.id.0, %error, outcome = outcome.name(), "a document that may not be found is still shown by the index");
            return Outcome::Later(Waiting::IndexUnreachable);
        }
    }
    outcome
}

async fn attempted(document: &Document, hands: &Hands, office: Option<&Office>) -> Outcome {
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
    let index = dependency(Waiting::IndexUnreachable, None);
    let screened_alike = document.screened_with.as_ref().is_some_and(|with| with.0 == document.reading.0.screening);
    if screened_alike
        && !(document.fully_read() && document.shows_this_label())
        && let Some(outcome) = relabelled(document, hands).await
    {
        return outcome;
    }
    if document.fully_read() && screened_alike {
        if let Some(waiting) = hands.breakers.first_open([&index]) {
            return Outcome::Later(waiting);
        }
        return match hands.index.place(entry(document, document.learned.as_ref().map(|learned| &learned.0))).await {
            Ok(()) => {
                recovered(hands, [&index]).await;
                Outcome::Placed
            }
            Err(error) => watched(hands, None, index_trouble(document, &error)),
        };
    }
    if allowance::spent().await {
        return Outcome::Later(Waiting::AllowanceSpent);
    }
    let own = match office {
        Some(office) => match office.keys.understander(&document.org, &hands.understander).await {
            Ok(own) => own,
            Err(error) => {
                warn!(document = %document.id.0, %error, "the file waits, because it must not be read with another key than its office's");
                return Outcome::Later(Waiting::KeyUnreachable);
            }
        },
        None => None,
    };
    let own_key = own.is_some().then_some(&document.org);
    let keyed = own.map(|understander| Hands { understander, ..hands.clone() });
    let hands = keyed.as_ref().unwrap_or(hands);
    let needed = NEEDED_TO_READ.map(|waiting| dependency(waiting, own_key));
    if let Some(waiting) = hands.breakers.first_open(&needed) {
        return Outcome::Later(waiting);
    }
    let trace = traced_read(document, hands);
    let mut observed = Vec::new();
    let outcome = observe::traced(trace.clone(), Box::pin(read(document, hands, own_key, &mut observed))).await.unwrap_or_else(|stopped| stopped);
    let outcome = watched(hands, own_key, outcome);
    if matches!(outcome, Outcome::Searchable { .. }) {
        recovered(hands, &needed).await;
    }
    if !observed.is_empty() {
        let cost_usd: f64 = calls(&observed).filter_map(|call| call.cost_usd).sum();
        info!(document = %document.id.0, outcome = outcome.name(), asked = observed.len(), cost_usd, "models were asked about the file");
    }
    if let Some(trace) = trace {
        trace.close(outcome.name());
    }
    outcome
}

async fn relabelled(document: &Document, hands: &Hands) -> Option<Outcome> {
    let same_collection = document.shown.as_ref().is_some_and(|shown| Collection::of(shown.as_str()) == Collection::of(document.scope.as_str()));
    let (Some(learned), Some(screened)) = (document.learned.as_ref().filter(|_| document.read_before() && same_collection), document.screened) else {
        return None;
    };
    let needed = [Waiting::StoreUnreachable, Waiting::DatabaseUnreachable, Waiting::IndexUnreachable].map(|waiting| dependency(waiting, None));
    if let Some(waiting) = hands.breakers.first_open(&needed) {
        return Some(Outcome::Later(waiting));
    }
    let relabel = async {
        let Opened { pages: read, count, .. } = opened(document, hands, None).await?;
        let kept = hands.db.pages_read(document.file).await.map_err(|error| database_trouble(document, &error))?;
        let Some(seen) = read.iter().map(|page| kept.iter().find(|known| known.page == page.number).cloned()).collect::<Option<Vec<_>>>() else {
            return Ok(None);
        };
        let passages = cut(document, Arc::new(read), &seen).await?;
        indexed(document, hands, &passages, None, Some(&learned.0)).await?;
        info!(document = %document.id.0, passages = passages.len(), "the file was cut and embedded again under its new name, from its kept page reads");
        Ok(Some(Outcome::Searchable { pages: counted(count), passages: counted(passages.len()), screened, learned: Box::new(learned.0.clone()) }))
    };
    let trace = traced_read(document, hands);
    let outcome = match observe::traced(trace.clone(), relabel).await {
        Ok(outcome) => outcome.map(|outcome| watched(hands, None, outcome)),
        Err(stopped) => Some(watched(hands, None, stopped)),
    };
    if let (Some(trace), Some(outcome)) = (trace, outcome.as_ref()) {
        trace.close(outcome.name());
    }
    outcome
}

fn traced_read(document: &Document, hands: &Hands) -> Option<observe::Trace> {
    hands.tracer.as_ref().map(|tracer| tracer.open(FileRead { org: document.org.clone(), document: document.id, file: document.file }))
}

pub async fn probe(hands: &Hands) {
    for dependency in hands.breakers.probes_due() {
        match hands.db.probe(dependency.waiting, dependency.own_key.as_ref()).await {
            Ok(true) => info!(waiting = ?dependency.waiting, "one waiting document tries whether what it waits for answers again"),
            Ok(false) => {}
            Err(error) => warn!(%error, waiting = ?dependency.waiting, "no waiting document could be sent to try again"),
        }
    }
}

async fn recovered<'a>(hands: &Hands, dependencies: impl IntoIterator<Item = &'a Dependency>) {
    for dependency in dependencies {
        if !hands.breakers.answered(dependency) {
            continue;
        }
        match hands.db.woken(dependency.waiting, dependency.own_key.as_ref()).await {
            Ok(woken) => info!(waiting = ?dependency.waiting, woken, "what the documents waited for answers again, and they are read now"),
            Err(error) => warn!(%error, waiting = ?dependency.waiting, "the documents that waited are read when their own wait ends"),
        }
    }
}

fn watched(hands: &Hands, own_key: Option<&Org>, outcome: Outcome) -> Outcome {
    if let Outcome::Later(waiting) = outcome {
        hands.breakers.tripped(dependency(waiting, own_key));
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

async fn read(document: &Document, hands: &Hands, own_key: Option<&Org>, observed: &mut Vec<Observation>) -> Result<Outcome, Outcome> {
    let check = check(document)?;
    let Opened { pages: read, count, pictures, bytes: _held } = opened(document, hands, own_key).await?;
    let unreadable = u32::try_from(count.saturating_sub(read.len())).unwrap_or(u32::MAX);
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
    let (told, heard) = mpsc::unbounded_channel();
    let keeping = tokio::spawn(kept_as_answered(hands.db.clone(), document.file, Arc::clone(&read), heard));
    let reading = {
        let (read, understander) = (Arc::clone(&read), &hands.understander);
        async move {
            let tell = move |page: &PageRead| {
                drop(seen_page.send(page.clone()));
                drop(told.send(page.clone()));
            };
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
        let _ = summary_done.send(true);
        Some(summary)
    };
    let streaming = Streaming { document, hands, check: &check, count, so_far, summary }.run(streams, first, seen);
    let (pages_read, shown, summarised_early) = tokio::join!(Box::pin(reading), Box::pin(streaming), Box::pin(summarising));
    observed.extend(summary_seen);
    let PagesRead { pages, stopped, observed: asked, drawn } = pages_read;
    observed.extend(asked);
    joined(document, keeping.await)?;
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
    let learned = understanding.learned(unreadable);
    indexed(document, hands, &passages, Some((shown.passages, shown.vectors)), Some(&learned)).await?;
    Ok(Outcome::Searchable { pages: counted(count), passages: counted(passages.len()), screened, learned: Box::new(learned) })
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
    joined(document, cutting.await)
}

fn joined<T>(document: &Document, ended: Result<T, tokio::task::JoinError>) -> Result<T, Outcome> {
    ended.map_err(|error| {
        error!(document = %document.id.0, %error, "a part of the read stopped before it finished, and the read fails");
        if error.is_panic() { Outcome::Failed(Failure::Crashed) } else { Outcome::Released { attempt_spent: false } }
    })
}

type Embedded = Vec<Vec<f32>>;

async fn kept_as_answered(db: Db, file: crate::domain::FileId, read: Arc<Vec<Page>>, mut heard: mpsc::UnboundedReceiver<PageRead>) {
    while let Some(seen) = heard.recv().await {
        let Some(page) = read.iter().find(|page| page.number == seen.page) else { continue };
        let understanding = Understanding { pages: vec![seen], document: None, permit: None };
        let words = understanding.words(&read);
        let (Some(seen), Some(words)) = (understanding.pages.first(), words.first()) else { continue };
        let row = PageText { number: counted(page.number), width: page.width, height: page.height, text: words.text.clone(), read: Some(Json(seen.clone())) };
        if let Err(error) = db.keep_page(file, &row).await {
            warn!(file = %file.0, page = row.number, %error, "a page read was not kept as it came, and is kept with the others");
        }
    }
}

fn embed_trouble(document: &Document, error: AskError) -> Outcome {
    warn!(document = %document.id.0, %error, "passages could not be embedded");
    waiting_for(&error).map_or(Outcome::Failed(Failure::Refused), Outcome::Later)
}

async fn indexed(
    document: &Document,
    hands: &Hands,
    passages: &[Passage],
    known: Option<(Vec<Passage>, Embedded)>,
    learned: Option<&Learned>,
) -> Result<(), Outcome> {
    let texts = embedded_texts(document, passages);
    let (known_passages, known_vectors) = known.unwrap_or_default();
    let mut known: HashMap<String, Vec<f32>> = embedded_texts(document, &known_passages).into_iter().zip(known_vectors).collect();
    let new: Vec<String> = texts.iter().filter(|text| !known.contains_key(*text)).cloned().collect();
    let embedded = hands.embedder.embed(&new).await.map_err(|error| embed_trouble(document, error))?;
    info!(document = %document.id.0, passages = new.len(), tokens = embedded.tokens(), cost_usd = embedded.cost_usd(), "passages embedded");
    known.extend(new.into_iter().zip(embedded.vectors));
    let vectors: Embedded = texts.iter().filter_map(|text| known.get(text).cloned()).collect();
    hands.db.showing(document).await.map_err(|error| database_trouble(document, &error))?;
    hands.index.replace(entry(document, learned), passages, vectors).await.map_err(|error| index_trouble(document, &error))?;
    Ok(())
}

#[derive(Debug)]
struct Opened {
    pages: Vec<Page>,
    count: usize,
    pictures: Pictures,
    bytes: Option<Held>,
}

async fn opened(document: &Document, hands: &Hands, own_key: Option<&Org>) -> Result<Opened, Outcome> {
    let bytes = hands.store.held(&document.key).await.map_err(|error| match error {
        StoreError::Objects(object_store::Error::NotFound { .. }) => Outcome::Failed(Failure::BytesMissing),
        error => {
            warn!(document = %document.id.0, %error, "file bytes could not be fetched");
            Outcome::Later(Waiting::StoreUnreachable)
        }
    })?;
    let kind = kind::of(&document.media, &document.name, &bytes).ok_or(Outcome::Failed(Failure::Unsupported))?;
    if let Kind::Form { notes } = kind {
        let noting = tokio::task::spawn_blocking(move || if notes { kind::notes(&bytes) } else { Vec::new() });
        let notes = joined(document, noting.await)?;
        let file = hands.db.file(&document.org, document.file).await.map_err(|error| database_trouble(document, &error))?;
        let form = pdf_form(hands, own_key, &file.ok_or(Outcome::Failed(Failure::BytesMissing))?).await?;
        let opening = tokio::task::spawn_blocking(move || opened_pdf(form, notes));
        return joined(document, opening.await)?.map_err(Outcome::Failed);
    }
    let name = document.name.clone();
    let opening = tokio::task::spawn_blocking(move || opened_as(kind, &name, bytes));
    joined(document, opening.await)?.map_err(Outcome::Failed)
}

fn opened_as(kind: Kind, name: &str, bytes: Held) -> Result<Opened, Failure> {
    let unpictured = |pages: Vec<Page>, bytes: Held| Opened { count: pages.len(), pages, pictures: Pictures::None, bytes: Some(bytes) };
    match kind {
        Kind::Pdf => opened_pdf(bytes, Vec::new()),
        Kind::Form { .. } => Err(Failure::Unsupported),
        Kind::Text => Ok(unpictured(kind::text_pages(name, &bytes), bytes)),
        Kind::Sheet => kind::sheet_pages(&bytes).map(|pages| unpictured(pages, bytes)).ok_or(Failure::Unreadable),
        Kind::Image => {
            let picture = Raster::decode(&bytes).map_err(|_| Failure::Unreadable)?;
            let ink = Ink { pictures: 1, picture_cover: 1.0, ..Ink::default() };
            let page = Page { number: 1, width: picture.width() as f32, height: picture.height() as f32, blocks: Vec::new(), ink };
            Ok(Opened { pages: vec![page], count: 1, pictures: Pictures::Picture(Arc::new(picture)), bytes: Some(bytes) })
        }
    }
}

fn opened_pdf(bytes: Held, notes: Vec<(u32, String)>) -> Result<Opened, Failure> {
    let pdf = Pdf::open(bytes).map_err(|error| match error {
        OpenError::Encrypted => Failure::Encrypted,
        OpenError::Invalid => Failure::Unreadable,
        OpenError::TooManyPages(_) => Failure::Unsupported,
    })?;
    let pages = pdf.pages();
    let count = pages.len();
    let mut pages: Vec<Page> = pages.into_iter().filter_map(|page| page.inspect_err(|error| warn!(%error, "a page of the PDF cannot be read")).ok()).collect();
    kind::with_notes(&mut pages, notes);
    Ok(Opened { pages, count, pictures: Pictures::Pdf(Arc::new(pdf)), bytes: None })
}

fn counted(number: impl TryInto<i32>) -> i32 {
    number.try_into().unwrap_or(i32::MAX)
}

fn kept(count: usize, read: &[Page], understanding: &Understanding, words: &[PageWords]) -> Vec<PageText> {
    let unread = |number| PageText { number, width: 0.0, height: 0.0, text: String::new(), read: None };
    let mut rows: Vec<PageText> = (1..=counted(count)).map(unread).collect();
    for ((page, seen), words) in read.iter().zip(&understanding.pages).zip(words) {
        let row = PageText { number: counted(page.number), width: page.width, height: page.height, text: words.text.clone(), read: Some(Json(seen.clone())) };
        if let Some(at) = usize::try_from(page.number).ok().and_then(|number| number.checked_sub(1)).and_then(|at| rows.get_mut(at)) {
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

fn waiting_for(error: &AskError) -> Option<Waiting> {
    match error {
        AskError::Busy(_) | AskError::Unreachable(_) => Some(Waiting::ProviderBusy),
        AskError::RefusedPayment(_) => Some(Waiting::ProviderRefusedPayment),
        AskError::AllowanceSpent => Some(Waiting::AllowanceSpent),
        AskError::Rejected { .. } | AskError::Unusable(_) => None,
    }
}

fn later(document: &Document, error: &AskError) -> Outcome {
    warn!(document = %document.id.0, %error, "the model provider cannot be asked now");
    Outcome::Later(waiting_for(error).unwrap_or(Waiting::ProviderBusy))
}

fn database_trouble(document: &Document, error: &DbError) -> Outcome {
    if error.is_defect() {
        error!(document = %document.id.0, %error, "the database refused what the read keeps or fetches, and the read fails");
    } else {
        warn!(document = %document.id.0, %error, "what was read could not be kept or fetched");
    }
    after_database(error)
}

fn after_database(error: &DbError) -> Outcome {
    match error {
        DbError::Busy(_) => Outcome::Released { attempt_spent: false },
        DbError::Unreachable(_) => Outcome::Later(Waiting::DatabaseUnreachable),
        DbError::Defect(_) | DbError::Migration(_) => Outcome::Failed(Failure::Crashed),
    }
}

async fn pdf_form(hands: &Hands, own_key: Option<&Org>, file: &File) -> Result<Held, Outcome> {
    let converter = dependency(Waiting::ConverterUnreachable, own_key);
    if let Some(waiting) = hands.breakers.first_open([&converter]) {
        return Err(Outcome::Later(waiting));
    }
    let form = hands.forms.pdf(&hands.db, &hands.store, Original::from(file)).await.map_err(|error| form_trouble(file, error))?;
    recovered(hands, [&converter]).await;
    Ok(form)
}

fn form_trouble(file: &File, error: FormError) -> Outcome {
    match error {
        FormError::NoSuchForm => Outcome::Failed(Failure::Unsupported),
        FormError::Refused => Outcome::Failed(Failure::Unreadable),
        FormError::NoConverter(setting) => {
            warn!(file = %file.id.0, setting, "no converter is configured for this kind of file");
            Outcome::Failed(Failure::Unsupported)
        }
        FormError::Unreachable(_) => Outcome::Later(Waiting::ConverterUnreachable),
        FormError::Store(_) => Outcome::Later(Waiting::StoreUnreachable),
        FormError::Db(error) => {
            warn!(file = %file.id.0, %error, "the PDF form could not be made or found");
            after_database(&error)
        }
    }
}

fn index_trouble(document: &Document, error: &IndexError) -> Outcome {
    warn!(document = %document.id.0, %error, "the index did not take the change");
    match error {
        IndexError::Unreachable(_) => Outcome::Later(Waiting::IndexUnreachable),
        IndexError::Refused(_) | IndexError::Different { .. } | IndexError::Uneven { .. } => Outcome::Failed(Failure::Refused),
    }
}

fn entry<'a>(document: &'a Document, learned: Option<&'a Learned>) -> Entry<'a> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{Digest, FileId, Home};
    use time::OffsetDateTime;
    use uuid::Uuid;

    #[test]
    fn a_count_past_what_a_column_holds_is_written_as_the_most_it_holds_never_wrapped() {
        assert_eq!((counted(3_usize), counted(u32::MAX), counted(usize::MAX)), (3, i32::MAX, i32::MAX));
    }

    #[test]
    fn a_database_that_does_not_answer_is_named_as_the_reason_to_wait() -> Result<(), crate::domain::BadName> {
        let file = File {
            id: FileId(Uuid::new_v4()),
            org: Org::parse("org_one")?,
            home: Home::parse("project:one")?,
            media: "application/msword".to_owned(),
            size: 4,
            sha256: Digest(vec![0; 32]),
            key: "org_one/plan".to_owned(),
            pages: None,
            created: OffsetDateTime::UNIX_EPOCH,
        };
        let unreachable = std::io::Error::from(std::io::ErrorKind::ConnectionRefused);
        assert_eq!(form_trouble(&file, FormError::Db(DbError::from(sqlx::Error::Io(unreachable)))), Outcome::Later(Waiting::DatabaseUnreachable));
        Ok(())
    }

    #[test]
    fn a_full_pool_gives_the_read_back_and_a_row_that_cannot_be_decoded_fails_it() {
        assert_eq!(after_database(&DbError::from(sqlx::Error::PoolTimedOut)), Outcome::Released { attempt_spent: false });
        let undecodable = DbError::from(sqlx::Error::ColumnDecode { index: "learned".to_owned(), source: "not a coverage".into() });
        assert_eq!(after_database(&undecodable), Outcome::Failed(Failure::Crashed));
        assert_eq!(after_database(&DbError::from(sqlx::Error::RowNotFound)), Outcome::Failed(Failure::Crashed));
    }
}
