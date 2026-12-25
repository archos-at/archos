use super::indexing::{Streaming, cut, indexed};
use super::opening::{Opened, opened};
use super::screening::{Check, check, held, produced};
use super::trouble::{database_trouble, joined, later};
use super::{Hands, counted};
use crate::api::wire::Screened;
use crate::domain::{Document, Org, Outcome, PageText};
use crate::outside::index::Collection;
use crate::outside::provider::Observation;
use crate::read::understanding::document::{PageWords, PermitRecord, Understood};
use crate::read::understanding::model::Asked;
use crate::read::understanding::{PageRead, PagesRead, Understanding, look};
use crate::storage::db::Db;
use reader::Page;
use screening::Checked;
use sqlx::types::Json;
use std::collections::BTreeMap;
use std::sync::Arc;
use tokio::sync::{mpsc, watch};
use tracing::{info, warn};

const KNOWN_TOPICS: i64 = 200;

pub(super) async fn read(document: &Document, hands: &Hands, own_key: Option<&Org>, observed: &mut Vec<Observation>) -> Result<Outcome, Outcome> {
    let check = check(document)?;
    let Opened { pages: read, count, pictures, bytes: _held, capture } = opened(document, hands, own_key).await?;
    let unreadable = u32::try_from(count.saturating_sub(read.len())).unwrap_or(u32::MAX);
    let settled = read.iter().all(|page| look::settled_by_rule(page).is_some());
    if let Check::Rules(rules) = &check {
        let own: Vec<screening::PageText> = read.iter().map(|page| screening::PageText { page: page.number, text: page.text() }).collect();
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
    let learned = understanding.learned(unreadable, &passages, capture);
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

pub(super) fn kept(count: usize, read: &[Page], understanding: &Understanding, words: &[PageWords]) -> Vec<PageText> {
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

pub(super) fn answered<T>(asked: Asked<T>, observed: &mut Vec<Observation>, document: &Document) -> Result<Option<T>, Outcome> {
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
