use crate::db::{Db, DbError};
use crate::domain::{Document, DocumentId, Org};
use reqwest::{Client, StatusCode, Url};
use serde::Serialize;
use std::collections::BTreeMap;
use std::time::Duration;
use tokio::sync::{mpsc, watch};
use tracing::{error, warn};
use uuid::Uuid;

const TOKEN: &str = "x-internal-token";
const ACTIVITY: &str = "ingest";
const AT_ONCE: i64 = 100;
const LOOK_AGAIN: Duration = Duration::from_secs(1);
const AFTER_A_REFUSAL: Duration = Duration::from_secs(5);
const ANSWER_WITHIN: Duration = Duration::from_secs(10);
const LONGEST_MODEL: usize = 200;
const LONGEST_GENERATION: usize = 120;

tokio::task_local! {
    static READ: Option<mpsc::UnboundedSender<Spending>>;
}

#[derive(Debug, Clone, PartialEq)]
pub struct Spending {
    pub role: &'static str,
    pub requested: String,
    pub model: String,
    pub generation: String,
    pub input_tokens: i64,
    pub cached_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: Option<f64>,
    pub own_key: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct Paid<'a> {
    pub role: &'static str,
    pub requested: &'a str,
    pub model: &'a str,
    pub generation: Option<&'a str>,
    pub input_tokens: u64,
    pub cached_tokens: u64,
    pub output_tokens: u64,
    pub cost_usd: Option<f64>,
    pub own_key: bool,
}

#[derive(Debug, Clone, PartialEq, sqlx::FromRow)]
pub struct Spent {
    pub id: i64,
    pub org: Org,
    pub document: DocumentId,
    pub role: String,
    pub requested: String,
    pub model: String,
    pub generation: String,
    pub input_tokens: i64,
    pub cached_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: Option<f64>,
    pub own_key: bool,
}

pub fn note(paid: Paid<'_>) {
    let cut = |text: &str, most: usize| text.chars().take(most).collect::<String>();
    let count = |tokens: u64| i64::try_from(tokens).unwrap_or(i64::MAX);
    let spending = Spending {
        role: paid.role,
        requested: cut(paid.requested, LONGEST_MODEL),
        model: cut(paid.model, LONGEST_MODEL),
        generation: paid.generation.map_or_else(|| format!("files-{}", Uuid::new_v4()), |given| cut(given, LONGEST_GENERATION)),
        input_tokens: count(paid.input_tokens),
        cached_tokens: count(paid.cached_tokens),
        output_tokens: count(paid.output_tokens),
        cost_usd: paid.cost_usd.filter(|cost| cost.is_finite() && *cost >= 0.0),
        own_key: paid.own_key,
    };
    let (role, generation) = (spending.role, spending.generation.clone());
    match READ.try_with(|read| read.as_ref().map(|book| book.send(spending).is_ok())) {
        Ok(Some(true) | None) => {}
        Ok(Some(false)) | Err(_) => warn!(role, generation, "a model was asked outside the read of a document, and what it cost is not booked"),
    }
}

pub async fn booked<T>(db: &Db, books: bool, document: &Document, reading: impl Future<Output = T>) -> T {
    if !books {
        return READ.scope(None, reading).await;
    }
    let (book, mut spent) = mpsc::unbounded_channel::<Spending>();
    let (db, org, id) = (db.clone(), document.org.clone(), document.id);
    let writing = tokio::spawn(async move {
        while let Some(spending) = spent.recv().await {
            if let Err(error) = db.spend(&org, id, &spending).await {
                error!(document = %id.0, generation = spending.generation, %error, "what a model call cost could not be kept and is not booked");
            }
        }
    });
    let done = READ.scope(Some(book), reading).await;
    if writing.await.is_err() {
        error!(document = %document.id.0, "keeping what the model calls cost stopped early");
    }
    done
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Batch<'a> {
    organization_id: &'a str,
    job_id: String,
    activity: &'static str,
    events: Vec<Event<'a>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Event<'a> {
    model: &'a str,
    requested_model: &'a str,
    generation_id: &'a str,
    prompt_tokens: i64,
    completion_tokens: i64,
    total_tokens: i64,
    cached_tokens: i64,
    cost_usd: f64,
    cost_source: &'static str,
    is_byok: bool,
    role: &'a str,
}

impl<'a> From<&'a Spent> for Event<'a> {
    fn from(spent: &'a Spent) -> Self {
        Self {
            model: &spent.model,
            requested_model: &spent.requested,
            generation_id: &spent.generation,
            prompt_tokens: spent.input_tokens,
            completion_tokens: spent.output_tokens,
            total_tokens: spent.input_tokens.saturating_add(spent.output_tokens),
            cached_tokens: spent.cached_tokens,
            cost_usd: spent.cost_usd.unwrap_or(0.0),
            cost_source: if spent.cost_usd.is_some() { "usage_field" } else { "missing" },
            is_byok: spent.own_key,
            role: &spent.role,
        }
    }
}

#[derive(Debug, Clone)]
pub struct Booker {
    pub db: Db,
    pub route: Url,
    pub token: String,
}

#[derive(Debug, thiserror::Error)]
enum NotBooked {
    #[error(transparent)]
    Db(#[from] DbError),
    #[error("the web app did not take the usage: {0}")]
    WebApp(#[from] reqwest::Error),
}

impl Booker {
    pub async fn run(self, mut stop: watch::Receiver<bool>) {
        let http = Client::new();
        while !*stop.borrow() {
            let pause = match self.book(&http).await {
                Ok(booked) if booked == AT_ONCE as usize => continue,
                Ok(_) => LOOK_AGAIN,
                Err(error) => {
                    warn!(%error, "model usage was not booked and will be booked again");
                    AFTER_A_REFUSAL
                }
            };
            tokio::select! {
                () = tokio::time::sleep(pause) => {}
                _ = stop.changed() => {}
            }
        }
    }

    async fn book(&self, http: &Client) -> Result<usize, NotBooked> {
        let unbooked = self.db.unbooked(AT_ONCE).await?;
        let mut reads: BTreeMap<(&str, Uuid), Vec<&Spent>> = BTreeMap::new();
        for spent in &unbooked {
            reads.entry((spent.org.as_str(), spent.document.0)).or_default().push(spent);
        }
        let mut first_refusal = None;
        for ((org, document), spent) in reads {
            let batch =
                Batch { organization_id: org, job_id: document.to_string(), activity: ACTIVITY, events: spent.iter().map(|one| Event::from(*one)).collect() };
            let answer = http.post(self.route.clone()).header(TOKEN, &self.token).timeout(ANSWER_WITHIN).json(&batch).send().await;
            match answer.and_then(|answer| if never_taken(answer.status()) { Ok(answer) } else { answer.error_for_status() }) {
                Ok(answer) => {
                    if !answer.status().is_success() {
                        error!(%document, status = answer.status().as_u16(), calls = spent.len(), "the web app refuses this usage for good, and it is dropped");
                    }
                    self.db.booked(&spent.iter().map(|one| one.id).collect::<Vec<_>>()).await?;
                }
                Err(refused) => first_refusal = first_refusal.or(Some(refused.without_url())),
            }
        }
        first_refusal.map_or(Ok(unbooked.len()), |refused| Err(refused.into()))
    }
}

fn never_taken(status: StatusCode) -> bool {
    matches!(status, StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY)
}
