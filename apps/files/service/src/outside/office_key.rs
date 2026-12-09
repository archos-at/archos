use crate::api::TOKEN;
use crate::domain::Org;
use crate::outside::provider::{Endpoint, Secret, on_openrouter};
use crate::outside::reach::Reach;
use crate::read::understanding::Understander;
use crate::read::understanding::model::Models;
use moka::Expiry;
use moka::future::Cache;
use reqwest::{Client, Url};
use serde::Deserialize;
use std::fmt;
use std::time::{Duration, Instant};
use tracing::{info, warn};

const HELD: Duration = Duration::from_secs(60);
const NONE_HELD: Duration = Duration::from_secs(30);
const ANSWER_WITHIN: Duration = Duration::from_secs(3);
const MOST_HELD: u64 = 512;

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the office's own model key could not be fetched: {0}")]
pub(crate) struct Unfetched(&'static str);

#[derive(Debug, Clone)]
pub(crate) struct OfficeKey {
    pub(crate) base_url: String,
    pub(crate) key: Secret,
}

#[derive(Clone)]
pub(crate) struct OfficeKeys {
    http: Client,
    route: Url,
    token: Secret,
    reach: Reach,
    held: Cache<Org, Option<OfficeKey>>,
}

impl fmt::Debug for OfficeKeys {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.debug_struct("OfficeKeys").field("route", &self.route).finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, Copy)]
struct HeldLongerWhenThereIsOne;

impl Expiry<Org, Option<OfficeKey>> for HeldLongerWhenThereIsOne {
    fn expire_after_create(&self, _: &Org, key: &Option<OfficeKey>, _: Instant) -> Option<Duration> {
        Some(if key.is_some() { HELD } else { NONE_HELD })
    }
}

#[derive(Deserialize)]
struct Answer {
    credential: Option<Credential>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Credential {
    base_url: String,
    api_key: String,
}

impl OfficeKeys {
    pub(crate) fn new(route: Url, token: Secret, reach: Reach) -> Result<Self, reqwest::Error> {
        let held = Cache::builder().max_capacity(MOST_HELD).expire_after(HeldLongerWhenThereIsOne).build();
        Ok(Self { http: Client::builder().timeout(ANSWER_WITHIN).build()?, route, token, reach, held })
    }

    pub(crate) async fn of(&self, org: &Org) -> Result<Option<OfficeKey>, Unfetched> {
        self.held.try_get_with_by_ref(org, self.pulled(org)).await.map_err(|unfetched| *unfetched)
    }

    pub(crate) async fn understander(&self, org: &Org, platform: &Understander) -> Result<Option<Understander>, Unfetched> {
        Ok(self.of(org).await?.map(|key| Understander { models: applied(&platform.models, &key), ..platform.clone() }))
    }

    async fn pulled(&self, org: &Org) -> Result<Option<OfficeKey>, Unfetched> {
        let key = self.asked(org).await.map_err(Unfetched)?;
        if key.is_some() {
            info!(organisation = org.as_str(), "the office's own model key is used");
        }
        Ok(key)
    }

    async fn asked(&self, org: &Org) -> Result<Option<OfficeKey>, &'static str> {
        let mut route = self.route.clone();
        route.query_pairs_mut().append_pair("organizationId", org.as_str());
        let asked = self.http.get(route).header(TOKEN, &self.token);
        let answer = asked.send().await.map_err(|_| "the web app did not answer")?;
        if !answer.status().is_success() {
            return Err("the web app refused");
        }
        let body = answer.bytes().await.map_err(|_| "the answer broke off")?;
        let answer: Answer = serde_json::from_slice(&body).map_err(|_| "the answer is not of the expected shape")?;
        let usable = answer.credential.filter(|credential| !credential.api_key.is_empty() && !credential.base_url.is_empty());
        let Some(credential) = usable else { return Ok(None) };
        if let Err(refused) = self.reach.admitted(&credential.base_url) {
            warn!(organisation = org.as_str(), %refused, "the office's own model key is not used: its base URL is not a public address");
            return Err("the office's base URL is not a public address");
        }
        Ok(Some(OfficeKey { base_url: credential.base_url, key: Secret::from(credential.api_key) }))
    }
}

pub(crate) fn applied(platform: &Models, office: &OfficeKey) -> Models {
    let mut models = platform.clone();
    let own_openrouter = on_openrouter(&office.base_url);
    for reading in [&mut models.transcription, &mut models.vision, &mut models.text] {
        if !(own_openrouter && on_openrouter(&reading.url)) {
            reading.url = format!("{}/chat/completions", office.base_url.trim_end_matches('/'));
        }
        own(reading, office);
    }
    if own_openrouter {
        own(&mut models.decision, office);
    } else {
        models.decides = false;
    }
    models
}

fn own(endpoint: &mut Endpoint, office: &OfficeKey) {
    endpoint.key = office.key.clone();
    endpoint.own_key = true;
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn office(base_url: &str) -> OfficeKey {
        OfficeKey { base_url: base_url.to_owned(), key: Secret::from("sk-office") }
    }

    fn uses(endpoint: &Endpoint) -> (&str, &str, bool) {
        (endpoint.url.as_str(), endpoint.key.exposed(), endpoint.own_key)
    }

    #[test]
    fn a_key_at_another_provider_reads_there_and_asks_no_decision_of_the_platform() {
        let models = applied(&Models::openrouter("sk-platform"), &office("https://gateway.example/v1/"));
        for reading in [&models.transcription, &models.vision, &models.text] {
            assert_eq!(uses(reading), ("https://gateway.example/v1/chat/completions", "sk-office", true));
        }
        assert!(!models.decides);
    }

    #[test]
    fn a_key_at_openrouter_pays_every_call_and_keeps_the_address_the_platform_reads_at() {
        let mut platform = Models::openrouter("sk-platform");
        platform.vision.url = "https://eu.openrouter.ai/api/v1/chat/completions".to_owned();
        let models = applied(&platform, &office("https://openrouter.ai/api/v1"));
        assert_eq!(uses(&models.vision), ("https://eu.openrouter.ai/api/v1/chat/completions", "sk-office", true));
        assert_eq!(uses(&models.text), ("https://openrouter.ai/api/v1/chat/completions", "sk-office", true));
        assert_eq!(uses(&models.decision), ("https://openrouter.ai/api/alpha/decisions", "sk-office", true));
        assert!(models.decides);
    }

    #[tokio::test]
    async fn a_fetch_that_fails_is_an_error_and_only_an_answer_is_remembered() -> Result<(), Box<dyn std::error::Error>> {
        let asked = Arc::new(Mutex::new(Vec::new()));
        let answers = Arc::clone(&asked);
        let route = axum::routing::get(move || {
            let nth = answers.lock().map_or(0, |mut asked| {
                asked.push(());
                asked.len()
            });
            let credential = serde_json::json!({ "credential": { "baseUrl": "https://gateway.example/v1", "apiKey": "sk-office" } });
            std::future::ready(if nth == 1 { Err(axum::http::StatusCode::SERVICE_UNAVAILABLE) } else { Ok(axum::Json(credential)) })
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let address = listener.local_addr()?;
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().route("/key", route)).await });
        let keys = OfficeKeys::new(Url::parse(&format!("http://{address}/key"))?, Secret::from("token"), Reach::Public)?;
        let org = Org::parse("org_1")?;
        let asks = || asked.lock().map_or(0, |asked| asked.len());
        assert_eq!(keys.of(&org).await.map(|key| key.is_some()), Err(Unfetched("the web app refused")));
        assert_eq!((keys.of(&org).await.map(|key| key.is_some()), asks()), (Ok(true), 2), "the failure was not remembered as 'no key'");
        assert_eq!((keys.of(&org).await.map(|key| key.is_some()), asks()), (Ok(true), 2), "an answer is remembered");
        Ok(())
    }

    async fn office_keys_answering(base_url: &'static str) -> Result<OfficeKeys, Box<dyn std::error::Error>> {
        let credential = serde_json::json!({ "credential": { "baseUrl": base_url, "apiKey": "sk-office" } });
        let route = axum::routing::get(move || std::future::ready(axum::Json(credential.clone())));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let address = listener.local_addr()?;
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().route("/key", route)).await });
        Ok(OfficeKeys::new(Url::parse(&format!("http://{address}/key"))?, Secret::from("token"), Reach::Public)?)
    }

    #[tokio::test]
    async fn a_key_whose_base_url_is_not_a_public_address_is_refused_and_never_read_as_no_key() -> Result<(), Box<dyn std::error::Error>> {
        let org = Org::parse("org_1")?;
        for private in ["https://169.254.169.254/v1", "https://10.0.0.5/v1", "https://frontend:3000/v1", "http://gateway.example/v1"] {
            let keys = office_keys_answering(private).await?;
            assert_eq!(keys.of(&org).await.map(|key| key.is_some()), Err(Unfetched("the office's base URL is not a public address")), "{private}");
        }
        assert_eq!(office_keys_answering("https://gateway.example/v1").await?.of(&org).await.map(|key| key.is_some()), Ok(true));
        Ok(())
    }

    #[test]
    fn a_key_is_never_shown() {
        let shown = format!("{:?}", office("https://gateway.example/v1"));
        assert!(!shown.contains("sk-office"), "{shown}");
    }
}
