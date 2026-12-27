use crate::api::TOKEN;
use crate::domain::Org;
use crate::outside::embedding::Embedding;
use crate::outside::provider::{Endpoint, KeyOwner, Secret, on_openrouter};
use crate::outside::reach::Reach;
use crate::read::understanding::model::Models;
use moka::future::Cache;
use reqwest::{Client, Url};
use serde::Deserialize;
use std::fmt;
use std::time::Duration;
use tokio::time::Instant;
use tracing::{info, warn};

const HELD: Duration = Duration::from_secs(60);
const NONE_HELD: Duration = Duration::from_secs(30);
const STALE_FOR: Duration = Duration::from_secs(15 * 60);
const ANSWER_WITHIN: Duration = Duration::from_secs(10);
const MOST_HELD: u64 = 512;

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the office's model keys could not be fetched: {0}")]
pub(crate) struct Unfetched(&'static str);

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct OfficeKey {
    pub(crate) base_url: String,
    pub(crate) key: Secret,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct ModelKeys {
    pub(crate) own: Option<OfficeKey>,
    pub(crate) own_refused: Option<Unfetched>,
    pub(crate) held_for_it: Option<Secret>,
}

impl ModelKeys {
    pub(crate) fn reading(&self, deployment: &Models) -> Models {
        let mut models = deployment.clone();
        if let Some(key) = &self.held_for_it {
            for endpoint in [&mut models.transcription, &mut models.vision, &mut models.text, &mut models.decision] {
                lend(endpoint, key);
            }
        }
        if let Some(office) = &self.own {
            read_on_their_own(&mut models, office);
        }
        models
    }

    pub(crate) fn embedding(&self, deployment: &Embedding) -> Embedding {
        let mut embedding = deployment.clone();
        if let Some(key) = &self.held_for_it {
            lend(&mut embedding.endpoint, key);
        }
        embedding
    }

    pub(crate) fn reads_on(&self) -> KeyOwner {
        if self.own.is_some() { KeyOwner::Office } else { self.embeds_on() }
    }

    pub(crate) fn embeds_on(&self) -> KeyOwner {
        if self.held_for_it.is_some() { KeyOwner::HeldForOffice } else { KeyOwner::Deployment }
    }
}

fn lend(endpoint: &mut Endpoint, key: &Secret) {
    if on_openrouter(&endpoint.url) {
        endpoint.key = key.clone();
        endpoint.key_owner = KeyOwner::HeldForOffice;
    }
}

fn read_on_their_own(models: &mut Models, office: &OfficeKey) {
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
}

fn own(endpoint: &mut Endpoint, office: &OfficeKey) {
    endpoint.key = office.key.clone();
    endpoint.key_owner = KeyOwner::Office;
}

#[derive(Clone)]
pub(crate) struct OfficeKeys {
    http: Client,
    route: Url,
    token: Secret,
    reach: Reach,
    held: Cache<Org, Result<Held, Unfetched>>,
}

#[derive(Debug, Clone)]
struct Held {
    keys: ModelKeys,
    fetched: Instant,
    ask_again: Instant,
}

impl fmt::Debug for OfficeKeys {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.debug_struct("OfficeKeys").field("route", &self.route).finish_non_exhaustive()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Answer {
    credential: Option<Credential>,
    platform_key: Option<PlatformKey>,
    #[serde(default)]
    platform_key_unavailable: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Credential {
    base_url: String,
    api_key: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlatformKey {
    api_key: String,
}

impl OfficeKeys {
    pub(crate) fn new(route: Url, token: Secret, reach: Reach) -> Result<Self, reqwest::Error> {
        let held = Cache::builder().max_capacity(MOST_HELD).time_to_live(STALE_FOR).build();
        Ok(Self { http: Client::builder().timeout(ANSWER_WITHIN).build()?, route, token, reach, held })
    }

    pub(crate) async fn of(&self, org: &Org) -> Result<ModelKeys, Unfetched> {
        let due = |held: &Result<Held, Unfetched>| held.as_ref().map_or(true, |held| held.ask_again <= Instant::now());
        self.held.entry_by_ref(org).or_insert_with_if(self.pulled(org), due).await.into_value().map(|held| held.keys)
    }

    async fn pulled(&self, org: &Org) -> Result<Held, Unfetched> {
        let before = self.held.get(org).await.and_then(Result::ok);
        let answered = self.asked(org).await;
        let now = Instant::now();
        match answered {
            Ok(keys) => {
                if keys.own.is_some() {
                    info!(organisation = org.as_str(), "the office's own model key is used");
                }
                let held_for = if keys == ModelKeys::default() { NONE_HELD } else { HELD };
                Ok(Held { keys, fetched: now, ask_again: now + held_for })
            }
            Err(said) => {
                let still_good = before.filter(|held| held.keys.held_for_it.is_some() && now < held.fetched + STALE_FOR).ok_or(Unfetched(said))?;
                warn!(organisation = org.as_str(), said, "the office's model keys could not be fetched again, and the ones fetched before are used");
                Ok(Held { ask_again: (now + NONE_HELD).min(still_good.fetched + STALE_FOR), ..still_good })
            }
        }
    }

    async fn asked(&self, org: &Org) -> Result<ModelKeys, &'static str> {
        let mut route = self.route.clone();
        route.query_pairs_mut().append_pair("organizationId", org.as_str());
        let asked = self.http.get(route).header(TOKEN, &self.token);
        let answer = asked.send().await.map_err(|_| "the web app did not answer")?;
        if !answer.status().is_success() {
            return Err("the web app refused");
        }
        let body = answer.bytes().await.map_err(|_| "the answer broke off")?;
        let misshapen = "the answer is not of the expected shape";
        let Ok(answer) = serde_json::from_slice::<Answer>(&body) else { return Err(misshapen) };
        if answer.platform_key_unavailable {
            return Err("the key held for the office could not be had");
        }
        let held_for_it = match answer.platform_key {
            Some(key) if key.api_key.is_empty() => return Err(misshapen),
            key => key.map(|key| Secret::from(key.api_key)),
        };
        let own = answer.credential.filter(|credential| !credential.api_key.is_empty() && !credential.base_url.is_empty());
        if let Some(Err(refused)) = own.as_ref().map(|credential| self.reach.admitted(&credential.base_url)) {
            warn!(organisation = org.as_str(), %refused, "the office's own model key is not used: its base URL is not a public address");
            let own_refused = Some(Unfetched("the office's base URL is not a public address"));
            return Ok(ModelKeys { own: None, own_refused, held_for_it });
        }
        let own = own.map(|credential| OfficeKey { base_url: credential.base_url, key: Secret::from(credential.api_key) });
        Ok(ModelKeys { own, own_refused: None, held_for_it })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::Json;
    use axum::http::StatusCode;
    use serde_json::{Value, json};
    use std::sync::{Arc, Mutex};

    type Fallible<T = ()> = Result<T, Box<dyn std::error::Error>>;

    const DEPLOYMENT: &str = "sk-deployment";
    const HELD_FOR_IT: &str = "sk-held-for-the-office";
    const OWN: &str = "sk-office-own";

    fn keys(own: Option<&str>, held_for_it: bool) -> ModelKeys {
        ModelKeys {
            own: own.map(|base_url| OfficeKey { base_url: base_url.to_owned(), key: Secret::from(OWN) }),
            own_refused: None,
            held_for_it: held_for_it.then(|| Secret::from(HELD_FOR_IT)),
        }
    }

    fn uses(endpoint: &Endpoint) -> (&str, &str, KeyOwner) {
        (endpoint.url.as_str(), endpoint.key.exposed(), endpoint.key_owner)
    }

    fn carried(keys: &ModelKeys, models: &Models) -> [(String, KeyOwner); 5] {
        let read = keys.reading(models);
        let embedding = keys.embedding(&Embedding::openrouter(DEPLOYMENT.to_owned()));
        [&read.transcription, &read.vision, &read.text, &read.decision, &embedding.endpoint]
            .map(|endpoint| (endpoint.key.exposed().to_owned(), endpoint.key_owner))
    }

    #[test]
    fn every_endpoint_on_openrouter_carries_the_key_that_pays_for_the_office() {
        let models = Models::openrouter(DEPLOYMENT);
        let deployment = (DEPLOYMENT.to_owned(), KeyOwner::Deployment);
        let held = (HELD_FOR_IT.to_owned(), KeyOwner::HeldForOffice);
        let own = (OWN.to_owned(), KeyOwner::Office);
        let at_openrouter = "https://openrouter.ai/api/v1";
        let elsewhere = "https://gateway.example/v1";

        assert_eq!(carried(&keys(None, false), &models), [(); 5].map(|()| deployment.clone()));
        assert_eq!(carried(&keys(None, true), &models), [(); 5].map(|()| held.clone()));
        assert_eq!(carried(&keys(Some(at_openrouter), true), &models), [own.clone(), own.clone(), own.clone(), own.clone(), held.clone()]);
        assert_eq!(carried(&keys(Some(elsewhere), true), &models), [own.clone(), own.clone(), own.clone(), held.clone(), held.clone()]);
        assert_eq!(carried(&keys(Some(at_openrouter), false), &models), [own.clone(), own.clone(), own.clone(), own, deployment.clone()]);
        assert_eq!(
            [keys(None, false), keys(None, true), keys(Some(elsewhere), true)].map(|keys| (keys.reads_on(), keys.embeds_on())),
            [(KeyOwner::Deployment, KeyOwner::Deployment), (KeyOwner::HeldForOffice, KeyOwner::HeldForOffice), (KeyOwner::Office, KeyOwner::HeldForOffice)]
        );
    }

    #[test]
    fn a_lent_key_changes_no_address_model_or_routing_and_stays_off_an_endpoint_elsewhere() {
        let mut models = Models::openrouter(DEPLOYMENT);
        models.vision.url = "https://eu.openrouter.ai/api/v1/chat/completions".to_owned();
        models.text.url = "http://vllm.example/v1/chat/completions".to_owned();
        let read = keys(None, true).reading(&models);
        assert_eq!(uses(&read.vision), (models.vision.url.as_str(), HELD_FOR_IT, KeyOwner::HeldForOffice));
        assert_eq!(uses(&read.text), (models.text.url.as_str(), DEPLOYMENT, KeyOwner::Deployment));
        assert_eq!((&read.vision.model, read.vision.routing, read.decides), (&models.vision.model, models.vision.routing, true));
        assert_eq!(read.vision.preferred_providers, models.vision.preferred_providers);
    }

    #[test]
    fn a_key_at_another_provider_reads_there_and_asks_no_decision_of_the_platform() {
        let models = keys(Some("https://gateway.example/v1/"), false).reading(&Models::openrouter(DEPLOYMENT));
        for reading in [&models.transcription, &models.vision, &models.text] {
            assert_eq!(uses(reading), ("https://gateway.example/v1/chat/completions", OWN, KeyOwner::Office));
        }
        assert!(!models.decides);
    }

    #[test]
    fn a_key_at_openrouter_keeps_the_address_the_platform_reads_at() {
        let mut platform = Models::openrouter(DEPLOYMENT);
        platform.vision.url = "https://eu.openrouter.ai/api/v1/chat/completions".to_owned();
        let models = keys(Some("https://openrouter.ai/api/v1"), true).reading(&platform);
        assert_eq!(uses(&models.vision), ("https://eu.openrouter.ai/api/v1/chat/completions", OWN, KeyOwner::Office));
        assert_eq!(uses(&models.decision), ("https://openrouter.ai/api/alpha/decisions", OWN, KeyOwner::Office));
        assert!(models.decides);
    }

    type Answered = Result<Json<Value>, StatusCode>;

    async fn web_app(answers: impl Fn(usize) -> Answered + Clone + Send + Sync + 'static) -> Fallible<(OfficeKeys, impl Fn() -> usize)> {
        let asked = Arc::new(Mutex::new(0));
        let counted = Arc::clone(&asked);
        let route = axum::routing::get(move || {
            let nth = counted.lock().map_or(0, |mut asked| {
                *asked += 1;
                *asked
            });
            std::future::ready(answers(nth))
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let address = listener.local_addr()?;
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().route("/key", route)).await });
        let keys = OfficeKeys::new(Url::parse(&format!("http://{address}/key"))?, Secret::from("token"), Reach::Public)?;
        Ok((keys, move || asked.lock().map_or(0, |asked| *asked)))
    }

    fn answer(base_url: Option<&str>, platform_key: Option<&str>) -> Answered {
        let credential = base_url.map(|base_url| json!({ "baseUrl": base_url, "apiKey": OWN }));
        let platform_key = platform_key.map(|key| json!({ "apiKey": key, "keyFingerprint": "abcd" }));
        Ok(Json(json!({ "credential": credential, "platformKey": platform_key })))
    }

    async fn later(by: Duration) {
        tokio::time::pause();
        tokio::time::advance(by).await;
        tokio::time::resume();
    }

    #[tokio::test]
    async fn one_answer_holds_both_the_office_s_own_key_and_the_key_held_for_it() -> Fallible {
        let (keys_of, _) = web_app(|_| answer(Some("https://gateway.example/v1"), Some(HELD_FOR_IT))).await?;
        let org = Org::parse("org_1")?;
        assert_eq!(keys_of.of(&org).await, Ok(keys(Some("https://gateway.example/v1"), true)));
        let (without, _) = web_app(|_| Ok(Json(json!({ "credential": null })))).await?;
        assert_eq!(without.of(&org).await, Ok(ModelKeys::default()));
        Ok(())
    }

    #[tokio::test]
    async fn a_fetch_that_fails_is_an_error_and_only_an_answer_is_remembered() -> Fallible {
        let (keys_of, asks) = web_app(|nth| if nth == 1 { Err(StatusCode::SERVICE_UNAVAILABLE) } else { answer(None, Some(HELD_FOR_IT)) }).await?;
        let org = Org::parse("org_1")?;
        assert_eq!(keys_of.of(&org).await, Err(Unfetched("the web app refused")));
        assert_eq!((keys_of.of(&org).await, asks()), (Ok(keys(None, true)), 2), "the failure was not remembered as 'no key'");
        assert_eq!((keys_of.of(&org).await, asks()), (Ok(keys(None, true)), 2), "an answer is remembered");
        Ok(())
    }

    #[tokio::test]
    async fn keys_fetched_before_are_used_through_an_outage_for_a_quarter_of_an_hour_and_no_longer() -> Fallible {
        let (keys_of, asks) = web_app(|nth| if nth == 1 { answer(None, Some(HELD_FOR_IT)) } else { Err(StatusCode::BAD_GATEWAY) }).await?;
        let org = Org::parse("org_1")?;
        assert_eq!(keys_of.of(&org).await, Ok(keys(None, true)));
        later(HELD).await;
        assert_eq!((keys_of.of(&org).await, asks()), (Ok(keys(None, true)), 2), "asked again, and the old keys serve");
        assert_eq!((keys_of.of(&org).await, asks()), (Ok(keys(None, true)), 2), "a web app that is down is not asked for every file");
        later(STALE_FOR - HELD - Duration::from_secs(5)).await;
        assert_eq!((keys_of.of(&org).await, asks()), (Ok(keys(None, true)), 3));
        later(Duration::from_secs(5)).await;
        assert_eq!((keys_of.of(&org).await, asks()), (Err(Unfetched("the web app refused")), 4), "a quarter of an hour after they were fetched");
        Ok(())
    }

    #[tokio::test]
    async fn an_office_last_known_without_a_key_of_ours_is_not_read_on_the_shared_one_once_the_web_app_refuses() -> Fallible {
        let (keys_of, _) = web_app(|nth| if nth == 1 { answer(None, None) } else { Err(StatusCode::SERVICE_UNAVAILABLE) }).await?;
        let org = Org::parse("org_1")?;
        assert_eq!(keys_of.of(&org).await, Ok(ModelKeys::default()));
        later(NONE_HELD).await;
        assert_eq!(keys_of.of(&org).await, Err(Unfetched("the web app refused")));
        Ok(())
    }

    #[tokio::test]
    async fn a_key_whose_base_url_is_not_a_public_address_is_refused_and_never_read_as_no_key() -> Fallible {
        let org = Org::parse("org_1")?;
        for private in ["https://169.254.169.254/v1", "https://10.0.0.5/v1", "https://frontend:3000/v1", "http://gateway.example/v1"] {
            let (keys_of, _) = web_app(move |_| answer(Some(private), Some(HELD_FOR_IT))).await?;
            let own_refused = Some(Unfetched("the office's base URL is not a public address"));
            assert_eq!(keys_of.of(&org).await, Ok(ModelKeys { own_refused, ..keys(None, true) }), "{private}");
        }
        Ok(())
    }

    #[tokio::test]
    async fn an_empty_key_held_for_the_office_is_a_failure_and_never_the_shared_key() -> Fallible {
        let (keys_of, _) = web_app(|_| answer(None, Some(""))).await?;
        assert_eq!(keys_of.of(&Org::parse("org_1")?).await, Err(Unfetched("the answer is not of the expected shape")));
        Ok(())
    }

    #[tokio::test]
    async fn an_office_on_its_own_key_waits_while_the_key_held_for_it_cannot_be_had() -> Fallible {
        let (keys_of, _) = web_app(|_| {
            let credential = json!({ "baseUrl": "https://gateway.example/v1", "apiKey": OWN });
            Ok(Json(json!({ "credential": credential, "platformKey": null, "platformKeyUnavailable": true })))
        })
        .await?;
        assert_eq!(keys_of.of(&Org::parse("org_1")?).await, Err(Unfetched("the key held for the office could not be had")));
        Ok(())
    }

    #[test]
    fn a_key_is_never_shown() {
        let shown = format!("{:?}", keys(Some("https://gateway.example/v1"), true));
        assert!(!shown.contains(OWN) && !shown.contains(HELD_FOR_IT), "{shown}");
    }
}
