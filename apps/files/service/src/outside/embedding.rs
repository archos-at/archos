use crate::outside::office_key::ModelKeys;
use crate::outside::provider::{
    AskError, Call, DEFAULT_PREFERRED_PROVIDERS, Endpoint, Failed, KeyOwner, Provider, Routing, Secret, Sent, Step, Watch, fingerprint,
};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::{StreamExt, stream};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

pub(crate) const DEFAULT_MODEL: &str = "openai/text-embedding-3-large";
const DEFAULT_BATCH: usize = 64;
const DEFAULT_AT_ONCE: usize = 4;
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone)]
pub(crate) struct Embedding {
    pub(crate) endpoint: Endpoint,
    pub(crate) batch: usize,
    pub(crate) at_once: usize,
}

impl Embedding {
    #[cfg(test)]
    pub(crate) fn openrouter(key: String) -> Self {
        Self::at(crate::outside::provider::DEFAULT_BASE_URL, DEFAULT_MODEL, key)
    }

    pub(crate) fn at(base_url: &str, model: &str, key: String) -> Self {
        let endpoint = Endpoint {
            url: format!("{}/embeddings", base_url.trim_end_matches('/')),
            model: model.to_owned(),
            key: Secret::from(key),
            routing: Routing::ZeroRetention,
            key_owner: KeyOwner::Deployment,
            preferred_providers: DEFAULT_PREFERRED_PROVIDERS.map(str::to_owned).to_vec(),
            timeout: DEFAULT_TIMEOUT,
        };
        Self { endpoint, batch: DEFAULT_BATCH, at_once: DEFAULT_AT_ONCE }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Embedded {
    pub(crate) vectors: Vec<Vec<f32>>,
    pub(crate) calls: Vec<Call>,
}

impl Embedded {
    pub(crate) fn tokens(&self) -> u64 {
        self.calls.iter().map(|call| call.input_tokens).sum()
    }

    pub(crate) fn cost_usd(&self) -> f64 {
        self.calls.iter().filter_map(|call| call.cost_usd).sum()
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Embedder {
    provider: Provider,
    embedding: Embedding,
}

impl Embedder {
    pub(crate) fn new(provider: Provider, embedding: Embedding) -> Self {
        Self { provider, embedding }
    }

    pub(crate) fn keyed(&self, keys: &ModelKeys) -> Self {
        Self { embedding: keys.embedding(&self.embedding), ..self.clone() }
    }

    pub(crate) async fn embed(&self, texts: &[String]) -> Result<Embedded, AskError> {
        let failed = AtomicBool::new(false);
        let batches: Vec<_> = texts.chunks(self.embedding.batch.max(1)).map(|batch| self.embed_unless(&failed, batch)).collect();
        let answered: Vec<_> = stream::iter(batches).buffered(self.embedding.at_once.max(1)).filter_map(std::future::ready).collect().await;
        let (vectors, calls): (Vec<_>, Vec<_>) = answered.into_iter().collect::<Result<Vec<_>, _>>()?.into_iter().unzip();
        Ok(Embedded { vectors: vectors.into_iter().flatten().collect(), calls })
    }

    async fn embed_unless(&self, failed: &AtomicBool, batch: &[String]) -> Option<Result<(Vec<Vec<f32>>, Call), AskError>> {
        if failed.load(Ordering::Relaxed) {
            return None;
        }
        Some(self.embed_batch(batch).await.inspect_err(|_| failed.store(true, Ordering::Relaxed)))
    }

    async fn embed_batch(&self, batch: &[String]) -> Result<(Vec<Vec<f32>>, Call), AskError> {
        let endpoint = &self.embedding.endpoint;
        let body = request_body(endpoint, batch);
        let watch = Watch::start(Step::Embed, endpoint, format!("{} texts, {}", batch.len(), fingerprint(batch.concat().as_bytes(), "text")));
        let read = |reply| {
            let (vectors, call) = answered(reply, endpoint, batch.len())?;
            match vectors {
                Ok(vectors) => Ok((vectors, call)),
                Err(error) => {
                    watch.clone().seen(String::new(), Some(call), Some(Failed::from(&error)));
                    Err(error)
                }
            }
        };
        let embedded = self.provider.send(Sent { endpoint, body: &body, shows_images: false }, read).await;
        match embedded {
            Ok((vectors, call)) => {
                let shown = format!("{} vectors of {}", vectors.len(), vectors.first().map_or(0, Vec::len));
                watch.seen(shown, Some(call.clone()), None);
                Ok((vectors, call))
            }
            Err(error) => {
                watch.seen(String::new(), None, Some(Failed::from(&error)));
                Err(error)
            }
        }
    }
}

type Vectors = Result<Vec<Vec<f32>>, AskError>;

fn answered(reply: Value, endpoint: &Endpoint, wanted: usize) -> Result<(Vectors, Call), AskError> {
    let answer: Answer = serde_json::from_value(reply).map_err(|error| AskError::Unreachable(format!("the answer is not an embedding list: {error}")))?;
    let usage = answer.usage.unwrap_or_default();
    let call = Call {
        step: Step::Embed,
        requested_model: endpoint.model.clone(),
        model: answer.model.unwrap_or_else(|| endpoint.model.clone()),
        generation: answer.id,
        input_tokens: usage.total_tokens,
        cached_tokens: 0,
        output_tokens: 0,
        cost_usd: usage.cost,
        own_key: endpoint.key_owner == KeyOwner::Office,
    };
    Ok((vectors_of(answer.data, wanted), call))
}

fn vectors_of(mut items: Vec<Item>, wanted: usize) -> Vectors {
    items.sort_by_key(|item| item.index);
    let vectors: Vec<Vec<f32>> = items.into_iter().map(|item| item.embedding.floats()).collect::<Option<_>>().unwrap_or_default();
    let size = vectors.first().map_or(0, Vec::len);
    if vectors.len() != wanted || size == 0 || vectors.iter().any(|vector| vector.len() != size) {
        return Err(AskError::Unreachable(format!("{wanted} texts were sent, {} usable vectors came back", vectors.len())));
    }
    Ok(vectors)
}

pub(crate) fn request_body(endpoint: &Endpoint, texts: &[String]) -> Value {
    let mut body = json!({ "input": texts, "model": endpoint.model, "encoding_format": "base64", "input_type": "passage", "truncate": "NONE" });
    endpoint.routed(&mut body);
    body
}

#[derive(Debug, Deserialize)]
struct Answer {
    id: Option<String>,
    model: Option<String>,
    #[serde(default)]
    data: Vec<Item>,
    usage: Option<Usage>,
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

#[cfg(test)]
mod index_embedding {
    use super::*;

    #[test]
    fn request_to_openrouter_carries_the_zero_retention_routing() {
        let expected = json!({
            "input": ["Seite eins."], "model": DEFAULT_MODEL, "encoding_format": "base64", "input_type": "passage", "truncate": "NONE",
            "provider": { "zdr": true, "data_collection": "deny", "order": DEFAULT_PREFERRED_PROVIDERS, "allow_fallbacks": true },
        });
        assert_eq!(request_body(&Embedding::openrouter("unused".to_owned()).endpoint, &["Seite eins.".to_owned()]), expected);
    }

    #[test]
    fn request_to_another_host_carries_no_routing() {
        let elsewhere = Embedding::at("http://127.0.0.1:9/v1/", DEFAULT_MODEL, "unused".to_owned());
        assert_eq!(elsewhere.endpoint.url, "http://127.0.0.1:9/v1/embeddings");
        assert_eq!(request_body(&elsewhere.endpoint, &["Seite eins.".to_owned()]).get("provider"), None);
    }

    #[test]
    fn an_answer_with_too_few_vectors_is_asked_again_and_still_says_what_it_cost() {
        let endpoint = Embedding::openrouter("unused".to_owned()).endpoint;
        let one = json!({ "data": [{ "index": 0, "embedding": [0.5, 0.25] }], "usage": { "total_tokens": 7, "cost": 0.1 } });
        let read = answered(one.clone(), &endpoint, 1);
        assert_eq!(read.map(|(vectors, call)| (vectors, call.input_tokens, call.step)), Ok((Ok(vec![vec![0.5, 0.25]]), 7, Step::Embed)));
        let short = answered(one, &endpoint, 2);
        assert!(matches!(short, Ok((Err(AskError::Unreachable(_)), call)) if call.input_tokens == 7 && call.cost_usd == Some(0.1)));
    }
}
