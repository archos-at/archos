use crate::api::{Changed, Document};
use crate::db::Db;
use reqwest::{Client, Url};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Notify, watch};
use tracing::warn;

const TOKEN: &str = "x-internal-token";
const AT_ONCE: i64 = 200;
const LOOK_AGAIN: Duration = Duration::from_secs(1);
const AFTER_A_REFUSAL: Duration = Duration::from_secs(5);
const ANSWER_WITHIN: Duration = Duration::from_secs(10);

#[derive(Debug, Clone)]
pub struct Teller {
    pub db: Db,
    pub listener: Url,
    pub token: String,
    pub news: Arc<Notify>,
}

#[derive(Debug, thiserror::Error)]
enum NotTold {
    #[error(transparent)]
    Db(#[from] crate::db::DbError),
    #[error("the listener did not take the changes: {0}")]
    Listener(#[from] reqwest::Error),
}

impl Teller {
    pub async fn run(self, mut stop: watch::Receiver<bool>) {
        let http = Client::new();
        while !*stop.borrow() {
            let pause = match self.tell(&http).await {
                Ok(told) if told == AT_ONCE as usize => continue,
                Ok(_) => LOOK_AGAIN,
                Err(error) => {
                    warn!(%error, "state changes were not told and will be told again");
                    AFTER_A_REFUSAL
                }
            };
            tokio::select! {
                () = self.news.notified() => {}
                () = tokio::time::sleep(pause) => {}
                _ = stop.changed() => {}
            }
        }
    }

    async fn tell(&self, http: &Client) -> Result<usize, NotTold> {
        let untold = self.db.untold(AT_ONCE).await?;
        let forgotten = self.db.forgotten(AT_ONCE - untold.len() as i64).await?;
        if untold.is_empty() && forgotten.is_empty() {
            return Ok(0);
        }
        let told: Vec<_> = untold.iter().map(|document| (document.id, document.revision)).collect();
        let told_forgotten: Vec<_> = forgotten.iter().map(|document| (document.id, document.revision)).collect();
        let documents = untold.into_iter().map(Document::from).chain(forgotten.into_iter().map(Document::from)).collect();
        let changed = Changed { documents };
        http.post(self.listener.clone()).header(TOKEN, &self.token).timeout(ANSWER_WITHIN).json(&changed).send().await?.error_for_status()?;
        self.db.told(&told).await?;
        self.db.told_forgotten(&told_forgotten).await?;
        Ok(told.len() + told_forgotten.len())
    }
}
