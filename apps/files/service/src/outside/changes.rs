#[cfg(test)]
mod against_stores;

use crate::api::TOKEN;
use crate::api::wire::{Changed, Document, Heard};
use crate::domain::{DocumentId, Org};
use crate::outside::provider::Secret;
use crate::storage::db::Db;
use crate::storage::outbox::Outbox;
use reqwest::{Client, StatusCode, Url};
use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Notify, watch};
use tracing::warn;

const ORGANISATION: &str = "x-organization-id";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Listener {
    WebApp,
    AgentHost,
}

impl Listener {
    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::WebApp => "web_app",
            Self::AgentHost => "agent_host",
        }
    }

    fn at_once(self) -> i64 {
        match self {
            Self::WebApp => 200,
            Self::AgentHost => 50,
        }
    }

    fn answer_within(self) -> Duration {
        match self {
            Self::WebApp => Duration::from_secs(10),
            Self::AgentHost => Duration::from_secs(30),
        }
    }

    fn by_office(self) -> bool {
        self == Self::AgentHost
    }
}

#[derive(Debug, Clone, Default)]
pub(crate) struct News(Arc<[Arc<Notify>]>);

impl News {
    pub(crate) fn to(listeners: &[Arc<Notify>]) -> Self {
        Self(listeners.into())
    }

    pub(crate) fn spread(&self) {
        self.0.iter().for_each(|listener| listener.notify_one());
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Teller {
    pub(crate) db: Db,
    pub(crate) listener: Listener,
    pub(crate) url: Url,
    pub(crate) token: Secret,
    pub(crate) news: Arc<Notify>,
}

#[derive(Debug, thiserror::Error)]
enum NotTold {
    #[error(transparent)]
    Db(#[from] crate::storage::db::DbError),
    #[error("the listener did not take the changes: {0}")]
    Listener(#[from] reqwest::Error),
}

struct Batch {
    org: Option<Org>,
    told: Vec<(DocumentId, i64)>,
    documents: Vec<Document>,
}

impl Teller {
    pub(crate) async fn run(self, stop: watch::Receiver<bool>) {
        let http = Client::new();
        let outbox =
            Outbox { name: self.listener.name(), at_once: self.listener.at_once() as usize, news: Some(Arc::clone(&self.news)), patience: self.db.patience() };
        outbox.drain(stop, || self.tell(&http)).await;
    }

    async fn tell(&self, http: &Client) -> Result<usize, NotTold> {
        let most = self.listener.at_once();
        let untold = self.db.untold(self.listener, most).await?;
        let forgotten = self.db.forgotten(self.listener, most - untold.len() as i64).await?;
        let mut batches = BTreeMap::<Option<&str>, Batch>::new();
        let rows = untold.iter().map(|row| (row.org.clone(), row.id, row.revision, Document::from(row.clone())));
        let gone = forgotten.iter().map(|row| (row.org.clone(), row.id, row.revision, Document::from(row.clone())));
        let rows: Vec<_> = rows.chain(gone).collect();
        for (org, id, revision, document) in &rows {
            let key = self.listener.by_office().then(|| org.as_str());
            let batch = batches.entry(key).or_insert_with(|| Batch { org: self.listener.by_office().then(|| org.clone()), told: vec![], documents: vec![] });
            batch.told.push((*id, *revision));
            batch.documents.push(document.clone());
        }
        let (mut sent, mut failure) = (0, None);
        for batch in batches.into_values() {
            match self.send(http, batch).await {
                Ok(told) => sent += told,
                Err(error) => failure = Some(error),
            }
        }
        match failure {
            Some(error) if sent == 0 => Err(error),
            _ => Ok(sent),
        }
    }

    async fn send(&self, http: &Client, batch: Batch) -> Result<usize, NotTold> {
        match self.ask(http, &batch).await? {
            Answer::Heard(refused) => self.settle(batch.told, &refused).await,
            Answer::RefusedWhole if batch.told.len() > 1 => {
                warn!(listener = self.listener.name(), documents = batch.told.len(), "the listener refused a whole batch; it is told one document at a time");
                let mut told = 0;
                for one in batch.one_by_one() {
                    let refused = match self.ask(http, &one).await? {
                        Answer::Heard(refused) => refused,
                        Answer::RefusedWhole => one.ids(),
                    };
                    told += self.settle(one.told, &refused).await?;
                }
                Ok(told)
            }
            Answer::RefusedWhole => {
                let refused = batch.ids();
                self.settle(batch.told, &refused).await
            }
        }
    }

    async fn ask(&self, http: &Client, batch: &Batch) -> Result<Answer, NotTold> {
        let mut asked = http.post(self.url.clone()).header(TOKEN, &self.token).timeout(self.listener.answer_within());
        if let Some(org) = &batch.org {
            asked = asked.header(ORGANISATION, org.as_str());
        }
        let answer = asked.json(&Changed { documents: batch.documents.clone() }).send().await?;
        if refuses_the_batch(answer.status()) {
            return Ok(Answer::RefusedWhole);
        }
        let heard: Heard = serde_json::from_slice(&answer.error_for_status()?.bytes().await?).unwrap_or_default();
        Ok(Answer::Heard(heard.refused.into_iter().collect()))
    }

    async fn settle(&self, sent: Vec<(DocumentId, i64)>, refused: &HashSet<DocumentId>) -> Result<usize, NotTold> {
        let (refused, told): (Vec<_>, Vec<_>) = sent.into_iter().partition(|(id, _)| refused.contains(id));
        if !refused.is_empty() {
            let refused: Vec<_> = refused.into_iter().map(|(id, _)| id).collect();
            for (id, refusals) in self.db.refused(self.listener, &refused).await? {
                warn!(listener = self.listener.name(), document = %id.0, refusals, "the listener refused a document; it is told again later");
            }
        }
        if !told.is_empty() {
            self.db.told(self.listener, &told).await?;
        }
        Ok(told.len())
    }
}

enum Answer {
    Heard(HashSet<DocumentId>),
    RefusedWhole,
}

impl Batch {
    fn ids(&self) -> HashSet<DocumentId> {
        self.told.iter().map(|(id, _)| *id).collect()
    }

    fn one_by_one(self) -> impl Iterator<Item = Batch> {
        let org = self.org;
        self.told.into_iter().zip(self.documents).map(move |(told, document)| Batch { org: org.clone(), told: vec![told], documents: vec![document] })
    }
}

fn refuses_the_batch(status: StatusCode) -> bool {
    matches!(status, StatusCode::BAD_REQUEST | StatusCode::PAYLOAD_TOO_LARGE | StatusCode::UNPROCESSABLE_ENTITY)
}
