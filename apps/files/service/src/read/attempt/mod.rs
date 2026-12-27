mod indexing;
mod opening;
mod reading;
mod screening;
mod trouble;

use crate::api::wire::Screened;
use crate::domain::{Document, Failure, Org, Outcome, Waiting};
use crate::observe::{self, FileRead, Tracer};
use crate::outside::changes::News;
use crate::outside::embedding::Embedder;
use crate::outside::guard::allowance::{self, Allowances};
use crate::outside::guard::breaker::{Breakers, Dependency};
use crate::outside::guard::spend;
use crate::outside::index::{Collection, Index};
use crate::outside::office_key::{ModelKeys, OfficeKeys};
use crate::outside::provider::KeyOwner;
use crate::read::form::Forms;
use crate::read::understanding::{Learned, Understander, Understanding, calls};
use crate::storage::db::Db;
use crate::storage::store::Store;
use indexing::{cut, entry, indexed};
use opening::{Opened, opened};
use reading::{kept as kept_pages, read};
use std::sync::Arc;
use tracing::{info, warn};
use trouble::{database_trouble, index_trouble};

#[derive(Debug, Clone)]
pub(crate) struct Hands {
    pub(crate) db: Db,
    pub(crate) store: Store,
    pub(crate) embedder: Embedder,
    pub(crate) index: Index,
    pub(crate) understander: Understander,
    pub(crate) tracer: Option<Tracer>,
    pub(crate) forms: Forms,
    pub(crate) office: Option<Office>,
    pub(crate) books_usage: bool,
    pub(crate) breakers: Breakers,
    pub(crate) news: News,
}

#[derive(Debug, Clone)]
pub(crate) struct Office {
    pub(crate) keys: OfficeKeys,
    pub(crate) allowances: Allowances,
}

const NEEDED_TO_READ: [Waiting; 5] =
    [Waiting::StoreUnreachable, Waiting::DatabaseUnreachable, Waiting::IndexUnreachable, Waiting::ProviderBusy, Waiting::ProviderRefusedPayment];

impl Hands {
    fn office_of(&self, document: &Document) -> Option<&Office> {
        self.office.as_ref().filter(|_| Collection::of(document.scope.as_str()) == Collection::Office)
    }

    async fn keys_for(&self, document: &Document) -> Result<ModelKeys, Outcome> {
        let Some(office) = self.office_of(document) else { return Ok(ModelKeys::default()) };
        Box::pin(office.keys.of(&document.org)).await.map_err(|error| {
            warn!(document = %document.id.0, %error, "the file waits, because it must not be read with another key than its office's");
            Outcome::Later(Waiting::KeyUnreachable)
        })
    }

    fn keyed(&self, keys: &ModelKeys) -> Self {
        let understander = Understander { models: keys.reading(&self.understander.models), ..self.understander.clone() };
        Self { embedder: self.embedder.keyed(keys), understander, ..self.clone() }
    }
}

pub(crate) async fn run(document: &Document, hands: &Hands) -> Outcome {
    let office = hands.office_of(document);
    let working = spend::booked(&hands.db, hands.books_usage, document, async {
        match attempted(document, hands).await {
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

pub(crate) async fn failed(document: &Document, hands: &Hands, failure: Failure) -> Outcome {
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
    let index = Dependency::shared(Waiting::IndexUnreachable);
    let screened_alike = document.screened_with.as_ref().is_some_and(|with| with.0 == document.reading.0.screening);
    if screened_alike
        && !(document.fully_read() && document.shows_this_cut())
        && let Some(outcome) = Box::pin(relabelled(document, hands)).await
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
            Err(error) => watched(hands, KeyOwner::Deployment, &document.org, index_trouble(document, &error)),
        };
    }
    if allowance::spent().await {
        return Outcome::Later(Waiting::AllowanceSpent);
    }
    let keys = match hands.keys_for(document).await {
        Ok(keys) => keys,
        Err(outcome) => return outcome,
    };
    if let Some(error) = keys.own_refused {
        warn!(document = %document.id.0, %error, "the file waits, because it must not be read with another key than its office's");
        return Outcome::Later(Waiting::KeyUnreachable);
    }
    let owner = keys.reads_on();
    let hands = &hands.keyed(&keys);
    let needed = NEEDED_TO_READ.map(|waiting| Dependency::of_a_call(waiting, owner, &document.org));
    if let Some(waiting) = hands.breakers.first_open(&needed) {
        return Outcome::Later(waiting);
    }
    let trace = traced_read(document, hands);
    let mut observed = Vec::new();
    let outcome = observe::traced(trace.clone(), Box::pin(read(document, hands, &mut observed))).await.unwrap_or_else(|stopped| stopped);
    let outcome = watched(hands, owner, &document.org, outcome);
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

pub(crate) async fn cut_again(document: &Document, hands: &Hands) -> Option<Outcome> {
    spend::booked(&hands.db, hands.books_usage, document, relabelled(document, hands)).await
}

async fn relabelled(document: &Document, hands: &Hands) -> Option<Outcome> {
    let same_collection = document.shown.as_ref().is_some_and(|shown| Collection::of(shown.as_str()) == Collection::of(document.scope.as_str()));
    let learned = document.learned.as_ref().filter(|_| document.read_before() && same_collection)?;
    let screened = document.screened.unwrap_or(Screened::Unchecked);
    let needed = [Waiting::StoreUnreachable, Waiting::DatabaseUnreachable, Waiting::IndexUnreachable].map(Dependency::shared);
    if let Some(waiting) = hands.breakers.first_open(&needed) {
        return Some(Outcome::Later(waiting));
    }
    let keys = match hands.keys_for(document).await {
        Ok(keys) => keys,
        Err(outcome) => return Some(outcome),
    };
    let owner = keys.embeds_on();
    let hands = &hands.keyed(&keys);
    let relabel = async {
        let Opened { pages: read, count, capture, .. } = opened(document, hands).await?;
        let kept = hands.db.pages_read(document.file).await.map_err(|error| database_trouble(document, &error))?;
        let Some(seen) = read.iter().map(|page| kept.iter().find(|known| known.page == page.number).cloned()).collect::<Option<Vec<_>>>() else {
            return Ok(None);
        };
        let read = Arc::new(read);
        let passages = cut(document, Arc::clone(&read), &seen).await?;
        let learned = Learned { capture, ..learned.0.clone() }.naming(&passages);
        indexed(document, hands, &passages, None, Some(&learned)).await?;
        if kept.len() != read.len() {
            let understanding = Understanding { pages: seen, document: None, permit: None };
            let pages = kept_pages(count, &read, &understanding, &understanding.words(&read));
            hands.db.keep_pages(document.file, &pages).await.map_err(|error| database_trouble(document, &error))?;
        }
        info!(document = %document.id.0, passages = passages.len(), "the file was cut and embedded again from its kept page reads");
        Ok(Some(Outcome::Searchable { pages: counted(count), passages: counted(passages.len()), screened, learned: Box::new(learned) }))
    };
    let trace = traced_read(document, hands);
    let outcome = match observe::traced(trace.clone(), relabel).await {
        Ok(outcome) => outcome.map(|outcome| watched(hands, owner, &document.org, outcome)),
        Err(stopped) => Some(watched(hands, owner, &document.org, stopped)),
    };
    if matches!(outcome, Some(Outcome::Searchable { .. })) {
        recovered(hands, &needed).await;
    }
    if let (Some(trace), Some(outcome)) = (trace, outcome.as_ref()) {
        trace.close(outcome.name());
    }
    outcome
}

fn traced_read(document: &Document, hands: &Hands) -> Option<observe::Trace> {
    hands.tracer.as_ref().map(|tracer| tracer.open(FileRead { org: document.org.clone(), document: document.id, file: document.file }))
}

pub(crate) async fn probe(hands: &Hands) {
    for dependency in hands.breakers.probes_due() {
        let except = hands.breakers.offices_waiting_alone(&dependency);
        match hands.db.probe(dependency.waiting, dependency.office.as_ref(), &except).await {
            Ok(true) => info!(waiting = ?dependency.waiting, "one waiting document tries whether what it waits for answers again"),
            Ok(false) => {}
            Err(error) => warn!(%error, waiting = ?dependency.waiting, "no waiting document could be sent to try again"),
        }
    }
}

pub(super) async fn recovered<'a>(hands: &Hands, dependencies: impl IntoIterator<Item = &'a Dependency>) {
    for dependency in dependencies {
        if !hands.breakers.answered(dependency) {
            continue;
        }
        let except = hands.breakers.offices_waiting_alone(dependency);
        match hands.db.woken(dependency.waiting, dependency.office.as_ref(), &except).await {
            Ok(woken) => info!(waiting = ?dependency.waiting, woken, "what the documents waited for answers again, and they are read now"),
            Err(error) => warn!(%error, waiting = ?dependency.waiting, "the documents that waited are read when their own wait ends"),
        }
    }
}

fn watched(hands: &Hands, owner: KeyOwner, org: &Org, outcome: Outcome) -> Outcome {
    if let Outcome::Later(waiting) = outcome {
        hands.breakers.tripped(Dependency::of_a_call(waiting, owner, org));
    }
    outcome
}

pub(super) fn counted(number: impl TryInto<i32>) -> i32 {
    number.try_into().unwrap_or(i32::MAX)
}

#[cfg(test)]
mod tests {
    use super::counted;

    #[test]
    fn a_count_past_what_a_column_holds_is_written_as_the_most_it_holds_never_wrapped() {
        assert_eq!((counted(3_usize), counted(u32::MAX), counted(usize::MAX)), (3, i32::MAX, i32::MAX));
    }
}
