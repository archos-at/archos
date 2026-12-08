use crate::spend::{self, Paid};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::{StreamExt, TryStreamExt, stream};
use reqwest::header::RETRY_AFTER;
use reqwest::{Client, Url};
use serde::Deserialize;
use serde_json::{Value, json};
use std::fmt;
use std::time::Duration;

pub const DEFAULT_BASE_URL: &str = "https://openrouter.ai/api/v1";
pub const DEFAULT_MODEL: &str = "openai/text-embedding-3-large";
pub const DEFAULT_PREFERRED_PROVIDERS: [&str; 6] =
    ["azure/eu", "google-vertex/europe", "google-vertex/eu", "amazon-bedrock/eu-west-1", "mistral/eu", "azure/swedencentral"];
const DEFAULT_BATCH: usize = 64;
const DEFAULT_AT_ONCE: usize = 4;
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(60);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const OPENROUTER_HOST: &str = "openrouter.ai";
const TRIES: u32 = 3;
const FIRST_PAUSE: Duration = Duration::from_secs(1);
const LONGEST_PAUSE: Duration = Duration::from_secs(30);
const SHOWN_REFUSAL_CHARS: usize = 300;
const EMBEDDING_ROLE: &str = "embed";

#[derive(Clone)]
pub struct Secret(pub String);

impl fmt::Debug for Secret {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.write_str("Secret(hidden)")
    }
}

#[derive(Debug, Clone)]
pub struct Provider {
    pub base_url: String,
    pub model: String,
    pub key: Secret,
    pub preferred_providers: Vec<String>,
    pub batch: usize,
    pub at_once: usize,
    pub timeout: Duration,
}

impl Provider {
    pub fn openrouter(key: String) -> Self {
        Self {
            base_url: DEFAULT_BASE_URL.to_owned(),
            model: DEFAULT_MODEL.to_owned(),
            key: Secret(key),
            preferred_providers: DEFAULT_PREFERRED_PROVIDERS.map(str::to_owned).to_vec(),
            batch: DEFAULT_BATCH,
            at_once: DEFAULT_AT_ONCE,
            timeout: DEFAULT_TIMEOUT,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Embedded {
    pub vectors: Vec<Vec<f32>>,
    pub calls: Vec<Call>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Call {
    pub model: String,
    pub generation: Option<String>,
    pub tokens: u64,
    pub cost_usd: Option<f64>,
}

impl Embedded {
    pub fn tokens(&self) -> u64 {
        self.calls.iter().map(|call| call.tokens).sum()
    }

    pub fn cost_usd(&self) -> f64 {
        self.calls.iter().filter_map(|call| call.cost_usd).sum()
    }
}

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum EmbedError {
    #[error("the embedding provider is busy or limits the rate: {0}")]
    Busy(String),
    #[error("the embedding provider refuses for payment reasons: {0}")]
    RefusedPayment(String),
    #[error("the embedding provider rejected the request for good ({status}): {message}")]
    Rejected { status: u16, message: String },
    #[error("the embedding provider could not be reached or gave no usable answer: {0}")]
    Unreachable(String),
}

#[derive(Debug, Clone)]
pub struct Embedder {
    http: Client,
    url: Url,
    provider: Provider,
}

impl Embedder {
    pub fn new(provider: Provider) -> Result<Self, EmbedError> {
        let unusable = |error: &dyn fmt::Display| EmbedError::Rejected { status: 0, message: format!("the embedding endpoint is not usable: {error}") };
        let url = Url::parse(&format!("{}/embeddings", provider.base_url.trim_end_matches('/'))).map_err(|error| unusable(&error))?;
        let http = Client::builder().timeout(provider.timeout).connect_timeout(CONNECT_TIMEOUT).build().map_err(|error| unusable(&error))?;
        Ok(Self { http, url, provider })
    }

    pub async fn embed(&self, texts: &[String]) -> Result<Embedded, EmbedError> {
        let batches: Vec<_> = texts.chunks(self.provider.batch.max(1)).map(|batch| self.embed_batch(batch)).collect();
        let answered: Vec<(Vec<Vec<f32>>, Call)> = stream::iter(batches).buffered(self.provider.at_once.max(1)).try_collect().await?;
        let (vectors, calls): (Vec<_>, Vec<_>) = answered.into_iter().unzip();
        Ok(Embedded { vectors: vectors.into_iter().flatten().collect(), calls })
    }

    async fn embed_batch(&self, batch: &[String]) -> Result<(Vec<Vec<f32>>, Call), EmbedError> {
        let body = request_body(&self.url, &self.provider, batch);
        let mut pause = FIRST_PAUSE;
        for attempt in 1..=TRIES {
            match self.ask(&body, batch.len()).await {
                Err(Refused { error: EmbedError::Busy(_) | EmbedError::Unreachable(_), wait }) if attempt < TRIES => {
                    tokio::time::sleep(wait.unwrap_or(pause).min(LONGEST_PAUSE)).await;
                    pause *= 2;
                }
                Err(refused) => return Err(refused.error),
                Ok(answer) => return Ok(answer),
            }
        }
        Err(EmbedError::Unreachable("no attempt was made".to_owned()))
    }

    async fn ask(&self, body: &Value, wanted: usize) -> Result<(Vec<Vec<f32>>, Call), Refused> {
        let sent = self.http.post(self.url.clone()).bearer_auth(&self.provider.key.0).json(body).send().await;
        let response = sent.map_err(|error| Refused::now(EmbedError::Unreachable(error.without_url().to_string())))?;
        let status = response.status().as_u16();
        let wait = response.headers().get(RETRY_AFTER).and_then(|value| value.to_str().ok()?.parse().ok()).map(Duration::from_secs_f64);
        let text = response.text().await.map_err(|error| Refused::now(EmbedError::Unreachable(error.without_url().to_string())))?;
        let answer: Answer = match serde_json::from_str(&text) {
            Ok(answer) => answer,
            Err(_) if status >= 400 => return Err(Refused { error: refusal(status, shown(&text)), wait }),
            Err(error) => return Err(Refused::now(EmbedError::Unreachable(format!("the answer is not an embedding list: {error}")))),
        };
        if let Some(problem) = answer.error {
            let code = problem.code.as_ref().and_then(Value::as_u64).and_then(|code| u16::try_from(code).ok()).filter(|code| *code >= 400);
            return Err(Refused { error: refusal(code.unwrap_or(status), shown(&problem.message)), wait });
        }
        if status >= 400 {
            return Err(Refused { error: refusal(status, shown(&text)), wait });
        }
        let mut items = answer.data;
        items.sort_by_key(|item| item.index);
        let vectors: Vec<Vec<f32>> = items.into_iter().map(|item| item.embedding.floats()).collect::<Option<_>>().unwrap_or_default();
        let size = vectors.first().map_or(0, Vec::len);
        if vectors.len() != wanted || size == 0 || vectors.iter().any(|vector| vector.len() != size) {
            return Err(Refused::now(EmbedError::Unreachable(format!("{wanted} texts were sent, {} usable vectors came back", vectors.len()))));
        }
        let usage = answer.usage.unwrap_or_default();
        let call = Call {
            model: answer.model.unwrap_or_else(|| self.provider.model.clone()),
            generation: answer.id,
            tokens: usage.total_tokens,
            cost_usd: usage.cost,
        };
        spend::note(Paid {
            role: EMBEDDING_ROLE,
            requested: &self.provider.model,
            model: &call.model,
            generation: call.generation.as_deref(),
            input_tokens: call.tokens,
            cached_tokens: 0,
            output_tokens: 0,
            cost_usd: call.cost_usd,
            own_key: false,
        });
        Ok((vectors, call))
    }
}

pub fn request_body(url: &Url, provider: &Provider, texts: &[String]) -> Value {
    let mut body = json!({ "input": texts, "model": provider.model, "encoding_format": "base64", "input_type": "passage", "truncate": "NONE" });
    let on_openrouter = url.host_str().is_some_and(|host| host == OPENROUTER_HOST || host.ends_with(&format!(".{OPENROUTER_HOST}")));
    if on_openrouter && let Some(fields) = body.as_object_mut() {
        fields.insert("provider".to_owned(), json!({ "zdr": true, "data_collection": "deny", "order": provider.preferred_providers, "allow_fallbacks": true }));
    }
    body
}

fn refusal(status: u16, message: String) -> EmbedError {
    match status {
        402 => EmbedError::RefusedPayment(message),
        408 | 429 | 500..=599 => EmbedError::Busy(message),
        _ => EmbedError::Rejected { status, message },
    }
}

fn shown(text: &str) -> String {
    text.chars().take(SHOWN_REFUSAL_CHARS).collect()
}

#[derive(Debug)]
struct Refused {
    error: EmbedError,
    wait: Option<Duration>,
}

impl Refused {
    fn now(error: EmbedError) -> Self {
        Self { error, wait: None }
    }
}

#[derive(Debug, Deserialize)]
struct Answer {
    id: Option<String>,
    model: Option<String>,
    #[serde(default)]
    data: Vec<Item>,
    usage: Option<Usage>,
    error: Option<Problem>,
}

#[derive(Debug, Deserialize)]
struct Item {
    index: usize,
    embedding: Encoded,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Encoded {
    Base64(String),
    Floats(Vec<f32>),
}

impl Encoded {
    fn floats(self) -> Option<Vec<f32>> {
        match self {
            Self::Floats(floats) => Some(floats),
            Self::Base64(text) => {
                let bytes = STANDARD.decode(text).ok()?;
                let (floats, rest) = bytes.as_chunks::<4>();
                rest.is_empty().then(|| floats.iter().map(|four| f32::from_le_bytes(*four)).collect())
            }
        }
    }
}

#[derive(Debug, Default, Deserialize)]
struct Usage {
    #[serde(default)]
    total_tokens: u64,
    cost: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct Problem {
    #[serde(default)]
    message: String,
    code: Option<Value>,
}

#[cfg(test)]
mod index_embedding {
    use super::*;

    fn body_for(base_url: &str) -> Result<Value, Box<dyn std::error::Error>> {
        let provider = Provider { base_url: base_url.to_owned(), ..Provider::openrouter("unused".to_owned()) };
        Ok(request_body(&Url::parse(&format!("{base_url}/embeddings"))?, &provider, &["Seite eins.".to_owned()]))
    }

    #[test]
    fn request_to_openrouter_carries_the_zero_retention_routing() -> Result<(), Box<dyn std::error::Error>> {
        let expected = json!({
            "input": ["Seite eins."], "model": DEFAULT_MODEL, "encoding_format": "base64", "input_type": "passage", "truncate": "NONE",
            "provider": { "zdr": true, "data_collection": "deny", "order": DEFAULT_PREFERRED_PROVIDERS, "allow_fallbacks": true },
        });
        assert_eq!(body_for(DEFAULT_BASE_URL)?, expected);
        Ok(())
    }

    #[test]
    fn request_to_another_host_carries_no_routing() -> Result<(), Box<dyn std::error::Error>> {
        assert_eq!(body_for("http://127.0.0.1:9/v1")?.get("provider"), None);
        assert_eq!(body_for("https://notopenrouter.ai/api/v1")?.get("provider"), None);
        Ok(())
    }

    #[test]
    fn the_key_is_never_shown() {
        let shown = format!("{:?}", Provider::openrouter("sk-secret".to_owned()));
        assert!(!shown.contains("sk-secret"), "{shown}");
    }

    #[test]
    fn outcomes_follow_the_status() {
        assert!(matches!(refusal(429, String::new()), EmbedError::Busy(_)));
        assert!(matches!(refusal(503, String::new()), EmbedError::Busy(_)));
        assert!(matches!(refusal(402, String::new()), EmbedError::RefusedPayment(_)));
        assert!(matches!(refusal(400, String::new()), EmbedError::Rejected { status: 400, .. }));
        assert!(matches!(refusal(404, String::new()), EmbedError::Rejected { status: 404, .. }));
    }
}
