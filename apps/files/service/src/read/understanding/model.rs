use crate::outside::provider::{
    AskError, Call, DEFAULT_BASE_URL, DEFAULT_PREFERRED_PROVIDERS, Endpoint, Failed, KeyOwner, Observation, Provider, Routing, Secret, Sent, Step, Unusable,
    Watch, fingerprint,
};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use schemars::generate::SchemaSettings;
use schemars::transform::{Transform, transform_subschemas};
use schemars::{JsonSchema, Schema};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};
use std::time::Duration;

pub(crate) const DEFAULT_DECISIONS_URL: &str = "https://openrouter.ai/api/alpha/decisions";
pub(crate) const DEFAULT_DECISION_MODEL: &str = "liquid/d1.3-ultra";
pub(crate) const DEFAULT_READING_MODEL: &str = "openai/gpt-6-luna";
const DECISION_TIMEOUT: Duration = Duration::from_secs(20);
const VISION_TIMEOUT: Duration = Duration::from_secs(180);
const TEXT_TIMEOUT: Duration = Duration::from_secs(90);
const CUT_OFF: &str = "length";
const FILTERED: &str = "content_filter";

#[derive(Debug, Clone)]
pub(crate) struct Models {
    pub(crate) decides: bool,
    pub(crate) decision: Endpoint,
    pub(crate) transcription: Endpoint,
    pub(crate) vision: Endpoint,
    pub(crate) text: Endpoint,
}

impl Models {
    pub(crate) fn openrouter(key: &str) -> Self {
        let endpoint = |url: String, model: &str, routing, timeout| Endpoint {
            url,
            model: model.to_owned(),
            key: Secret::from(key),
            routing,
            key_owner: KeyOwner::Deployment,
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

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Asked<T> {
    pub(crate) outcome: Result<T, AskError>,
    pub(crate) observed: Vec<Observation>,
}

impl<T> Asked<T> {
    pub(crate) fn then<U>(self, turn: impl FnOnce(T) -> Result<U, Unusable>) -> Asked<U> {
        let Self { outcome, mut observed } = self;
        let outcome = outcome.and_then(|answer| turn(answer).map_err(AskError::Unusable));
        if let (Err(error), Some(last)) = (&outcome, observed.last_mut()) {
            last.error.get_or_insert_with(|| Failed::from(error));
        }
        Asked { outcome, observed }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Part {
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

#[derive(Debug, Clone)]
pub(crate) struct Ask<'a> {
    pub(crate) step: Step,
    pub(crate) endpoint: &'a Endpoint,
    pub(crate) instructions: &'a str,
    pub(crate) parts: Vec<Part>,
    pub(crate) max_tokens: u32,
}

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(test, derive(Deserialize))]
pub(crate) struct Decided(Map<String, Value>);

impl Decided {
    pub(crate) fn likelihood(&self, question: &str) -> Option<f64> {
        self.0.get(question)?.get("noul")?.as_f64().filter(|share| (0.0..=1.0).contains(share))
    }

    pub(crate) fn chosen<T: DeserializeOwned>(&self, question: &str, at_least: f64) -> Option<T> {
        let answer = self.0.get(question)?;
        let choice = answer.get("choice")?.as_str()?;
        let share = answer.get("probabilities")?.get(choice)?.as_f64()?;
        if share < at_least {
            return None;
        }
        serde_json::from_value(Value::String(choice.to_owned())).ok()
    }
}

pub(crate) fn choice(instructions: &str, criteria: &[(&str, &str)]) -> Value {
    let criteria: Map<String, Value> = criteria.iter().map(|(key, meaning)| ((*key).to_owned(), json!(meaning))).collect();
    json!({ "type": "choice", "instructions": instructions, "criteria": criteria })
}

pub(crate) fn yes_or_no(instructions: &str, yes: &str, no: &str) -> Value {
    json!({ "type": "noul", "instructions": instructions, "criteria": { "true": yes, "false": no } })
}

pub(crate) fn shape_of<T: JsonSchema>() -> Value {
    let shape = SchemaSettings::draft2020_12().with_transform(Strict).into_generator().into_root_schema_for::<T>();
    serde_json::to_value(shape).unwrap_or(Value::Null)
}

#[derive(Debug, Clone, Copy)]
struct Strict;

impl Transform for Strict {
    fn transform(&mut self, schema: &mut Schema) {
        transform_subschemas(self, schema);
        let Some(fields) = schema.as_object_mut() else { return };
        for unknown_to_providers in ["$schema", "title", "format", "minimum", "maximum"] {
            fields.remove(unknown_to_providers);
        }
        let Some(Value::Object(properties)) = fields.get("properties") else { return };
        let every = properties.keys().map(|name| json!(name)).collect();
        fields.insert("required".to_owned(), Value::Array(every));
        fields.insert("additionalProperties".to_owned(), Value::Bool(false));
    }
}

impl Provider {
    pub(crate) async fn decide(&self, step: Step, endpoint: &Endpoint, state: &[Part], questions: &Value) -> Asked<Decided> {
        let mut body = json!({ "model": endpoint.model, "state": state.iter().map(Part::on_the_wire).collect::<Vec<_>>(), "questions": questions });
        endpoint.routed(&mut body);
        let shows_images = state.iter().any(|part| matches!(part, Part::Jpeg(_)));
        let asked = questions.as_object().map_or(String::new(), |asked| asked.keys().cloned().collect::<Vec<_>>().join(", "));
        let watch = Watch::start(step, endpoint, format!("{asked} | {}", observed(state)));
        let decided = self.send(Sent { endpoint, body: &body, shows_images }, Ok).await.and_then(|reply| {
            let answer: Decision = serde_json::from_value(reply).map_err(|error| AskError::Unusable(not_the_shape(&error)))?;
            let usage = answer.usage.unwrap_or_default();
            let call = Call {
                step,
                requested_model: endpoint.model.clone(),
                model: answer.model.unwrap_or_else(|| endpoint.model.clone()),
                generation: answer.id,
                input_tokens: usage.input_tokens,
                cached_tokens: 0,
                output_tokens: usage.output_tokens,
                cost_usd: usage.cost,
                own_key: endpoint.key_owner == KeyOwner::Office,
            };
            Ok((Decided(answer.answers), call))
        });
        match decided {
            Ok((decided, call)) => Asked { observed: vec![watch.seen(Value::Object(decided.0.clone()).to_string(), Some(call), None)], outcome: Ok(decided) },
            Err(error) => Asked { observed: vec![watch.seen(String::new(), None, Some(Failed::from(&error)))], outcome: Err(error) },
        }
    }

    pub(crate) async fn answer<T: DeserializeOwned + JsonSchema>(&self, ask: Ask<'_>, shape: &str) -> Asked<T> {
        let format = json!({ "type": "json_schema", "json_schema": { "name": shape, "strict": true, "schema": shape_of::<T>() } });
        self.complete(ask, Some(format), |text| {
            let first = serde_json::Deserializer::from_str(unfenced(text)).into_iter::<T>().next();
            first.ok_or(Unusable::Empty)?.map_err(|error| not_the_shape(&error))
        })
        .await
    }

    pub(crate) async fn write(&self, ask: Ask<'_>) -> Asked<String> {
        self.complete(ask, None, |text| Ok(text.to_owned())).await
    }

    async fn complete<T>(&self, ask: Ask<'_>, format: Option<Value>, read: impl Fn(&str) -> Result<T, Unusable>) -> Asked<T> {
        let mut observed_calls = Vec::new();
        let mut limit = ask.max_tokens;
        for last_round in [false, true] {
            let watch = Watch::start(ask.step, ask.endpoint, format!("{}\n\n{}", ask.instructions, observed(&ask.parts)));
            let body = chat_body(&ask, limit, format.as_ref());
            let sent = self.send(Sent { endpoint: ask.endpoint, body: &body, shows_images: false }, Ok).await;
            let chat = match sent.and_then(|reply| serde_json::from_value::<Chat>(reply).map_err(|error| AskError::Unusable(not_the_shape(&error)))) {
                Ok(chat) => chat,
                Err(error) => {
                    observed_calls.push(watch.seen(String::new(), None, Some(Failed::from(&error))));
                    return Asked { outcome: Err(error), observed: observed_calls };
                }
            };
            let usage = chat.usage.unwrap_or_default();
            let said = chat.choices.into_iter().next();
            let ended = said.as_ref().and_then(|choice| choice.finish_reason.clone()).unwrap_or_default();
            let text = said.and_then(|choice| choice.message.content).unwrap_or_default();
            let call = Call {
                step: ask.step,
                requested_model: ask.endpoint.model.clone(),
                model: chat.model.unwrap_or_else(|| ask.endpoint.model.clone()),
                generation: chat.id,
                input_tokens: usage.prompt_tokens,
                cached_tokens: usage.prompt_tokens_details.map_or(0, |details| details.cached_tokens),
                output_tokens: usage.completion_tokens,
                cost_usd: usage.cost,
                own_key: ask.endpoint.key_owner == KeyOwner::Office,
            };
            let outcome = match ended.as_str() {
                CUT_OFF if !last_round => {
                    observed_calls.push(watch.seen(text, Some(call), Some(Failed::asked_again())));
                    limit = limit.saturating_mul(2);
                    continue;
                }
                CUT_OFF => Err(Unusable::CutOff),
                FILTERED => Err(Unusable::Filtered),
                _ if text.trim().is_empty() => Err(Unusable::Empty),
                _ => read(&text),
            };
            let outcome = outcome.map_err(AskError::Unusable);
            observed_calls.push(watch.seen(text, Some(call), outcome.as_ref().err().map(Failed::from)));
            return Asked { outcome, observed: observed_calls };
        }
        Asked { outcome: Err(AskError::Unusable(Unusable::CutOff)), observed: observed_calls }
    }
}

fn observed(parts: &[Part]) -> String {
    parts.iter().map(Part::observed).collect::<Vec<_>>().join("\n")
}

fn unfenced(text: &str) -> &str {
    let text = text.trim();
    text.strip_prefix("```json").or_else(|| text.strip_prefix("```")).and_then(|rest| rest.strip_suffix("```")).map_or(text, str::trim)
}

pub(crate) fn chat_body(ask: &Ask<'_>, max_tokens: u32, format: Option<&Value>) -> Value {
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
    if ask.endpoint.routed(&mut body)
        && let Some(fields) = body.as_object_mut()
    {
        fields.insert("reasoning".to_owned(), json!({ "effort": "none" }));
    }
    body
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

    #[derive(Debug, Deserialize, JsonSchema)]
    #[allow(dead_code)]
    enum Mark {
        Line { length: f64, label: Option<String> },
        Point { x: f64, y: f64 },
    }

    #[derive(Debug, Deserialize, JsonSchema)]
    #[allow(dead_code)]
    struct Marked {
        marks: Vec<Mark>,
        pair: (Inner, Mark),
        by_name: std::collections::BTreeMap<String, Mark>,
    }

    fn objects(schema: &Value, found: &mut Vec<Value>) {
        match schema {
            Value::Object(fields) => {
                if fields.contains_key("properties") {
                    found.push(schema.clone());
                }
                fields.values().for_each(|value| objects(value, found));
            }
            Value::Array(values) => values.iter().for_each(|value| objects(value, found)),
            _ => {}
        }
    }

    #[test]
    fn every_object_of_a_shape_requires_every_field_and_allows_no_other_wherever_it_is_nested() {
        let mut found = Vec::new();
        objects(&shape_of::<Marked>(), &mut found);
        assert!(found.len() >= 5, "{found:?}");
        for object in found {
            let every: Vec<Value> =
                object.get("properties").and_then(Value::as_object).map(|properties| properties.keys().map(|name| json!(name)).collect()).unwrap_or_default();
            assert_eq!(object.get("required"), Some(&Value::Array(every)), "{object}");
            assert_eq!(object.get("additionalProperties"), Some(&json!(false)), "{object}");
        }
    }

    fn body_for(url: &str, routing: Routing) -> Value {
        let endpoint = Endpoint { url: url.to_owned(), routing, ..Models::openrouter("unused").text };
        let ask = Ask { step: Step::Understand, endpoint: &endpoint, instructions: "Read.", parts: vec![Part::Text("Seite eins.".to_owned())], max_tokens: 50 };
        chat_body(&ask, 50, None)
    }

    #[test]
    fn a_chat_request_to_openrouter_carries_the_data_rule_and_asks_for_no_reasoning() {
        let open = body_for(DEFAULT_BASE_URL, Routing::ZeroRetention);
        assert_eq!(open.pointer("/provider/zdr"), Some(&json!(true)));
        assert_eq!(open.get("reasoning"), Some(&json!({ "effort": "none" })));
        let unrestricted = body_for(DEFAULT_BASE_URL, Routing::Unrestricted);
        assert_eq!((unrestricted.get("provider"), unrestricted.get("reasoning")), (None, Some(&json!({ "effort": "none" }))));
        let elsewhere = body_for("http://127.0.0.1:9/v1", Routing::ZeroRetention);
        assert_eq!((elsewhere.get("provider"), elsewhere.get("reasoning")), (None, None));
    }

    #[test]
    fn an_observation_never_holds_image_bytes_and_can_drop_its_text() {
        let shown = Part::Jpeg(vec![7; 2000]).observed();
        assert!(shown.starts_with("[image, 2000 bytes, sha256:"), "{shown}");
        let licensed = Observation {
            step: Step::Understand,
            requested_model: "m".to_owned(),
            placed: crate::outside::provider::placed(DEFAULT_BASE_URL),
            input: "Geheimer Text".to_owned(),
            output: "Antwort".to_owned(),
            call: None,
            error: None,
            asked: time::OffsetDateTime::UNIX_EPOCH,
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
}
