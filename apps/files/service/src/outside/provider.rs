use crate::config::Patience;
use crate::observe;
use crate::outside::guard::{allowance, spend};
use crate::outside::reach::{self, Reach};
use backon::{ExponentialBuilder, Retryable};
use reqwest::header::{HeaderValue, InvalidHeaderValue, RETRY_AFTER};
use reqwest::{Client, Url};
use secrecy::{ExposeSecret, SecretString};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};
use subtle::ConstantTimeEq;
use time::OffsetDateTime;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tracing::info;

pub(crate) const DEFAULT_BASE_URL: &str = "https://openrouter.ai/api/v1";
pub(crate) const DEFAULT_PREFERRED_PROVIDERS: [&str; 6] =
    ["azure/eu", "google-vertex/europe", "google-vertex/eu", "amazon-bedrock/eu-west-1", "mistral/eu", "azure/swedencentral"];
pub(crate) const DEFAULT_CALLS_AT_ONCE: usize = 64;
pub(crate) const DEFAULT_CALLS_PER_KEY: usize = 32;
const OPENROUTER_HOST: &str = "openrouter.ai";
const PLACED: [(&str, &str, &str); 2] = [("openrouter.ai", "openrouter", "US"), ("eu.openrouter.ai", "openrouter", "EU")];
const UNPLACED: &str = "unknown";
const IMAGE_CONSENT_HEADER: &str = "TypeSafe-Danger-Zone-Images";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const AGAIN: usize = 3;
const FIRST_PAUSE: Duration = Duration::from_secs(1);
const LONGEST_PAUSE: Duration = Duration::from_secs(30);
const SHOWN_REFUSAL_CHARS: usize = 300;
const MOST_KEYS_REMEMBERED: usize = 512;

#[derive(Clone)]
pub(crate) struct Secret(SecretString);

impl fmt::Debug for Secret {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.write_str("Secret(hidden)")
    }
}

impl From<String> for Secret {
    fn from(text: String) -> Self {
        Self(SecretString::from(text))
    }
}

impl From<&str> for Secret {
    fn from(text: &str) -> Self {
        Self(SecretString::from(text))
    }
}

impl PartialEq for Secret {
    fn eq(&self, other: &Self) -> bool {
        self.is(other.exposed().as_bytes())
    }
}

impl TryFrom<&Secret> for HeaderValue {
    type Error = InvalidHeaderValue;

    fn try_from(secret: &Secret) -> Result<Self, InvalidHeaderValue> {
        let mut value = Self::from_str(secret.exposed())?;
        value.set_sensitive(true);
        Ok(value)
    }
}

impl Secret {
    pub(crate) fn exposed(&self) -> &str {
        self.0.expose_secret()
    }

    pub(crate) fn is(&self, shown: &[u8]) -> bool {
        self.exposed().as_bytes().ct_eq(shown).into()
    }

    pub(crate) fn hidden_in(&self, text: &str) -> String {
        let secret = self.exposed();
        let hidden = if secret.is_empty() { text.to_owned() } else { text.replace(secret, "[key]") };
        hidden.chars().take(SHOWN_REFUSAL_CHARS).collect()
    }

    fn lane(&self) -> [u8; 32] {
        Sha256::digest(self.exposed().as_bytes()).into()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Routing {
    ZeroRetention,
    ZeroRetentionPinned,
    #[cfg(test)]
    Unrestricted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum KeyOwner {
    Deployment,
    HeldForOffice,
    Office,
}

#[derive(Debug, Clone)]
pub(crate) struct Endpoint {
    pub(crate) url: String,
    pub(crate) model: String,
    pub(crate) key: Secret,
    pub(crate) routing: Routing,
    pub(crate) key_owner: KeyOwner,
    pub(crate) preferred_providers: Vec<String>,
    pub(crate) timeout: Duration,
}

impl Endpoint {
    pub(crate) fn routed(&self, body: &mut Value) -> bool {
        let Some(fields) = body.as_object_mut().filter(|_| on_openrouter(&self.url)) else { return false };
        let preferred = &self.preferred_providers;
        let provider = match self.routing {
            #[cfg(test)]
            Routing::Unrestricted => return true,
            Routing::ZeroRetention => json!({ "zdr": true, "data_collection": "deny", "order": preferred, "allow_fallbacks": true }),
            Routing::ZeroRetentionPinned => json!({ "zdr": true, "data_collection": "deny", "only": preferred, "allow_fallbacks": false }),
        };
        fields.insert("provider".to_owned(), provider);
        true
    }
}

fn host_of(url: &str) -> String {
    Url::parse(url).ok().and_then(|url| url.host_str().map(str::to_lowercase)).unwrap_or_default()
}

pub(crate) fn on_openrouter(url: &str) -> bool {
    let host = host_of(url);
    host == OPENROUTER_HOST || host.ends_with(&format!(".{OPENROUTER_HOST}"))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Placement {
    pub(crate) subprocessor: String,
    pub(crate) processing_location: String,
    pub(crate) compliant: bool,
}

pub(crate) fn placed(url: &str) -> Placement {
    let host = host_of(url);
    let known = PLACED.iter().find(|(placed, _, _)| *placed == host);
    let (subprocessor, processing_location) = known.map_or((UNPLACED, UNPLACED), |(_, subprocessor, location)| (*subprocessor, *location));
    Placement { subprocessor: subprocessor.to_owned(), processing_location: processing_location.to_owned(), compliant: known.is_some() }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Step {
    Look,
    Transcribe,
    Describe,
    Understand,
    Permit,
    Embed,
}

impl Step {
    pub(crate) fn role(self) -> &'static str {
        match self {
            Self::Look => "look",
            Self::Transcribe => "transcribe",
            Self::Describe => "describe",
            Self::Understand => "understand",
            Self::Permit => "permit",
            Self::Embed => "embed",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(crate) struct Call {
    pub(crate) step: Step,
    pub(crate) requested_model: String,
    pub(crate) model: String,
    pub(crate) generation: Option<String>,
    pub(crate) input_tokens: u64,
    pub(crate) cached_tokens: u64,
    pub(crate) output_tokens: u64,
    pub(crate) cost_usd: Option<f64>,
    pub(crate) own_key: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(crate) struct Observation {
    pub(crate) step: Step,
    pub(crate) requested_model: String,
    pub(crate) placed: Placement,
    pub(crate) input: String,
    pub(crate) output: String,
    pub(crate) call: Option<Call>,
    pub(crate) error: Option<Failed>,
    #[serde(with = "time::serde::rfc3339")]
    pub(crate) asked: OffsetDateTime,
    pub(crate) millis: u64,
}

impl Observation {
    pub(crate) fn without_text(mut self) -> Self {
        self.input = fingerprint(self.input.as_bytes(), "text");
        self.output = fingerprint(self.output.as_bytes(), "text");
        self
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ErrorCode {
    Busy,
    RefusedPayment,
    Rejected,
    Unreachable,
    AllowanceSpent,
    CutOff,
    CutOffAskedAgain,
    Filtered,
    Empty,
    NotTheShape,
}

impl ErrorCode {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Busy => "busy",
            Self::RefusedPayment => "refused_payment",
            Self::Rejected => "rejected",
            Self::Unreachable => "unreachable",
            Self::AllowanceSpent => "allowance_spent",
            Self::CutOff => "cut_off",
            Self::CutOffAskedAgain => "cut_off_asked_again",
            Self::Filtered => "filtered",
            Self::Empty => "empty",
            Self::NotTheShape => "not_the_shape",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(crate) struct Failed {
    pub(crate) code: ErrorCode,
    pub(crate) said: String,
}

impl Failed {
    pub(crate) fn asked_again() -> Self {
        Self { code: ErrorCode::CutOffAskedAgain, said: "cut off at the output limit; asked once more with twice the limit".to_owned() }
    }
}

impl From<&AskError> for Failed {
    fn from(error: &AskError) -> Self {
        Self { code: error.code(), said: error.to_string() }
    }
}

impl fmt::Display for Failed {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.write_str(&self.said)
    }
}

pub(crate) fn fingerprint(bytes: &[u8], what: &str) -> String {
    let digest = hex::encode(Sha256::digest(bytes));
    format!("[{what}, {} bytes, sha256:{}]", bytes.len(), digest.chars().take(8).collect::<String>())
}

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub(crate) enum Unusable {
    #[error("it was cut off at the output limit, twice")]
    CutOff,
    #[error("the provider's content filter withheld it")]
    Filtered,
    #[error("it is empty")]
    Empty,
    #[error("it is not of the asked shape: {0}")]
    NotTheShape(String),
}

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub(crate) enum AskError {
    #[error("the model provider is busy or limits the rate: {0}")]
    Busy(String),
    #[error("the model provider refuses for payment reasons: {0}")]
    RefusedPayment(String),
    #[error("the model provider rejected the request for good ({status}): {message}")]
    Rejected { status: u16, message: String },
    #[error("the model provider could not be reached or gave no usable reply: {0}")]
    Unreachable(String),
    #[error("the office's allowance for reading is spent")]
    AllowanceSpent,
    #[error("the model answered, and the answer cannot be used: {0}")]
    Unusable(Unusable),
}

impl AskError {
    pub(crate) fn code(&self) -> ErrorCode {
        match self {
            Self::Busy(_) => ErrorCode::Busy,
            Self::RefusedPayment(_) => ErrorCode::RefusedPayment,
            Self::Rejected { .. } => ErrorCode::Rejected,
            Self::Unreachable(_) => ErrorCode::Unreachable,
            Self::AllowanceSpent => ErrorCode::AllowanceSpent,
            Self::Unusable(Unusable::CutOff) => ErrorCode::CutOff,
            Self::Unusable(Unusable::Filtered) => ErrorCode::Filtered,
            Self::Unusable(Unusable::Empty) => ErrorCode::Empty,
            Self::Unusable(Unusable::NotTheShape(_)) => ErrorCode::NotTheShape,
        }
    }

    pub(crate) fn worth_asking_again_later(&self) -> bool {
        matches!(self, Self::Busy(_) | Self::RefusedPayment(_) | Self::Unreachable(_) | Self::AllowanceSpent)
    }

    fn worth_asking_again_now(&self) -> bool {
        matches!(self, Self::Busy(_) | Self::Unreachable(_))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct AtOnce {
    pub(crate) all: usize,
    pub(crate) per_key: usize,
}

impl Default for AtOnce {
    fn default() -> Self {
        Self { all: DEFAULT_CALLS_AT_ONCE, per_key: DEFAULT_CALLS_PER_KEY }
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Gate {
    all: Arc<Semaphore>,
    per_key: usize,
    keys: Arc<Mutex<HashMap<[u8; 32], Arc<Semaphore>>>>,
}

#[derive(Debug)]
pub(crate) struct Turn {
    _on_the_key: Option<OwnedSemaphorePermit>,
    _among_all: Option<OwnedSemaphorePermit>,
}

impl Gate {
    pub(crate) fn new(at_once: AtOnce) -> Self {
        Self { all: Arc::new(Semaphore::new(at_once.all.max(1))), per_key: at_once.per_key.max(1), keys: Arc::default() }
    }

    pub(crate) async fn enter(&self, key: &Secret) -> Turn {
        let on_the_key = Arc::clone(&self.lane(key)).acquire_owned().await.ok();
        let among_all = Arc::clone(&self.all).acquire_owned().await.ok();
        Turn { _on_the_key: on_the_key, _among_all: among_all }
    }

    fn lane(&self, key: &Secret) -> Arc<Semaphore> {
        let mut keys = self.keys.lock().unwrap_or_else(PoisonError::into_inner);
        if keys.len() >= MOST_KEYS_REMEMBERED {
            keys.retain(|_, lane| Arc::strong_count(lane) > 1);
        }
        Arc::clone(keys.entry(key.lane()).or_insert_with(|| Arc::new(Semaphore::new(self.per_key))))
    }
}

#[derive(Debug)]
struct Refused {
    error: AskError,
    wait: Option<Duration>,
}

impl Refused {
    fn now(error: AskError) -> Self {
        Self { error, wait: None }
    }
}

fn refusal(status: u16, spent_a_limit: bool, owner: KeyOwner, message: String) -> AskError {
    match status {
        402 => AskError::RefusedPayment(message),
        403 if spent_a_limit => AskError::RefusedPayment(message),
        401 if owner == KeyOwner::HeldForOffice => AskError::RefusedPayment(message),
        408 | 429 | 500..=599 => AskError::Busy(message),
        _ => AskError::Rejected { status, message },
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Sent<'a> {
    pub(crate) endpoint: &'a Endpoint,
    pub(crate) body: &'a Value,
    pub(crate) shows_images: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct Provider {
    http: Client,
    office: Client,
    reach: Reach,
    gate: Gate,
    pub(crate) first_pause: Duration,
    pub(crate) longest_pause: Duration,
}

impl Provider {
    pub(crate) fn new(at_once: AtOnce) -> Result<Self, AskError> {
        let (http, office) = (client(Reach::Anywhere)?, client(Reach::Public)?);
        Ok(Self { http, office, reach: Reach::Public, gate: Gate::new(at_once), first_pause: FIRST_PAUSE, longest_pause: LONGEST_PAUSE })
    }

    pub(crate) fn reaching(self, reach: Reach) -> Result<Self, AskError> {
        Ok(Self { office: client(reach)?, reach, ..self })
    }

    #[must_use]
    pub(crate) fn patient(self, patience: Patience) -> Self {
        Self { first_pause: patience.waited(FIRST_PAUSE), longest_pause: patience.waited(LONGEST_PAUSE), ..self }
    }

    pub(crate) async fn send<T>(&self, sent: Sent<'_>, read: impl Fn(Value) -> Result<T, AskError>) -> Result<T, AskError> {
        if allowance::spent().await {
            return Err(AskError::AllowanceSpent);
        }
        let attempt = || async {
            let _turn = self.gate.enter(&sent.endpoint.key).await;
            self.send_once(sent).await.and_then(|reply| read(reply).map_err(Refused::now))
        };
        let pauses = ExponentialBuilder::new().with_min_delay(self.first_pause).with_max_delay(self.longest_pause).with_max_times(AGAIN).with_jitter();
        let longest = self.longest_pause;
        attempt
            .retry(pauses)
            .sleep(tokio::time::sleep)
            .when(|refused: &Refused| refused.error.worth_asking_again_now())
            .adjust(|refused, planned| planned.map(|planned| refused.wait.map_or(planned, |asked| asked.min(longest))))
            .await
            .map_err(|refused| refused.error)
    }

    async fn send_once(&self, sent: Sent<'_>) -> Result<Value, Refused> {
        let Sent { endpoint, body, shows_images } = sent;
        let http = if endpoint.key_owner == KeyOwner::Office {
            self.reach.admitted(&endpoint.url).map_err(|refused| Refused::now(out_of_reach(&refused)))?;
            &self.office
        } else {
            &self.http
        };
        let mut request = http.post(&endpoint.url).timeout(endpoint.timeout).bearer_auth(endpoint.key.exposed()).json(body);
        if shows_images {
            request = request.header(IMAGE_CONSENT_HEADER, "true");
        }
        let unreachable = |error: reqwest::Error| {
            Refused::now(
                reach::refusal_in(&error)
                    .map_or_else(|| AskError::Unreachable(endpoint.key.hidden_in(&error.without_url().to_string())), |refused| out_of_reach(&refused)),
            )
        };
        let response = request.send().await.map_err(unreachable)?;
        let status = response.status().as_u16();
        let wait = response.headers().get(RETRY_AFTER).and_then(|value| retry_after(value.to_str().ok()?, SystemTime::now()));
        let text = response.text().await.map_err(unreachable)?;
        let reply: Value = match serde_json::from_str(&text) {
            Ok(reply) => reply,
            Err(_) if status >= 400 => return Err(Refused { error: refusal(status, false, endpoint.key_owner, endpoint.key.hidden_in(&text)), wait }),
            Err(error) => return Err(Refused::now(AskError::Unreachable(format!("the reply is not JSON: {error}")))),
        };
        if let Some(problem) = reply.get("error").filter(|problem| !problem.is_null()) {
            let code = problem.get("code").and_then(Value::as_u64).and_then(|code| u16::try_from(code).ok()).filter(|code| *code >= 400);
            let said = problem.get("message").and_then(Value::as_str).map_or_else(|| problem.to_string(), str::to_owned);
            let message =
                problem.pointer("/metadata/raw").map_or(said.clone(), |raw| format!("{said}: {}", raw.as_str().map_or_else(|| raw.to_string(), str::to_owned)));
            let spent_a_limit = problem.pointer("/metadata/limit_source").is_some_and(Value::is_string);
            let error = refusal(code.unwrap_or(status), spent_a_limit, endpoint.key_owner, endpoint.key.hidden_in(&message));
            return Err(Refused { error, wait });
        }
        if status >= 400 {
            return Err(Refused { error: refusal(status, false, endpoint.key_owner, endpoint.key.hidden_in(&text)), wait });
        }
        Ok(reply)
    }
}

fn client(reach: Reach) -> Result<Client, AskError> {
    let built = reach.client(Client::builder().connect_timeout(CONNECT_TIMEOUT)).build();
    built.map_err(|error| AskError::Rejected { status: 0, message: format!("no HTTP client could be built: {error}") })
}

fn out_of_reach(refused: &reach::Refused) -> AskError {
    AskError::Rejected { status: 0, message: refused.to_string() }
}

fn retry_after(said: &str, now: SystemTime) -> Option<Duration> {
    let said = said.trim();
    match said.parse::<f64>() {
        Ok(seconds) => Duration::try_from_secs_f64(seconds).ok(),
        Err(_) => Some(httpdate::parse_http_date(said).ok()?.duration_since(now).unwrap_or(Duration::ZERO)),
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Watch {
    step: Step,
    requested_model: String,
    placed: Placement,
    input: String,
    asked: OffsetDateTime,
    started: Instant,
}

impl Watch {
    pub(crate) fn start(step: Step, endpoint: &Endpoint, input: String) -> Self {
        Self { step, requested_model: endpoint.model.clone(), placed: placed(&endpoint.url), input, asked: OffsetDateTime::now_utc(), started: Instant::now() }
    }

    pub(crate) fn seen(self, output: String, call: Option<Call>, error: Option<Failed>) -> Observation {
        let millis = u64::try_from(self.started.elapsed().as_millis()).unwrap_or(u64::MAX);
        let observation = Observation {
            step: self.step,
            requested_model: self.requested_model,
            placed: self.placed,
            input: self.input,
            output,
            call,
            error,
            asked: self.asked,
            millis,
        };
        noted(&observation);
        observation
    }
}

fn noted(observation: &Observation) {
    let call = observation.call.as_ref();
    if let Some(call) = call {
        spend::note(call);
    }
    observe::note(observation);
    info!(
        step = ?observation.step,
        model = call.map_or(observation.requested_model.as_str(), |call| call.model.as_str()),
        generation = call.and_then(|call| call.generation.as_deref()),
        input_tokens = call.map_or(0, |call| call.input_tokens),
        output_tokens = call.map_or(0, |call| call.output_tokens),
        cost_usd = call.and_then(|call| call.cost_usd),
        processed_in = observation.placed.processing_location,
        millis = observation.millis,
        error = observation.error.as_ref().map(|failed| failed.said.as_str()),
        "model request"
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::Json;
    use std::collections::BTreeSet;
    use std::future::Future;
    use std::path::Path;
    use std::pin::pin;
    use std::task::{Context, Poll, Waker};

    fn endpoint(url: &str, routing: Routing) -> Endpoint {
        Endpoint {
            url: url.to_owned(),
            model: "m".to_owned(),
            key: Secret::from("sk-office-secret"),
            routing,
            key_owner: KeyOwner::Deployment,
            preferred_providers: DEFAULT_PREFERRED_PROVIDERS.map(str::to_owned).to_vec(),
            timeout: Duration::from_secs(1),
        }
    }

    fn waits<T>(entering: impl Future<Output = T>) -> bool {
        pin!(entering).poll(&mut Context::from_waker(Waker::noop())).is_pending()
    }

    #[test]
    fn a_key_is_never_shown_and_never_quoted() {
        let key = Secret::from("sk-office-secret");
        assert_eq!(format!("{key:?} {:?}", endpoint(DEFAULT_BASE_URL, Routing::ZeroRetention)).matches("sk-office-secret").count(), 0);
        let said = key.hidden_in("Incorrect API key provided: sk-office-secret. You can find your key at ...");
        assert_eq!(said, "Incorrect API key provided: [key]. You can find your key at ...");
        assert_eq!(Secret::from("").hidden_in("no key"), "no key");
    }

    #[test]
    fn requests_to_openrouter_carry_the_data_rule_of_their_kind() {
        let routed = |url: &str, routing: Routing| {
            let mut body = json!({ "model": "m" });
            endpoint(url, routing).routed(&mut body);
            body
        };
        let open = routed(DEFAULT_BASE_URL, Routing::ZeroRetention);
        assert_eq!(
            open.get("provider"),
            Some(&json!({ "zdr": true, "data_collection": "deny", "order": DEFAULT_PREFERRED_PROVIDERS, "allow_fallbacks": true }))
        );
        let pinned = routed(DEFAULT_BASE_URL, Routing::ZeroRetentionPinned);
        assert_eq!(pinned.pointer("/provider/only"), Some(&json!(DEFAULT_PREFERRED_PROVIDERS)));
        assert_eq!(pinned.pointer("/provider/allow_fallbacks"), Some(&json!(false)));
        assert_eq!(routed(DEFAULT_BASE_URL, Routing::Unrestricted).get("provider"), None);
        assert_eq!(routed("http://127.0.0.1:9/v1", Routing::ZeroRetention).get("provider"), None);
        assert_eq!(routed("https://notopenrouter.ai/api/v1", Routing::ZeroRetention).get("provider"), None);
        assert!(on_openrouter("https://eu.openrouter.ai/api/v1") && !on_openrouter("https://gateway.example/v1"));
    }

    #[test]
    fn outcomes_follow_the_status() {
        let refused = |status| refusal(status, false, KeyOwner::Deployment, String::new());
        assert!(matches!(refused(429), AskError::Busy(_)));
        assert!(matches!(refused(503), AskError::Busy(_)));
        assert!(matches!(refused(402), AskError::RefusedPayment(_)));
        assert!(matches!(refused(400), AskError::Rejected { status: 400, .. }));
        assert!(matches!(refused(404), AskError::Rejected { status: 404, .. }));
        assert!(refused(402).worth_asking_again_later() && AskError::AllowanceSpent.worth_asking_again_later());
        assert!(!refused(400).worth_asking_again_later());
        assert!(!AskError::Unusable(Unusable::Empty).worth_asking_again_later());
        assert!(!refused(402).worth_asking_again_now() && !AskError::AllowanceSpent.worth_asking_again_now());
    }

    #[tokio::test]
    async fn a_spent_key_limit_or_a_disabled_office_key_waits_and_any_other_refusal_is_for_good() -> Result<(), Box<dyn std::error::Error>> {
        let provider_route = axum::routing::post(|Json(said): Json<Value>| {
            let status = said.get("status").and_then(Value::as_u64).and_then(|status| u16::try_from(status).ok()).unwrap_or(500);
            let metadata = said.get("metadata").cloned().unwrap_or_default();
            let error = json!({ "error": { "code": status, "message": "refused", "metadata": metadata } });
            std::future::ready((axum::http::StatusCode::from_u16(status).unwrap_or_default(), Json(error)))
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let address = listener.local_addr()?;
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().route("/v1/chat", provider_route)).await });
        let provider = Provider::new(AtOnce::default())?.reaching(Reach::Anywhere)?;
        let asked = async |status: u16, metadata: Value, key_owner: KeyOwner| {
            let called = Endpoint { key_owner, ..endpoint(&format!("http://{address}/v1/chat"), Routing::Unrestricted) };
            let body = json!({ "status": status, "metadata": metadata });
            provider.send(Sent { endpoint: &called, body: &body, shows_images: false }, Ok).await.err().map(|error| error.code())
        };
        let spent = |source: &str| json!({ "limit_source": source });
        for owner in [KeyOwner::Deployment, KeyOwner::HeldForOffice, KeyOwner::Office] {
            assert_eq!(asked(403, spent("openrouter_key_limit"), owner).await, Some(ErrorCode::RefusedPayment), "{owner:?}");
            assert_eq!(asked(403, spent("openrouter_workspace_budget"), owner).await, Some(ErrorCode::RefusedPayment), "{owner:?}");
            assert_eq!(asked(402, spent("openrouter_key_limit"), owner).await, Some(ErrorCode::RefusedPayment), "{owner:?}");
            assert_eq!(asked(403, json!({ "reasons": ["violence"] }), owner).await, Some(ErrorCode::Rejected), "{owner:?}");
        }
        assert_eq!(asked(401, Value::Null, KeyOwner::HeldForOffice).await, Some(ErrorCode::RefusedPayment), "a disabled key of ours is replaced");
        assert_eq!(asked(401, Value::Null, KeyOwner::Office).await, Some(ErrorCode::Rejected));
        assert_eq!(asked(401, Value::Null, KeyOwner::Deployment).await, Some(ErrorCode::Rejected));
        Ok(())
    }

    #[test]
    fn calls_wait_for_a_turn_on_their_key_and_among_all() {
        let gate = Gate::new(AtOnce { all: 3, per_key: 2 });
        let (platform, office) = (Secret::from("sk-platform"), Secret::from("sk-office"));
        let enters = |key: &Secret| pin!(gate.enter(key)).poll(&mut Context::from_waker(Waker::noop()));
        let (Poll::Ready(first), Poll::Ready(second)) = (enters(&platform), enters(&platform)) else { return assert!(waits(gate.enter(&platform)), "two fit") };
        assert!(waits(gate.enter(&platform)), "a third call on the key waits");
        let Poll::Ready(other) = enters(&office) else { return assert!(!waits(gate.enter(&office)), "another key has its own turns") };
        assert!(waits(gate.enter(&office)), "a fourth call waits for all the others");
        drop(first);
        assert!(!waits(gate.enter(&office)) && !waits(gate.enter(&platform)), "a finished call frees its turn");
        drop((second, other));
    }

    #[test]
    fn a_wait_the_provider_asks_for_is_read_as_seconds_or_a_date_and_never_as_what_cannot_be_waited() {
        let now = SystemTime::UNIX_EPOCH + Duration::from_secs(784_111_777);
        assert_eq!(retry_after(" 120 ", now), Some(Duration::from_secs(120)));
        assert_eq!(retry_after("0.5", now), Some(Duration::from_millis(500)));
        assert_eq!(retry_after("Sun, 06 Nov 1994 08:49:47 GMT", now), Some(Duration::from_secs(10)));
        assert_eq!(retry_after("Sun, 06 Nov 1994 08:49:27 GMT", now), Some(Duration::ZERO));
        for unusable in ["-1", "NaN", "inf", "1e400", "soon", ""] {
            assert_eq!(retry_after(unusable, now), None, "{unusable}");
        }
    }

    #[tokio::test]
    async fn a_call_waiting_to_ask_again_leaves_its_turn_on_the_key_to_others() -> Result<(), Box<dyn std::error::Error>> {
        let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counted = Arc::clone(&asked);
        let provider_route = axum::routing::post(move || {
            let first = counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0;
            let busy = (axum::http::StatusCode::TOO_MANY_REQUESTS, [(RETRY_AFTER, "2")], axum::Json(json!({ "error": { "message": "slow down" } })));
            let answered = (axum::http::StatusCode::OK, [(RETRY_AFTER, "0")], axum::Json(json!({ "id": "gen-1" })));
            std::future::ready(if first { busy } else { answered })
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let address = listener.local_addr()?;
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().route("/v1/chat", provider_route)).await });
        let provider = Provider::new(AtOnce { all: 1, per_key: 1 })?;
        let called = endpoint(&format!("http://{address}/v1/chat"), Routing::Unrestricted);
        let body = json!({});
        let sent = || provider.send(Sent { endpoint: &called, body: &body, shows_images: false }, Ok);
        let started = Instant::now();
        let (waiting, other) = tokio::join!(sent(), async {
            tokio::time::sleep(Duration::from_millis(200)).await;
            let answered = sent().await;
            (answered, started.elapsed())
        });
        assert!(waiting.is_ok() && other.0.is_ok());
        assert!(other.1 < Duration::from_secs(1), "the other call was answered while the first one waited: {:?}", other.1);
        assert!(started.elapsed() >= Duration::from_secs(2), "the first call waited as long as the provider asked");
        assert_eq!(asked.load(std::sync::atomic::Ordering::SeqCst), 3);
        Ok(())
    }

    #[tokio::test]
    async fn a_call_of_a_read_whose_allowance_ran_out_is_not_sent() -> Result<(), Box<dyn std::error::Error>> {
        let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counted = Arc::clone(&asked);
        let provider_route = axum::routing::post(move || {
            counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            std::future::ready(axum::Json(json!({ "id": "gen-1" })))
        });
        let allowance_route = axum::routing::get(|| std::future::ready(axum::Json(json!({ "spent": true }))));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let address = listener.local_addr()?;
        let routes = axum::Router::new().route("/v1/chat", provider_route).route("/allowance", allowance_route);
        tokio::spawn(async move { axum::serve(listener, routes).await });
        let allowances = crate::outside::guard::allowance::Allowances::new(Url::parse(&format!("http://{address}/allowance"))?, Secret::from("token"))?;
        let (provider, called) = (Provider::new(AtOnce::default())?, endpoint(&format!("http://{address}/v1/chat"), Routing::Unrestricted));
        let body = json!({});
        let sent = || provider.send(Sent { endpoint: &called, body: &body, shows_images: false }, Ok);
        assert!(sent().await.is_ok(), "a call outside an office's read is sent");
        let org = crate::domain::Org::parse("org_spent")?;
        let refused = allowance::watched(Some(&allowances), &org, sent()).await;
        assert_eq!(refused, Err(AskError::AllowanceSpent));
        assert_eq!(asked.load(std::sync::atomic::Ordering::SeqCst), 1, "the call of the read whose allowance is spent never reached the provider");
        Ok(())
    }

    #[tokio::test]
    async fn a_call_on_the_office_key_reaches_no_private_address_unless_the_operator_allows_it() -> Result<(), Box<dyn std::error::Error>> {
        let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counted = Arc::clone(&asked);
        let provider_route = axum::routing::post(move || {
            counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            std::future::ready(axum::Json(json!({ "id": "gen-1" })))
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let address = listener.local_addr()?;
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().route("/v1/chat", provider_route)).await });
        let platform = endpoint(&format!("http://{address}/v1/chat"), Routing::Unrestricted);
        let office = Endpoint { key_owner: KeyOwner::Office, ..platform.clone() };
        let body = json!({});
        let asks = || asked.load(std::sync::atomic::Ordering::SeqCst);
        let provider = Provider::new(AtOnce::default())?;
        for private in [office.url.clone(), format!("https://{address}/v1/chat"), "https://localhost/v1/chat".to_owned()] {
            let at_private = Endpoint { url: private.clone(), ..office.clone() };
            let refused = provider.send(Sent { endpoint: &at_private, body: &body, shows_images: false }, Ok).await;
            assert!(matches!(refused, Err(AskError::Rejected { status: 0, .. })), "{private}: {refused:?}");
        }
        assert_eq!(asks(), 0, "no call on the office's key reached a private address");
        assert!(
            provider.send(Sent { endpoint: &platform, body: &body, shows_images: false }, Ok).await.is_ok(),
            "the platform's own address is the operator's"
        );
        let anywhere = Provider::new(AtOnce::default())?.reaching(Reach::Anywhere)?;
        assert!(
            anywhere.send(Sent { endpoint: &office, body: &body, shows_images: false }, Ok).await.is_ok(),
            "BYOK_ALLOW_PRIVATE_BASE_URLS lets a private gateway be reached"
        );
        assert_eq!(asks(), 2);
        Ok(())
    }

    #[test]
    fn a_host_is_placed_where_the_data_flow_register_places_it() -> Result<(), Box<dyn std::error::Error>> {
        let register = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../configs/subprocessors");
        let mut registered = BTreeSet::new();
        for file in std::fs::read_dir(register)? {
            let text = std::fs::read_to_string(file?.path())?;
            let lines: Vec<&str> = text.lines().map(str::trim).collect();
            let id = lines.iter().find_map(|line| line.strip_prefix("id: ")).unwrap_or_default();
            for pair in lines.windows(2) {
                let (Some(host), Some(locations)) = (pair.first().and_then(|line| line.strip_prefix("- host: ")), pair.get(1)) else { continue };
                let Some(locations) = locations.strip_prefix("processing_location: [").and_then(|rest| rest.strip_suffix(']')) else { continue };
                registered.insert((host.to_owned(), id.to_owned(), locations.replace(' ', "")));
            }
        }
        let known: BTreeSet<_> = PLACED.iter().map(|(host, id, location)| ((*host).to_owned(), (*id).to_owned(), (*location).to_owned())).collect();
        assert_eq!(known, registered, "PLACED names every endpoint of configs/subprocessors, and nothing else");
        let europe = placed("https://eu.openrouter.ai/api/v1/chat/completions");
        assert_eq!((europe.subprocessor.as_str(), europe.processing_location.as_str(), europe.compliant), ("openrouter", "EU", true));
        assert_eq!(
            placed("https://gateway.example/v1"),
            Placement { subprocessor: "unknown".to_owned(), processing_location: "unknown".to_owned(), compliant: false }
        );
        Ok(())
    }
}
