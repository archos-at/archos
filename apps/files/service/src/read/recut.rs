use crate::config::Patience;
use crate::domain::{Document, Outcome};
use crate::observe::meters;
use crate::read::attempt::{self, Hands};
use crate::storage::db::{MOST_RECUT_ATTEMPTS, NotRecut, Recut};
use std::time::Duration;
use tokio::sync::watch;
use tracing::{info, warn};

const BATCH: u8 = 4;
const RESTS: Duration = Duration::from_secs(60);
const BEATS_PER_LEASE: u32 = 3;

#[derive(Debug, Clone)]
pub(crate) struct Sweep {
    pub(crate) hands: Hands,
    pub(crate) lease: Duration,
    pub(crate) patience: Patience,
}

#[derive(Debug, Default, Clone, Copy)]
struct Tally {
    cut: usize,
    skipped: usize,
    later: usize,
}

impl Tally {
    fn count(&mut self, recut: &Recut) {
        match recut {
            Recut::Cut { .. } => self.cut += 1,
            Recut::Skipped(_) => self.skipped += 1,
            Recut::Later => self.later += 1,
        }
    }
}

impl Sweep {
    pub(crate) async fn run(self, mut stop: watch::Receiver<bool>) {
        while !*stop.borrow() {
            self.give_up_crashed().await;
            let leased = match self.hands.db.lease_outdated_cuts(i64::from(BATCH), self.lease).await {
                Ok(leased) => leased,
                Err(error) => {
                    warn!(%error, "no document cut by an older version could be leased");
                    Vec::new()
                }
            };
            let full = leased.len() == usize::from(BATCH);
            let tally = self.swept(leased, &stop).await;
            if tally.cut + tally.skipped + tally.later > 0 {
                info!(cut = tally.cut, skipped = tally.skipped, later = tally.later, "a batch of documents cut by an older version was cut again");
            }
            if full && tally.later == 0 {
                continue;
            }
            tokio::select! {
                () = tokio::time::sleep(self.patience.waited(RESTS)) => {}
                _ = stop.changed() => {}
            }
        }
    }

    async fn give_up_crashed(&self) {
        match self.hands.db.give_up_crashed_recuts().await {
            Ok(given_up) => {
                for document in given_up {
                    warn!(
                        document = %document.0,
                        attempts = MOST_RECUT_ATTEMPTS,
                        "a document whose cut again ended the service every time is skipped under this cut and keeps its passages"
                    );
                }
            }
            Err(error) => warn!(%error, "the documents whose cut again ended the service could not be skipped"),
        }
    }

    async fn swept(&self, leased: Vec<Document>, stop: &watch::Receiver<bool>) -> Tally {
        let mut tally = Tally::default();
        for document in leased {
            let recut = if *stop.borrow() || tally.later > 0 { Recut::Later } else { self.cut_again(&document, stop.clone()).await };
            tally.count(&recut);
            match self.hands.db.recut(&document, &recut).await {
                Ok(true) => {}
                Ok(false) => info!(document = %document.id.0, "a document cut again was taken over by another claim"),
                Err(error) => warn!(document = %document.id.0, %error, "a document cut again keeps its lease until it lapses"),
            }
        }
        if tally.cut > 0 {
            self.hands.news.spread();
        }
        tally
    }

    async fn cut_again(&self, document: &Document, mut stop: watch::Receiver<bool>) -> Recut {
        let working = attempt::cut_again(document, &self.hands);
        tokio::pin!(working);
        loop {
            tokio::select! {
                outcome = &mut working => return settled(document, outcome),
                _ = stop.changed() => return Recut::Later,
                () = tokio::time::sleep(self.lease / BEATS_PER_LEASE) => match self.hands.db.extend(document, self.lease).await {
                    Ok(true) => {}
                    Ok(false) => {
                        meters::lease_lost();
                        return Recut::Later;
                    }
                    Err(error) => warn!(document = %document.id.0, %error, "the lease of a document cut again could not be extended"),
                },
            }
        }
    }
}

fn settled(document: &Document, outcome: Option<Outcome>) -> Recut {
    match outcome {
        Some(Outcome::Searchable { pages, passages, learned, .. }) => Recut::Cut { pages, passages, learned },
        Some(Outcome::Later(_) | Outcome::Released { .. }) => Recut::Later,
        unfit => {
            let why = if unfit.is_some() { NotRecut::Failed } else { NotRecut::KeptReadsMissing };
            let (why_said, outcome): (&'static str, &'static str) = (why.into(), unfit.as_ref().map_or("none", Outcome::name));
            info!(document = %document.id.0, why = why_said, outcome, "a document cut by an older version keeps its passages until it is read again");
            Recut::Skipped(why)
        }
    }
}
