use crate::storage::db::Db;
use crate::storage::store::Store;
use axum::http::StatusCode;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tokio::time::{Instant, timeout};
use tracing::{error, warn};

pub(crate) const SILENT_AT_MOST: Duration = Duration::from_secs(300);
const ANSWERED_WITHIN: Duration = Duration::from_secs(2);

#[derive(Debug, Clone)]
pub(crate) struct Heartbeat {
    started: Instant,
    last_beat_millis: Arc<AtomicU64>,
}

impl Default for Heartbeat {
    fn default() -> Self {
        Self { started: Instant::now(), last_beat_millis: Arc::default() }
    }
}

impl Heartbeat {
    pub(crate) fn beat(&self) {
        let now = u64::try_from(self.started.elapsed().as_millis()).unwrap_or(u64::MAX);
        self.last_beat_millis.store(now, Ordering::Relaxed);
    }

    pub(crate) fn silent_for(&self) -> Duration {
        self.started.elapsed().saturating_sub(Duration::from_millis(self.last_beat_millis.load(Ordering::Relaxed)))
    }
}

pub(crate) fn alive(heartbeat: &Heartbeat) -> StatusCode {
    let silent = heartbeat.silent_for();
    if silent <= SILENT_AT_MOST {
        return StatusCode::NO_CONTENT;
    }
    error!(silent_seconds = silent.as_secs(), "the loop that claims work has not turned: the process is stuck");
    StatusCode::SERVICE_UNAVAILABLE
}

pub(crate) async fn ready(db: &Db, store: &Store) -> StatusCode {
    let (database, objects) = tokio::join!(timeout(ANSWERED_WITHIN, db.reachable()), timeout(ANSWERED_WITHIN, store.reachable()));
    let database = database.map_err(|_| "no answer in time".to_owned()).and_then(|answered| answered.map_err(|error| error.to_string()));
    let objects = objects.map_err(|_| "no answer in time".to_owned()).and_then(|answered| answered.map_err(|error| error.to_string()));
    if let (Ok(()), Ok(())) = (&database, &objects) {
        return StatusCode::NO_CONTENT;
    }
    warn!(database = ?database.err(), object_store = ?objects.err(), "not ready: a store the service needs for every request does not answer");
    StatusCode::SERVICE_UNAVAILABLE
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(start_paused = true)]
    async fn a_process_is_alive_while_its_loop_turns_and_not_once_it_stopped_turning() {
        let heartbeat = Heartbeat::default();
        tokio::time::sleep(SILENT_AT_MOST / 2).await;
        assert_eq!(alive(&heartbeat), StatusCode::NO_CONTENT, "a loop that just started has not been silent too long");
        heartbeat.beat();
        tokio::time::sleep(SILENT_AT_MOST).await;
        assert_eq!(alive(&heartbeat), StatusCode::NO_CONTENT);
        tokio::time::sleep(Duration::from_secs(1)).await;
        assert_eq!(alive(&heartbeat), StatusCode::SERVICE_UNAVAILABLE);
        heartbeat.beat();
        assert_eq!(alive(&heartbeat), StatusCode::NO_CONTENT);
    }
}
