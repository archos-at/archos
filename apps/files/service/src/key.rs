use crate::domain::Org;
use crate::embedding::Secret;
use crate::understanding::Understander;
use crate::understanding::model::{Endpoint, Models};
use reqwest::{Client, Url};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};
use tracing::{info, warn};

const TOKEN: &str = "x-internal-token";
const HELD: Duration = Duration::from_secs(60);
const NONE_HELD: Duration = Duration::from_secs(30);
const ANSWER_WITHIN: Duration = Duration::from_secs(3);
const MOST_HELD: usize = 512;
const OPENROUTER_HOST: &str = "openrouter.ai";

#[derive(Debug, Clone)]
pub struct OfficeKey {
    pub base_url: String,
    pub key: Secret,
}

type Held = HashMap<Org, (Option<OfficeKey>, Instant)>;

#[derive(Debug, Clone)]
pub struct OfficeKeys {
    http: Client,
    route: Url,
    token: String,
    held: Arc<Mutex<Held>>,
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
    pub fn new(route: Url, token: String) -> Result<Self, reqwest::Error> {
        Ok(Self { http: Client::builder().timeout(ANSWER_WITHIN).build()?, route, token, held: Arc::default() })
    }

    pub async fn of(&self, org: &Org) -> Option<OfficeKey> {
        let now = Instant::now();
        if let Some((key, until)) = self.held.lock().unwrap_or_else(PoisonError::into_inner).get(org)
            && *until > now
        {
            return key.clone();
        }
        let (key, held) = match self.pulled(org).await {
            Ok(Some(key)) => {
                info!(organisation = org.as_str(), "the office's own model key is used");
                (Some(key), HELD)
            }
            Ok(None) => (None, NONE_HELD),
            Err(why) => {
                warn!(organisation = org.as_str(), why, "the office's own model key could not be fetched, and the platform's key is used");
                (None, NONE_HELD)
            }
        };
        let mut all = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        if all.len() >= MOST_HELD {
            all.retain(|_, (_, until)| *until > now);
        }
        all.insert(org.clone(), (key.clone(), now + held));
        key
    }

    pub async fn understander(&self, org: &Org, platform: &Understander) -> Option<Understander> {
        let key = self.of(org).await?;
        Some(Understander { models: applied(&platform.models, &key), ..platform.clone() })
    }

    async fn pulled(&self, org: &Org) -> Result<Option<OfficeKey>, &'static str> {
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
        Ok(usable.map(|credential| OfficeKey { base_url: credential.base_url, key: Secret(credential.api_key) }))
    }
}

pub fn applied(platform: &Models, office: &OfficeKey) -> Models {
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

fn on_openrouter(url: &str) -> bool {
    let host = Url::parse(url).ok().and_then(|url| url.host_str().map(str::to_owned)).unwrap_or_default();
    host == OPENROUTER_HOST || host.ends_with(&format!(".{OPENROUTER_HOST}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn office(base_url: &str) -> OfficeKey {
        OfficeKey { base_url: base_url.to_owned(), key: Secret("sk-office".to_owned()) }
    }

    fn uses(endpoint: &Endpoint) -> (&str, &str, bool) {
        (endpoint.url.as_str(), endpoint.key.0.as_str(), endpoint.own_key)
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

    #[test]
    fn a_key_is_never_shown() {
        let shown = format!("{:?}", office("https://gateway.example/v1"));
        assert!(!shown.contains("sk-office"), "{shown}");
    }
}
