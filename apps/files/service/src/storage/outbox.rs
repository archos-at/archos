use crate::config::Patience;
use std::fmt::Display;
use std::future::Future;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Notify, watch};
use tracing::warn;

const LOOK_AGAIN: Duration = Duration::from_secs(1);
const AFTER_A_FAILURE: Duration = Duration::from_secs(5);

#[derive(Debug, Clone)]
pub(crate) struct Outbox {
    pub(crate) name: &'static str,
    pub(crate) at_once: usize,
    pub(crate) news: Option<Arc<Notify>>,
    pub(crate) patience: Patience,
}

impl Outbox {
    pub(crate) async fn drain<E, F, Sent>(self, mut stop: watch::Receiver<bool>, mut batch: F)
    where
        E: Display,
        F: FnMut() -> Sent,
        Sent: Future<Output = Result<usize, E>>,
    {
        let news = self.news.unwrap_or_default();
        while !*stop.borrow() {
            let pause = match batch().await {
                Ok(sent) if sent >= self.at_once => continue,
                Ok(_) => self.patience.waited(LOOK_AGAIN),
                Err(error) => {
                    warn!(outbox = self.name, %error, "a batch was not sent and will be sent again");
                    self.patience.waited(AFTER_A_FAILURE)
                }
            };
            tokio::select! {
                () = news.notified() => {}
                () = tokio::time::sleep(pause) => {}
                _ = stop.changed() => {}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[tokio::test(start_paused = true)]
    async fn a_full_batch_is_followed_at_once_a_failed_one_after_a_pause_and_a_stop_ends_the_loop() {
        let (stopping, stop) = watch::channel(false);
        let calls = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&calls);
        let started = tokio::time::Instant::now();
        let outbox = Outbox { name: "test", at_once: 2, news: None, patience: Patience::FULL };
        let draining = tokio::spawn(outbox.drain(stop, move || {
            let answer = match counted.fetch_add(1, Ordering::SeqCst) {
                0 | 1 => Ok(2),
                2 => Err("the listener is down"),
                _ => Ok(0),
            };
            std::future::ready(answer)
        }));
        tokio::time::sleep(AFTER_A_FAILURE / 2).await;
        assert_eq!(calls.load(Ordering::SeqCst), 3, "two full batches went at once, the failure waits");
        tokio::time::sleep(AFTER_A_FAILURE / 2 + LOOK_AGAIN / 2).await;
        assert_eq!(calls.load(Ordering::SeqCst), 4, "after the pause it is tried again, then an empty outbox is looked at once a second");
        stopping.send_replace(true);
        assert!(draining.await.is_ok());
        assert!(started.elapsed() < AFTER_A_FAILURE * 2);
    }
}
