use crate::allowance::{self, Allowances};
use crate::api::{Checked, Screened, Screening};
use crate::db::{Db, DbError};
use crate::domain::{Document, Failure, Outcome, PageText, Waiting};
use crate::embedding::Embedder;
use crate::form::{Forms, pdf_key};
use crate::index::{Collection, Entry, Index, IndexError, Licence};
use crate::key::OfficeKeys;
use crate::kind::{self, Kind};
use crate::observe::{self, FileRead, Tracer};
use crate::passage::{self, Drawn, Label, Passage, Source};
use crate::picture::thumbnail_key;
use crate::provider::{AskError, Observation};
use crate::screen::{self, Rules};
use crate::spend;
use crate::store::{Store, StoreError};
use crate::understanding::document::PageWords;
use crate::understanding::model::Asked;
use crate::understanding::{PageRead, PagesRead, Pictures, Understander, Understanding, calls, look, transcribe};
use bytes::Bytes;
use reader::{Ink, OpenError, Page, Pdf, Raster};
use serde_json::Value;
use sqlx::types::Json;
use std::collections::HashMap;
use std::sync::Arc;
use tracing::{info, warn};

const KNOWN_TOPICS: i64 = 200;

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
}

#[derive(Debug, Clone)]
pub struct Office {
    pub keys: OfficeKeys,
    pub allowances: Allowances,
}

pub async fn run(document: &Document, hands: &Hands) -> Outcome {
    let office = hands.office.as_ref().filter(|_| Collection::of(document.scope.as_str()) == Collection::Office);
    let working = spend::booked(&hands.db, office.is_some(), document, async {
        match attempted(document, hands, office).await {
            outcome @ (Outcome::Failed(_) | Outcome::Held(_)) => withdrawn(document, hands, outcome).await,
            outcome => outcome,
        }
    });
    allowance::watched(office.map(|office| &office.allowances), &document.org, working).await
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
    if document.fully_read() && document.screened_with.as_ref().is_some_and(|with| with.0 == document.reading.0.screening) {
        return match hands.index.place(entry(document)).await {
            Ok(()) => Outcome::Placed,
            Err(error) => index_trouble(document, &error),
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
    let keyed = own.map(|understander| Hands { understander, ..hands.clone() });
    let hands = keyed.as_ref().unwrap_or(hands);
    let trace = hands.tracer.as_ref().map(|tracer| {
        let words_stay_out = document.reading.0.facts.licence == Some(Licence::Licensed);
        tracer.open(FileRead { org: document.org.clone(), document: document.id, file: document.file, words_stay_out })
    });
    let mut observed = Vec::new();
    let outcome = observe::traced(trace.clone(), read(document, hands, &mut observed)).await.unwrap_or_else(|stopped| stopped);
    if !observed.is_empty() {
        let cost_usd: f64 = calls(&observed).filter_map(|call| call.cost_usd).sum();
        info!(document = %document.id.0, outcome = outcome.name(), asked = observed.len(), cost_usd, "models were asked about the file");
    }
    if let Some(trace) = trace {
        trace.close(outcome.name());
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
    let mut first = None;
    if asks && !document.shows_this_file() {
        let passages = cut(document, Arc::clone(&read), &[]).await?;
        if !passages.is_empty() {
            let vectors = indexed(document, hands, &passages, None).await?;
            hands.db.shown_so_far(document, count as i32, passages.len() as i32).await.map_err(|error| database_trouble(document, &error))?;
            first = Some((passages, vectors));
        }
    }

    let mut earlier = hands.db.pages_read(document.file).await.map_err(|error| database_trouble(document, &error))?;
    earlier.iter_mut().for_each(|page| page.not_read = None);
    let PagesRead { pages, stopped, observed: asked } = hands.understander.pages(pictures, &read, earlier).await;
    observed.extend(asked);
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
    if let Some(error) = stopped {
        return Err(later(document, &error));
    }
    if office && words.iter().any(|page| !page.text.trim().is_empty()) {
        let topics = hands.db.topics(&document.org, KNOWN_TOPICS).await.map_err(|error| database_trouble(document, &error))?;
        understanding.document = answered(hands.understander.document(&document.name, &words, &topics).await, observed, document)?;
        if understanding.document.as_ref().is_some_and(|known| known.facts.is_a_notice()) {
            understanding.permit = answered(hands.understander.permit(&words).await, observed, document)?.flatten();
        }
    }

    let passages = cut(document, read, &understanding.pages).await?;
    if first.as_ref().is_none_or(|(shown, _)| *shown != passages) {
        indexed(document, hands, &passages, first).await?;
    }
    Ok(Outcome::Searchable { pages: count as i32, passages: passages.len() as i32, screened, learned: Box::new(understanding.learned()) })
}

async fn cut(document: &Document, read: Arc<Vec<Page>>, seen: &[PageRead]) -> Result<Vec<Passage>, Outcome> {
    let (name, class) = (document.name.clone(), document.reading.0.facts.doc_class.clone());
    let source = match Collection::of(document.scope.as_str()) {
        Collection::Corpus => Source::Law,
        Collection::Office => Source::Office,
    };
    let transcripts: Vec<Option<String>> = seen.iter().map(|page| page.transcript.clone()).collect();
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
    let drawn: Vec<Drawn> = drawn.collect();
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

async fn indexed(document: &Document, hands: &Hands, passages: &[Passage], known: Option<(Vec<Passage>, Embedded)>) -> Result<Embedded, Outcome> {
    let facts = &document.reading.0.facts;
    let texts: Vec<String> = passages.iter().map(|passage| passage.embedded(&document.name, facts.doc_class.as_deref())).collect();
    let (known_passages, known_vectors) = known.unwrap_or_default();
    let mut known: HashMap<String, Vec<f32>> =
        known_passages.iter().map(|passage| passage.embedded(&document.name, facts.doc_class.as_deref())).zip(known_vectors).collect();
    let new: Vec<String> = texts.iter().filter(|text| !known.contains_key(*text)).cloned().collect();
    let embedded = hands.embedder.embed(&new).await.map_err(|error| {
        warn!(document = %document.id.0, %error, "passages could not be embedded");
        waiting_for(&error).map_or(Outcome::Failed(Failure::Refused), Outcome::Later)
    })?;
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
