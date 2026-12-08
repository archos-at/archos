use crate::db::Db;
use crate::domain::{Document, Failure, Outcome};
use crate::work::{self, Hands};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Notify, Semaphore, watch};
use tracing::{error, info};

const BEATS_PER_LEASE: u32 = 3;
const LOOK_AGAIN: Duration = Duration::from_secs(1);
const ERASED_AT_ONCE: i64 = 100;
const AFTER_AN_ERASE_FAILED: Duration = Duration::from_secs(5);

#[derive(Debug, Clone)]
pub struct Runner {
    pub hands: Hands,
    pub wake: Arc<Notify>,
    pub news: Arc<Notify>,
    pub at_once: usize,
    pub lease: Duration,
}

impl Runner {
    pub async fn run(self, mut stop: watch::Receiver<bool>) {
        let free = Arc::new(Semaphore::new(self.at_once));
        while !*stop.borrow() {
            let claimed = match self.hands.db.claim(free.available_permits() as i64, self.lease).await {
                Ok(claimed) => claimed,
                Err(error) => {
                    error!(%error, "work could not be claimed");
                    Vec::new()
                }
            };
            let found_work = !claimed.is_empty();
            if found_work {
                self.news.notify_one();
            }
            for document in claimed {
                let Ok(slot) = Arc::clone(&free).acquire_owned().await else { return };
                let (hands, wake, news, lease) = (self.hands.clone(), Arc::clone(&self.wake), Arc::clone(&self.news), self.lease);
                tokio::spawn(async move {
                    carry_out(&document, &hands, lease).await;
                    drop(slot);
                    news.notify_one();
                    wake.notify_one();
                });
            }
            if found_work && free.available_permits() > 0 {
                continue;
            }
            tokio::select! {
                () = self.wake.notified() => {}
                () = tokio::time::sleep(LOOK_AGAIN) => {}
                _ = stop.changed() => {}
            }
        }
        let _ = free.acquire_many(self.at_once as u32).await;
    }
}

pub async fn erase(hands: Hands, mut stop: watch::Receiver<bool>) {
    while !*stop.borrow() {
        let pause = match work::erase_forgotten(&hands, ERASED_AT_ONCE).await {
            Ok(erased) if erased == ERASED_AT_ONCE as usize => continue,
            Ok(_) => LOOK_AGAIN,
            Err(error) => {
                error!(%error, "forgotten files could not be erased and will be tried again");
                AFTER_AN_ERASE_FAILED
            }
        };
        tokio::select! {
            () = tokio::time::sleep(pause) => {}
            _ = stop.changed() => {}
        }
    }
}

async fn carry_out(document: &Document, hands: &Hands, lease: Duration) {
    let outcome = if Db::crashed_too_often(document) {
        Outcome::Failed(Failure::Crashed)
    } else {
        let working = work::run(document, hands);
        tokio::pin!(working);
        loop {
            tokio::select! {
                outcome = &mut working => break outcome,
                () = tokio::time::sleep(lease / BEATS_PER_LEASE) => match hands.db.extend(document, lease).await {
                    Ok(true) => {}
                    Ok(false) => return,
                    Err(error) => error!(document = %document.id.0, %error, "lease could not be extended"),
                },
            }
        }
    };
    match hands.db.settle(document, &outcome).await {
        Ok(true) => info!(document = %document.id.0, outcome = outcome.name(), "work settled"),
        Ok(false) => info!(document = %document.id.0, "work was taken over by another claim"),
        Err(error) => error!(document = %document.id.0, %error, "outcome could not be recorded"),
    }
}
