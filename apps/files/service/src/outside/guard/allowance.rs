use crate::domain::Org;
use crate::outside::provider::Secret;
use moka::Expiry;
use moka::future::Cache;
use reqwest::{Client, Url};
use serde::Deserialize;
use std::fmt;
use std::time::{Duration, Instant};
use tracing::{info, warn};

const TOKEN: &str = "x-internal-token";
const KNOWN_FOR: Duration = Duration::from_secs(15);
const ASKED_AGAIN_AFTER_NO_ANSWER: Duration = Duration::from_secs(5);
const ANSWER_WITHIN: Duration = Duration::from_secs(3);
const MOST_KNOWN: u64 = 512;

tokio::task_local! {
    static READ: Option<(Allowances, Org)>;
}

#[derive(Clone)]
pub(crate) struct Allowances {
    http: Client,
    route: Url,
    token: Secret,
    pub(crate) known_for: Duration,
    known: Cache<Org, Known>,
}

impl fmt::Debug for Allowances {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.debug_struct("Allowances").field("route", &self.route).field("known_for", &self.known_for).finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, Copy)]
struct Known {
    spent: bool,
    lasts: Duration,
}

#[derive(Debug, Clone, Copy)]
struct AsLongAsItLasts;

impl Expiry<Org, Known> for AsLongAsItLasts {
    fn expire_after_create(&self, _: &Org, known: &Known, _: Instant) -> Option<Duration> {
        Some(known.lasts)
    }
}

#[derive(Deserialize)]
struct Answer {
    spent: bool,
}

impl Allowances {
    pub(crate) fn new(route: Url, token: Secret) -> Result<Self, reqwest::Error> {
        let known = Cache::builder().max_capacity(MOST_KNOWN).expire_after(AsLongAsItLasts).build();
        Ok(Self { http: Client::builder().timeout(ANSWER_WITHIN).build()?, route, token, known_for: KNOWN_FOR, known })
    }

    pub(crate) async fn spent(&self, org: &Org) -> bool {
        self.known.get_with_by_ref(org, self.known_now(org)).await.spent
    }

    async fn known_now(&self, org: &Org) -> Known {
        match self.asked(org).await {
            Ok(spent) => {
                if spent {
                    info!(organisation = org.as_str(), "the office's allowance for reading is spent, and its files wait");
                }
                Known { spent, lasts: self.known_for }
            }
            Err(why) => {
                warn!(organisation = org.as_str(), why, "the office's allowance for reading could not be asked, and its files are read");
                Known { spent: false, lasts: ASKED_AGAIN_AFTER_NO_ANSWER }
            }
        }
    }

    async fn asked(&self, org: &Org) -> Result<bool, &'static str> {
        let mut route = self.route.clone();
        route.query_pairs_mut().append_pair("organizationId", org.as_str());
        let answer = self.http.get(route).header(TOKEN, &self.token).send().await.map_err(|_| "the web app did not answer")?;
        if !answer.status().is_success() {
            return Err("the web app refused");
        }
        let body = answer.bytes().await.map_err(|_| "the answer broke off")?;
        serde_json::from_slice::<Answer>(&body).map(|answer| answer.spent).map_err(|_| "the answer is not of the expected shape")
    }
}

pub(crate) async fn watched<T>(allowances: Option<&Allowances>, org: &Org, reading: impl Future<Output = T>) -> T {
    READ.scope(allowances.map(|allowances| (allowances.clone(), org.clone())), reading).await
}

pub(crate) async fn spent() -> bool {
    match READ.try_with(Clone::clone) {
        Ok(Some((allowances, org))) => allowances.spent(&org).await,
        Ok(None) | Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    #[derive(Debug, Default)]
    struct WebApp {
        asked: AtomicUsize,
        spent: AtomicBool,
        down: AtomicBool,
    }

    async fn web_app() -> Result<(Arc<WebApp>, Url), Box<dyn std::error::Error>> {
        let web_app = Arc::new(WebApp::default());
        let answers = Arc::clone(&web_app);
        let route = axum::routing::get(move || {
            answers.asked.fetch_add(1, Ordering::SeqCst);
            let answer = serde_json::json!({ "spent": answers.spent.load(Ordering::SeqCst) });
            std::future::ready(if answers.down.load(Ordering::SeqCst) { Err(axum::http::StatusCode::BAD_GATEWAY) } else { Ok(axum::Json(answer)) })
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let address = listener.local_addr()?;
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().route("/allowance", route)).await });
        Ok((web_app, Url::parse(&format!("http://{address}/allowance"))?))
    }

    #[tokio::test]
    async fn an_answer_is_remembered_for_a_while_and_no_answer_reads_on() -> Result<(), Box<dyn std::error::Error>> {
        let (web_app, route) = web_app().await?;
        let allowances = Allowances::new(route, Secret::from("token"))?;
        let (org, other) = (Org::parse("org_1")?, Org::parse("org_2")?);
        web_app.spent.store(true, Ordering::SeqCst);
        assert!(allowances.spent(&org).await && allowances.spent(&org).await);
        assert_eq!(web_app.asked.load(Ordering::SeqCst), 1, "the answer is asked once while it is fresh");
        web_app.down.store(true, Ordering::SeqCst);
        assert!(!allowances.spent(&other).await, "an office is read while its allowance cannot be asked");
        Ok(())
    }

    #[tokio::test]
    async fn an_office_many_reads_ask_about_at_once_is_asked_of_the_web_app_once() -> Result<(), Box<dyn std::error::Error>> {
        let (web_app, route) = web_app().await?;
        let allowances = Allowances::new(route, Secret::from("token"))?;
        let org = Org::parse("org_1")?;
        let asked = futures::future::join_all((0..8).map(|_| allowances.spent(&org))).await;
        assert_eq!(asked, vec![false; 8]);
        assert_eq!(web_app.asked.load(Ordering::SeqCst), 1);
        Ok(())
    }

    #[tokio::test]
    async fn a_read_learns_that_the_allowance_ran_out_while_it_spends() -> Result<(), Box<dyn std::error::Error>> {
        let (web_app, route) = web_app().await?;
        let allowances = Allowances { known_for: Duration::ZERO, ..Allowances::new(route, Secret::from("token"))? };
        let org = Org::parse("org_1")?;
        assert!(!spent().await, "outside the read of an office's file nothing is asked");
        let seen = watched(Some(&allowances), &org, async {
            let before = spent().await;
            web_app.spent.store(true, Ordering::SeqCst);
            (before, spent().await)
        });
        assert_eq!(seen.await, (false, true));
        assert_eq!(web_app.asked.load(Ordering::SeqCst), 2);
        Ok(())
    }
}
