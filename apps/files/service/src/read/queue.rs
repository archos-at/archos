use crate::api::health::Heartbeat;
use crate::config::Patience;
use crate::domain::{Claims, Document, Failure, Outcome};
use crate::observe::meters;
use crate::read::attempt::{self, Hands};
use crate::storage::db::Db;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Notify, Semaphore, watch};
use tokio::time::Instant;
use tracing::{error, info, warn};

const BEATS_PER_LEASE: u32 = 3;
const LOOK_AGAIN: Duration = Duration::from_secs(1);

#[derive(Debug, Clone)]
pub(crate) struct Runner {
    pub(crate) hands: Hands,
    pub(crate) wake: Arc<Notify>,
    pub(crate) at_once: usize,
    pub(crate) claims: Claims,
    pub(crate) lease: Duration,
    pub(crate) deadline: Duration,
    pub(crate) patience: Patience,
    pub(crate) heartbeat: Heartbeat,
}

impl Runner {
    pub(crate) async fn run(self, mut stop: watch::Receiver<bool>) {
        let free = Arc::new(Semaphore::new(self.at_once));
        while !*stop.borrow() {
            self.heartbeat.beat();
            attempt::probe(&self.hands).await;
            let claimed = match self.hands.db.claim(free.available_permits() as i64, self.lease, self.claims).await {
                Ok(claimed) => claimed,
                Err(error) => {
                    error!(%error, "work could not be claimed");
                    Vec::new()
                }
            };
            let found_work = !claimed.is_empty();
            if found_work {
                self.hands.news.spread();
            }
            for document in claimed {
                let Ok(slot) = Arc::clone(&free).acquire_owned().await else { return };
                let (hands, wake, timing, stop) =
                    (self.hands.clone(), Arc::clone(&self.wake), Timing { lease: self.lease, deadline: self.deadline }, stop.clone());
                tokio::spawn(async move {
                    carry_out(&document, &hands, timing, stop).await;
                    drop(slot);
                    hands.news.spread();
                    wake.notify_one();
                });
            }
            if found_work && free.available_permits() > 0 {
                continue;
            }
            tokio::select! {
                () = self.wake.notified() => {}
                () = tokio::time::sleep(self.patience.waited(LOOK_AGAIN)) => {}
                _ = stop.changed() => {}
            }
        }
        let _ = free.acquire_many(self.at_once as u32).await;
    }
}

#[derive(Debug, Clone, Copy)]
struct Timing {
    lease: Duration,
    deadline: Duration,
}

#[derive(Debug)]
enum Ended {
    Worked(Outcome),
    Stopped,
    Overran,
}

async fn carry_out(document: &Document, hands: &Hands, Timing { lease, deadline }: Timing, mut stop: watch::Receiver<bool>) {
    let started = Instant::now();
    let mut working = Box::pin(async {
        if Db::crashed_too_often(document) { attempt::failed(document, hands, Failure::Crashed).await } else { attempt::run(document, hands).await }
    });
    let stopping = async move {
        while !*stop.borrow_and_update() {
            if stop.changed().await.is_err() {
                break;
            }
        }
    };
    tokio::pin!(stopping);
    let past_deadline = tokio::time::sleep(deadline);
    tokio::pin!(past_deadline);
    let ended = loop {
        tokio::select! {
            outcome = &mut working => break Ended::Worked(outcome),
            () = &mut stopping => break Ended::Stopped,
            () = &mut past_deadline => break Ended::Overran,
            () = tokio::time::sleep(lease / BEATS_PER_LEASE) => match hands.db.extend(document, lease).await {
                Ok(true) => {}
                Ok(false) => {
                    meters::lease_lost();
                    return;
                }
                Err(error) => error!(document = %document.id.0, %error, "lease could not be extended"),
            },
        }
    };
    drop(working);
    let outcome = match ended {
        Ended::Worked(Outcome::Released { attempt_spent }) => Outcome::Released { attempt_spent: attempt_spent || started.elapsed() > lease },
        Ended::Worked(outcome) => outcome,
        Ended::Stopped => Outcome::Released { attempt_spent: started.elapsed() > lease },
        Ended::Overran => {
            warn!(document = %document.id.0, seconds = deadline.as_secs(), "the read ran past the longest any read may take, and is given up");
            attempt::failed(document, hands, Failure::GaveUp).await
        }
    };
    meters::read_settled(outcome.name(), started.elapsed());
    match hands.db.settle(document, &outcome).await {
        Ok(true) => info!(document = %document.id.0, outcome = outcome.name(), "work settled"),
        Ok(false) => info!(document = %document.id.0, "work was taken over by another claim"),
        Err(error) => error!(document = %document.id.0, %error, "outcome could not be recorded"),
    }
}
