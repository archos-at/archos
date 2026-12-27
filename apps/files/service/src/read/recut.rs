use crate::config::Patience;
use crate::domain::{Document, Org, Outcome};
use crate::observe::meters;
use crate::read::attempt::{self, Hands};
use crate::storage::db::{MOST_RECUT_ATTEMPTS, NotRecut, Recut};
use std::collections::HashMap;
use std::time::Duration;
use tokio::sync::watch;
use tokio::time::Instant;
use tracing::{info, warn};

const RESTS: Duration = Duration::from_secs(60);
const SITS_OUT: Duration = Duration::from_secs(60 * 60);
const BEATS_PER_LEASE: u32 = 3;

#[derive(Debug, Clone)]
pub(crate) struct Sweep {
    pub(crate) hands: Hands,
    pub(crate) lease: Duration,
    pub(crate) patience: Patience,
}

impl Sweep {
    pub(crate) async fn run(self, mut stop: watch::Receiver<bool>) {
        let mut sitting_out: HashMap<Org, Instant> = HashMap::new();
        while !*stop.borrow() {
            self.give_up_crashed().await;
            sitting_out.retain(|_, until| *until > Instant::now());
            let held_back: Vec<Org> = sitting_out.keys().cloned().collect();
            let leased = match self.hands.db.lease_outdated_cuts(1, self.lease, &held_back).await {
                Ok(leased) => leased,
                Err(error) => {
                    warn!(%error, "no document cut by an older version could be leased");
                    Vec::new()
                }
            };
            if let Some(document) = leased.first() {
                if !matches!(self.swept(document, stop.clone()).await, Recut::Later) {
                    continue;
                }
                sitting_out.insert(document.org.clone(), Instant::now() + self.patience.waited(SITS_OUT));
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

    async fn swept(&self, document: &Document, stop: watch::Receiver<bool>) -> Recut {
        let recut = self.cut_again(document, stop).await;
        match self.hands.db.recut(document, &recut).await {
            Ok(true) => info!(document = %document.id.0, ?recut, "a document cut by an older version was taken up"),
            Ok(false) => info!(document = %document.id.0, "a document cut again was taken over by another claim"),
            Err(error) => warn!(document = %document.id.0, %error, "a document cut again keeps its lease until it lapses"),
        }
        if matches!(recut, Recut::Cut { .. }) {
            self.hands.news.spread();
        }
        recut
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
