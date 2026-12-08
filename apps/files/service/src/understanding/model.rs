use crate::embedding::{DEFAULT_PREFERRED_PROVIDERS, Secret};
use crate::spend::{self, Paid};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use reqwest::header::RETRY_AFTER;
use reqwest::{Client, Url};
use schemars::JsonSchema;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
use time::OffsetDateTime;
use tracing::info;

pub const DEFAULT_BASE_URL: &str = "https://openrouter.ai/api/v1";
pub const DEFAULT_DECISIONS_URL: &str = "https://openrouter.ai/api/alpha/decisions";
pub const DEFAULT_DECISION_MODEL: &str = "liquid/d1.3-ultra";
pub const DEFAULT_READING_MODEL: &str = "openai/gpt-6-luna";
const DECISION_TIMEOUT: Duration = Duration::from_secs(20);
const VISION_TIMEOUT: Duration = Duration::from_secs(180);
const TEXT_TIMEOUT: Duration = Duration::from_secs(90);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const OPENROUTER_HOST: &str = "openrouter.ai";
const IMAGE_CONSENT_HEADER: &str = "TypeSafe-Danger-Zone-Images";
const TRIES: u32 = 3;
const FIRST_PAUSE: Duration = Duration::from_secs(1);
const LONGEST_PAUSE: Duration = Duration::from_secs(30);
const SHOWN_REFUSAL_CHARS: usize = 300;
const CUT_OFF: &str = "length";
const FILTERED: &str = "content_filter";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Step {
    Look,
    Transcribe,
    Describe,
    Understand,
    Permit,
    Relate,
}

impl Step {
    pub fn role(self) -> &'static str {
        match self {
            Self::Look => "look",
            Self::Transcribe => "transcribe",
            Self::Describe => "describe",
            Self::Understand => "understand",
            Self::Permit => "permit",
            Self::Relate => "relate",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Routing {
    ZeroRetention,
    ZeroRetentionPinned,
    Unrestricted,
}

#[derive(Debug, Clone)]
pub struct Endpoint {
    pub url: String,
    pub model: String,
    pub key: Secret,
    pub routing: Routing,
    pub own_key: bool,
    pub preferred_providers: Vec<String>,
    pub timeout: Duration,
}

#[derive(Debug, Clone)]
pub struct Models {
    pub decides: bool,
    pub decision: Endpoint,
    pub transcription: Endpoint,
    pub vision: Endpoint,
    pub text: Endpoint,
}

impl Models {
    pub fn openrouter(key: &str) -> Self {
        let endpoint = |url: String, model: &str, routing, timeout| Endpoint {
            url,
            model: model.to_owned(),
            key: Secret(key.to_owned()),
            routing,
            own_key: false,
            preferred_providers: DEFAULT_PREFERRED_PROVIDERS.map(str::to_owned).to_vec(),
            timeout,
        };
        let chat = format!("{DEFAULT_BASE_URL}/chat/completions");
        Self {
            decides: true,
            decision: endpoint(DEFAULT_DECISIONS_URL.to_owned(), DEFAULT_DECISION_MODEL, Routing::ZeroRetention, DECISION_TIMEOUT),
            transcription: endpoint(chat.clone(), DEFAULT_READING_MODEL, Routing::ZeroRetentionPinned, VISION_TIMEOUT),
            vision: endpoint(chat.clone(), DEFAULT_READING_MODEL, Routing::ZeroRetentionPinned, VISION_TIMEOUT),
            text: endpoint(chat, DEFAULT_READING_MODEL, Routing::ZeroRetention, TEXT_TIMEOUT),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Call {
    pub step: Step,
    pub requested_model: String,
    pub model: String,
    pub generation: Option<String>,
    pub input_tokens: u64,
    pub cached_tokens: u64,
    pub output_tokens: u64,
    pub cost_usd: Option<f64>,
    pub own_key: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Observation {
    pub step: Step,
    pub requested_model: String,
    pub input: String,
    pub output: String,
    pub call: Option<Call>,
    pub error: Option<String>,
    #[serde(with = "time::serde::rfc3339")]
    pub asked: OffsetDateTime,
    pub millis: u64,
}

impl Observation {
    pub fn without_text(mut self) -> Self {
        self.input = fingerprint(self.input.as_bytes(), "text");
        self.output = fingerprint(self.output.as_bytes(), "text");
        self
    }
}

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum Unusable {
    #[error("it was cut off at the output limit, twice")]
    CutOff,
    #[error("the provider's content filter withheld it")]
    Filtered,
    #[error("it is empty")]
    Empty,
    #[error("it is not of the asked shape: {0}")]
    NotTheShape(String),
}

fn not_the_shape(error: &serde_json::Error) -> Unusable {
    let said = error.to_string();
    let mut named = String::new();
    let mut letters = said.chars();
    while let Some(letter) = letters.next() {
        if letter != '"' {
            named.push(letter);
            continue;
        }
        let mut escaped = false;
        let quoted = letters.by_ref().take_while(|inner| {
            let ends = *inner == '"' && !escaped;
            escaped = *inner == '\\' && !escaped;
            !ends
        });
        named.push_str(&format!("<{} characters>", quoted.count()));
    }
    Unusable::NotTheShape(named)
}

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum AskError {
    #[error("the model provider is busy or limits the rate: {0}")]
    Busy(String),
    #[error("the model provider refuses for payment reasons: {0}")]
    RefusedPayment(String),
    #[error("the model provider rejected the request for good ({status}): {message}")]
    Rejected { status: u16, message: String },
    #[error("the model provider could not be reached: {0}")]
    Unreachable(String),
    #[error("the model answered, and the answer cannot be used: {0}")]
    Unusable(Unusable),
}

impl AskError {
    pub fn worth_asking_again_later(&self) -> bool {
        matches!(self, Self::Busy(_) | Self::RefusedPayment(_) | Self::Unreachable(_))
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Asked<T> {
    pub outcome: Result<T, AskError>,
    pub observed: Vec<Observation>,
}

impl<T> Asked<T> {
    pub fn then<U>(self, turn: impl FnOnce(T) -> Result<U, Unusable>) -> Asked<U> {
        let Self { outcome, mut observed } = self;
        let outcome = outcome.and_then(|answer| turn(answer).map_err(AskError::Unusable));
        if let (Err(error), Some(last)) = (&outcome, observed.last_mut()) {
            last.error.get_or_insert_with(|| error.to_string());
        }
        Asked { outcome, observed }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Part {
    Text(String),
    Jpeg(Vec<u8>),
}

impl Part {
    fn on_the_wire(&self) -> Value {
        match self {
            Self::Text(text) => json!({ "type": "text", "text": text }),
            Self::Jpeg(bytes) => json!({ "type": "image_url", "image_url": { "url": format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)) } }),
        }
    }

    fn observed(&self) -> String {
        match self {
            Self::Text(text) => text.clone(),
            Self::Jpeg(bytes) => fingerprint(bytes, "image"),
        }
    }
}

fn fingerprint(bytes: &[u8], what: &str) -> String {
    let digest = hex::encode(Sha256::digest(bytes));
    format!("[{what}, {} bytes, sha256:{}]", bytes.len(), digest.chars().take(8).collect::<String>())
}

#[derive(Debug, Clone)]
pub struct Ask<'a> {
    pub step: Step,
    pub endpoint: &'a Endpoint,
    pub instructions: &'a str,
    pub parts: Vec<Part>,
    pub max_tokens: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Decided(Map<String, Value>);

impl Decided {
    pub fn likelihood(&self, question: &str) -> Option<f64> {
        self.0.get(question)?.get("noul")?.as_f64().filter(|share| (0.0..=1.0).contains(share))
    }

    pub fn chosen<T: DeserializeOwned>(&self, question: &str, at_least: f64) -> Option<T> {
        let answer = self.0.get(question)?;
        let choice = answer.get("choice")?.as_str()?;
        let share = answer.get("probabilities")?.get(choice)?.as_f64()?;
        if share < at_least {
            return None;
        }
        serde_json::from_value(Value::String(choice.to_owned())).ok()
    }
}

pub fn choice(instructions: &str, criteria: &[(&str, &str)]) -> Value {
    let criteria: Map<String, Value> = criteria.iter().map(|(key, meaning)| ((*key).to_owned(), json!(meaning))).collect();
    json!({ "type": "choice", "instructions": instructions, "criteria": criteria })
}

pub fn yes_or_no(instructions: &str, yes: &str, no: &str) -> Value {
    json!({ "type": "noul", "instructions": instructions, "criteria": { "true": yes, "false": no } })
}

pub fn shape_of<T: JsonSchema>() -> Value {
    let mut schema = serde_json::to_value(schemars::schema_for!(T)).unwrap_or(Value::Null);
    strict(&mut schema);
    schema
}

fn strict(schema: &mut Value) {
    let Value::Object(fields) = schema else { return };
    for unknown_to_providers in ["$schema", "title", "format", "minimum", "maximum"] {
        fields.remove(unknown_to_providers);
    }
    let mut every = None;
    if let Some(Value::Object(properties)) = fields.get_mut("properties") {
        every = Some(properties.keys().map(|name| json!(name)).collect::<Vec<_>>());
        properties.values_mut().for_each(strict);
    }
    if let Some(every) = every {
        fields.insert("required".to_owned(), Value::Array(every));
        fields.insert("additionalProperties".to_owned(), Value::Bool(false));
    }
    if let Some(Value::Object(named)) = fields.get_mut("$defs") {
        named.values_mut().for_each(strict);
    }
    if let Some(items) = fields.get_mut("items") {
        strict(items);
    }
    if let Some(Value::Array(options)) = fields.get_mut("anyOf") {
        options.iter_mut().for_each(strict);
    }
}

#[derive(Debug, Clone)]
pub struct Asker {
    http: Client,
    pub first_pause: Duration,
}

impl Asker {
    pub fn new() -> Result<Self, AskError> {
        let http = Client::builder().connect_timeout(CONNECT_TIMEOUT).build();
        let http = http.map_err(|error| AskError::Rejected { status: 0, message: format!("no HTTP client could be built: {error}") })?;
        Ok(Self { http, first_pause: FIRST_PAUSE })
    }

    pub async fn decide(&self, step: Step, endpoint: &Endpoint, state: &[Part], questions: &Value) -> Asked<Decided> {
        let mut body = json!({ "model": endpoint.model, "state": state.iter().map(Part::on_the_wire).collect::<Vec<_>>(), "questions": questions });
        if on_openrouter(endpoint) {
            route(&mut body, endpoint);
        }
        let shown = state.iter().any(|part| matches!(part, Part::Jpeg(_)));
        let input =
            format!("{} | {}", questions.as_object().map_or(String::new(), |asked| asked.keys().cloned().collect::<Vec<_>>().join(", ")), observed(state));
        let (asked, started) = (OffsetDateTime::now_utc(), Instant::now());
        let sent = self.send(endpoint, &body, shown).await;
        let mut observation = Observation {
            step,
            requested_model: endpoint.model.clone(),
            input,
            output: String::new(),
            call: None,
            error: None,
            asked,
            millis: millis_since(started),
        };
        let outcome = sent.and_then(|reply| {
            let answer: Decision = serde_json::from_value(reply).map_err(|error| AskError::Unusable(not_the_shape(&error)))?;
            let usage = answer.usage.unwrap_or_default();
            observation.output = Value::Object(answer.answers.clone()).to_string();
            observation.call = Some(Call {
                step,
                requested_model: endpoint.model.clone(),
                model: answer.model.unwrap_or_else(|| endpoint.model.clone()),
                generation: answer.id,
                input_tokens: usage.input_tokens,
                cached_tokens: 0,
                output_tokens: usage.output_tokens,
                cost_usd: usage.cost,
                own_key: endpoint.own_key,
            });
            Ok(Decided(answer.answers))
        });
        observation.error = outcome.as_ref().err().map(ToString::to_string);
        Asked { outcome, observed: vec![noted(observation)] }
    }

    pub async fn answer<T: DeserializeOwned + JsonSchema>(&self, ask: Ask<'_>, shape: &str) -> Asked<T> {
        let format = json!({ "type": "json_schema", "json_schema": { "name": shape, "strict": true, "schema": shape_of::<T>() } });
        self.complete(ask, Some(format)).await.then(|text| {
            let first = serde_json::Deserializer::from_str(unfenced(&text)).into_iter::<T>().next();
            first.ok_or(Unusable::Empty)?.map_err(|error| not_the_shape(&error))
        })
    }

    pub async fn write(&self, ask: Ask<'_>) -> Asked<String> {
        self.complete(ask, None).await
    }

    async fn complete(&self, ask: Ask<'_>, format: Option<Value>) -> Asked<String> {
        let mut observed_calls = Vec::new();
        let mut limit = ask.max_tokens;
        for last_round in [false, true] {
            let (asked, started) = (OffsetDateTime::now_utc(), Instant::now());
            let sent = self.send(ask.endpoint, &chat_body(&ask, limit, format.as_ref()), false).await;
            let input = format!("{}\n\n{}", ask.instructions, observed(&ask.parts));
            let mut observation = Observation {
                step: ask.step,
                requested_model: ask.endpoint.model.clone(),
                input,
                output: String::new(),
                call: None,
                error: None,
                asked,
                millis: millis_since(started),
            };
            let read = sent.and_then(|reply| serde_json::from_value::<Chat>(reply).map_err(|error| AskError::Unusable(not_the_shape(&error))));
            let chat = match read {
                Ok(chat) => chat,
                Err(error) => {
                    observation.error = Some(error.to_string());
                    observed_calls.push(noted(observation));
                    return Asked { outcome: Err(error), observed: observed_calls };
                }
            };
            let usage = chat.usage.unwrap_or_default();
            let said = chat.choices.into_iter().next();
            let ended = said.as_ref().and_then(|choice| choice.finish_reason.clone()).unwrap_or_default();
            let text = said.and_then(|choice| choice.message.content).unwrap_or_default();
            observation.output = text.clone();
            observation.call = Some(Call {
                step: ask.step,
                requested_model: ask.endpoint.model.clone(),
                model: chat.model.unwrap_or_else(|| ask.endpoint.model.clone()),
                generation: chat.id,
                input_tokens: usage.prompt_tokens,
                cached_tokens: usage.prompt_tokens_details.map_or(0, |details| details.cached_tokens),
                output_tokens: usage.completion_tokens,
                cost_usd: usage.cost,
                own_key: ask.endpoint.own_key,
            });
            let unusable = match ended.as_str() {
                CUT_OFF if !last_round => {
                    observation.error = Some("cut off at the output limit; asked once more with twice the limit".to_owned());
                    observed_calls.push(noted(observation));
                    limit = limit.saturating_mul(2);
                    continue;
                }
                CUT_OFF => Some(Unusable::CutOff),
                FILTERED => Some(Unusable::Filtered),
                _ if text.trim().is_empty() => Some(Unusable::Empty),
                _ => None,
            };
            observation.error = unusable.as_ref().map(ToString::to_string);
            observed_calls.push(noted(observation));
            return Asked { outcome: unusable.map_or(Ok(text), |unusable| Err(AskError::Unusable(unusable))), observed: observed_calls };
        }
        Asked { outcome: Err(AskError::Unusable(Unusable::CutOff)), observed: observed_calls }
    }

    async fn send(&self, endpoint: &Endpoint, body: &Value, shows_images: bool) -> Result<Value, AskError> {
        let mut pause = self.first_pause;
        for attempt in 1..=TRIES {
            match self.send_once(endpoint, body, shows_images).await {
                Err(Refused { error: AskError::Busy(_) | AskError::Unreachable(_), wait }) if attempt < TRIES => {
                    tokio::time::sleep(wait.unwrap_or(pause).min(LONGEST_PAUSE)).await;
                    pause *= 2;
                }
                Err(refused) => return Err(refused.error),
                Ok(reply) => return Ok(reply),
            }
        }
        Err(AskError::Unreachable("no attempt was made".to_owned()))
    }

    async fn send_once(&self, endpoint: &Endpoint, body: &Value, shows_images: bool) -> Result<Value, Refused> {
        let mut request = self.http.post(&endpoint.url).timeout(endpoint.timeout).bearer_auth(&endpoint.key.0).json(body);
        if shows_images {
            request = request.header(IMAGE_CONSENT_HEADER, "true");
        }
        let response = request.send().await.map_err(|error| Refused::now(AskError::Unreachable(error.without_url().to_string())))?;
        let status = response.status().as_u16();
        let wait = response.headers().get(RETRY_AFTER).and_then(|value| value.to_str().ok()?.parse().ok()).map(Duration::from_secs_f64);
        let text = response.text().await.map_err(|error| Refused::now(AskError::Unreachable(error.without_url().to_string())))?;
        let reply: Value = match serde_json::from_str(&text) {
            Ok(reply) => reply,
            Err(_) if status >= 400 => return Err(Refused { error: refusal(status, shown(&text, endpoint)), wait }),
            Err(error) => return Err(Refused::now(AskError::Unreachable(format!("the reply is not JSON: {error}")))),
        };
        if let Some(problem) = reply.get("error") {
            let code = problem.get("code").and_then(Value::as_u64).and_then(|code| u16::try_from(code).ok()).filter(|code| *code >= 400);
            let said = problem.get("message").and_then(Value::as_str).map_or_else(|| problem.to_string(), str::to_owned);
            let message =
                problem.pointer("/metadata/raw").map_or(said.clone(), |raw| format!("{said}: {}", raw.as_str().map_or_else(|| raw.to_string(), str::to_owned)));
            return Err(Refused { error: refusal(code.unwrap_or(status), shown(&message, endpoint)), wait });
        }
        if status >= 400 {
            return Err(Refused { error: refusal(status, shown(&text, endpoint)), wait });
        }
        Ok(reply)
    }
}

fn noted(observation: Observation) -> Observation {
    let call = observation.call.as_ref();
    if let Some(call) = call {
        spend::note(Paid {
            role: call.step.role(),
            requested: &call.requested_model,
            model: &call.model,
            generation: call.generation.as_deref(),
            input_tokens: call.input_tokens,
            cached_tokens: call.cached_tokens,
            output_tokens: call.output_tokens,
            cost_usd: call.cost_usd,
            own_key: call.own_key,
        });
    }
    info!(
        step = ?observation.step,
        model = call.map_or(observation.requested_model.as_str(), |call| call.model.as_str()),
        generation = call.and_then(|call| call.generation.as_deref()),
        input_tokens = call.map_or(0, |call| call.input_tokens),
        output_tokens = call.map_or(0, |call| call.output_tokens),
        cost_usd = call.and_then(|call| call.cost_usd),
        millis = observation.millis,
        error = observation.error.as_deref(),
        "model request"
    );
    observation
}

fn observed(parts: &[Part]) -> String {
    parts.iter().map(Part::observed).collect::<Vec<_>>().join("\n")
}

fn millis_since(started: Instant) -> u64 {
    u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX)
}

fn unfenced(text: &str) -> &str {
    let text = text.trim();
    text.strip_prefix("```json").or_else(|| text.strip_prefix("```")).and_then(|rest| rest.strip_suffix("```")).map_or(text, str::trim)
}

pub fn chat_body(ask: &Ask<'_>, max_tokens: u32, format: Option<&Value>) -> Value {
    let mut body = json!({
        "model": ask.endpoint.model,
        "messages": [
            { "role": "system", "content": ask.instructions },
            { "role": "user", "content": ask.parts.iter().map(Part::on_the_wire).collect::<Vec<_>>() },
        ],
        "max_tokens": max_tokens,
        "temperature": 0,
    });
    if let (Some(format), Some(fields)) = (format, body.as_object_mut()) {
        fields.insert("response_format".to_owned(), format.clone());
    }
    if on_openrouter(ask.endpoint) {
        route(&mut body, ask.endpoint);
        if let Some(fields) = body.as_object_mut() {
            fields.insert("reasoning".to_owned(), json!({ "effort": "none" }));
        }
    }
    body
}

fn on_openrouter(endpoint: &Endpoint) -> bool {
    let host = Url::parse(&endpoint.url).ok().and_then(|url| url.host_str().map(str::to_owned)).unwrap_or_default();
    host == OPENROUTER_HOST || host.ends_with(&format!(".{OPENROUTER_HOST}"))
}

fn route(body: &mut Value, endpoint: &Endpoint) {
    let Some(fields) = body.as_object_mut() else { return };
    let preferred = &endpoint.preferred_providers;
    let provider = match endpoint.routing {
        Routing::Unrestricted => return,
        Routing::ZeroRetention => json!({ "zdr": true, "data_collection": "deny", "order": preferred, "allow_fallbacks": true }),
        Routing::ZeroRetentionPinned => json!({ "zdr": true, "data_collection": "deny", "only": preferred, "allow_fallbacks": false }),
    };
    fields.insert("provider".to_owned(), provider);
}

fn refusal(status: u16, message: String) -> AskError {
    match status {
        402 => AskError::RefusedPayment(message),
        408 | 429 | 500..=599 => AskError::Busy(message),
        _ => AskError::Rejected { status, message },
    }
}

fn shown(text: &str, endpoint: &Endpoint) -> String {
    let key = endpoint.key.0.as_str();
    let hidden = if key.is_empty() { text.to_owned() } else { text.replace(key, "[key]") };
    hidden.chars().take(SHOWN_REFUSAL_CHARS).collect()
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

#[derive(Debug, Deserialize)]
struct Decision {
    id: Option<String>,
    model: Option<String>,
    answers: Map<String, Value>,
    usage: Option<DecisionUsage>,
}

#[derive(Debug, Default, Deserialize)]
struct DecisionUsage {
    #[serde(default)]
    input_tokens: u64,
    #[serde(default)]
    output_tokens: u64,
    cost: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct Chat {
    id: Option<String>,
    model: Option<String>,
    #[serde(default)]
    choices: Vec<Choice>,
    usage: Option<ChatUsage>,
}

#[derive(Debug, Deserialize)]
struct Choice {
    finish_reason: Option<String>,
    message: Message,
}

#[derive(Debug, Deserialize)]
struct Message {
    content: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct ChatUsage {
    #[serde(default)]
    prompt_tokens: u64,
    #[serde(default)]
    completion_tokens: u64,
    cost: Option<f64>,
    prompt_tokens_details: Option<PromptDetails>,
}

#[derive(Debug, Deserialize)]
struct PromptDetails {
    #[serde(default)]
    cached_tokens: u64,
}

#[cfg(test)]
mod understand_model {
    use super::*;

    #[derive(Debug, Deserialize, JsonSchema)]
    struct Sample {
        name: String,
        parts: Vec<Inner>,
        note: Option<String>,
    }

    #[derive(Debug, Deserialize, JsonSchema)]
    struct Inner {
        page: u32,
    }

    #[test]
    fn a_shape_requires_every_field_and_allows_no_other() {
        let shape = shape_of::<Sample>();
        let fits: Option<Sample> = serde_json::from_value(json!({ "name": "a", "parts": [{ "page": 2 }], "note": null })).ok();
        assert_eq!(fits.map(|sample| (sample.name, sample.parts.iter().map(|part| part.page).sum::<u32>(), sample.note)), Some(("a".to_owned(), 2, None)));
        assert_eq!(shape.get("required"), Some(&json!(["name", "note", "parts"])));
        assert_eq!(shape.get("additionalProperties"), Some(&json!(false)));
        let inner = shape.pointer("/$defs/Inner").cloned().unwrap_or_default();
        assert_eq!(inner.get("required"), Some(&json!(["page"])));
        assert_eq!(inner.pointer("/properties/page"), Some(&json!({ "type": "integer" })));
        #[derive(Debug, Deserialize, JsonSchema)]
        struct Titled {
            title: Option<String>,
        }
        assert_eq!(shape_of::<Titled>().pointer("/properties/title/type"), Some(&json!(["string", "null"])));
        assert_eq!(serde_json::from_value::<Titled>(json!({ "title": "Plan" })).ok().and_then(|titled| titled.title), Some("Plan".to_owned()));
    }

    fn body_for(url: &str, routing: Routing) -> Value {
        let endpoint = Endpoint { url: url.to_owned(), routing, ..Models::openrouter("unused").text };
        let ask = Ask { step: Step::Understand, endpoint: &endpoint, instructions: "Read.", parts: vec![Part::Text("Seite eins.".to_owned())], max_tokens: 50 };
        chat_body(&ask, 50, None)
    }

    #[test]
    fn requests_to_openrouter_carry_the_data_rule_of_their_kind() {
        let open = body_for(DEFAULT_BASE_URL, Routing::ZeroRetention);
        assert_eq!(open.pointer("/provider/zdr"), Some(&json!(true)));
        assert_eq!(open.pointer("/provider/allow_fallbacks"), Some(&json!(true)));
        let pinned = body_for(DEFAULT_BASE_URL, Routing::ZeroRetentionPinned);
        assert_eq!(pinned.pointer("/provider/only"), Some(&json!(DEFAULT_PREFERRED_PROVIDERS)));
        assert_eq!(pinned.pointer("/provider/allow_fallbacks"), Some(&json!(false)));
        assert_eq!(body_for(DEFAULT_BASE_URL, Routing::Unrestricted).get("provider"), None);
        assert_eq!(body_for("http://127.0.0.1:9/v1", Routing::ZeroRetention).get("provider"), None);
    }

    #[test]
    fn an_observation_never_holds_image_bytes_and_can_drop_its_text() {
        let shown = Part::Jpeg(vec![7; 2000]).observed();
        assert!(shown.starts_with("[image, 2000 bytes, sha256:"), "{shown}");
        let licensed = Observation {
            step: Step::Understand,
            requested_model: "m".to_owned(),
            input: "Geheimer Text".to_owned(),
            output: "Antwort".to_owned(),
            call: None,
            error: None,
            asked: OffsetDateTime::UNIX_EPOCH,
            millis: 1,
        };
        let licensed = licensed.without_text();
        assert!(!licensed.input.contains("Geheim") && licensed.input.starts_with("[text, 13 bytes"), "{}", licensed.input);
    }

    #[test]
    fn an_answer_of_the_wrong_shape_is_named_without_the_words_it_holds() {
        let wrong = serde_json::from_str::<u32>(r#""Die Trennwand \"F90\" zum Treppenraum""#).map_err(|error| not_the_shape(&error));
        assert_eq!(wrong, Err(Unusable::NotTheShape("invalid type: string <37 characters>, expected u32 at line 1 column 39".to_owned())));
    }

    #[test]
    fn outcomes_follow_the_status() {
        assert!(matches!(refusal(429, String::new()), AskError::Busy(_)));
        assert!(matches!(refusal(503, String::new()), AskError::Busy(_)));
        assert!(matches!(refusal(402, String::new()), AskError::RefusedPayment(_)));
        assert!(matches!(refusal(400, String::new()), AskError::Rejected { status: 400, .. }));
        assert!(refusal(402, String::new()).worth_asking_again_later());
        assert!(!refusal(400, String::new()).worth_asking_again_later());
        assert!(!AskError::Unusable(Unusable::Empty).worth_asking_again_later());
    }

    #[test]
    fn a_provider_that_repeats_the_key_in_its_refusal_is_quoted_without_it() {
        let endpoint = Endpoint { key: Secret("sk-office-secret".to_owned()), ..Models::openrouter("unused").text };
        let said = shown("Incorrect API key provided: sk-office-secret. You can find your key at ...", &endpoint);
        assert_eq!(said, "Incorrect API key provided: [key]. You can find your key at ...");
    }
}
