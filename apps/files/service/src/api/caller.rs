use super::refusal::Refusal;
use super::{App, TOKEN};
use crate::domain::Org;
use crate::outside::provider::Secret;
use axum::extract::{FromRequestParts, MatchedPath};
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use jsonwebtoken::{Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use std::sync::Arc;
use tracing::{Span, info};

const ORGANISATION: &str = "x-organization-id";
const AUDIENCE: &str = "files";
const BEARER: &str = "Bearer ";
const ED25519_PUBLIC_KEY_BYTES: usize = 32;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Who {
    Web,
    Agent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Actor {
    Web,
    Agent,
    Maintenance,
}

impl Actor {
    const fn name(self) -> &'static str {
        match self {
            Self::Web => "web",
            Self::Agent => "agent",
            Self::Maintenance => "maintenance",
        }
    }

    const fn who(self) -> Who {
        match self {
            Self::Agent => Who::Agent,
            Self::Web | Self::Maintenance => Who::Web,
        }
    }
}

const AGENT_MAY: [(&str, &str); 10] = [
    ("GET", "/v1/files/{id}"),
    ("PUT", "/v1/files/{id}"),
    ("DELETE", "/v1/files/{id}"),
    ("GET", "/v1/files/{id}/bytes"),
    ("GET", "/v1/files/{id}/pages"),
    ("GET", "/v1/files/{id}/pages/{number}/picture"),
    ("GET", "/v1/files/{id}/pages/{number}/words"),
    ("PUT", "/v1/documents/{id}"),
    ("GET", "/v1/documents/{id}"),
    ("DELETE", "/v1/documents/{id}"),
];

#[derive(Debug, Deserialize)]
struct Claims {
    org: String,
    actor: Actor,
}

#[derive(Debug, Clone)]
pub struct CallerKey {
    key: DecodingKey,
    validation: Validation,
}

impl CallerKey {
    #[must_use]
    pub fn from_public(x: &str) -> Option<Self> {
        if URL_SAFE_NO_PAD.decode(x).ok()?.len() != ED25519_PUBLIC_KEY_BYTES {
            return None;
        }
        let key = DecodingKey::from_ed_components(x).ok()?;
        let mut validation = Validation::new(Algorithm::EdDSA);
        validation.set_audience(&[AUDIENCE]);
        validation.set_required_spec_claims(&["exp", "aud"]);
        Some(Self { key, validation })
    }

    fn verified(&self, token: &str) -> Option<Claims> {
        jsonwebtoken::decode::<Claims>(token, &self.key, &self.validation).ok().map(|data| data.claims)
    }
}

#[derive(Debug)]
pub(super) struct Caller {
    pub(super) org: Org,
    pub(super) who: Who,
}

impl FromRequestParts<Arc<App>> for Caller {
    type Rejection = Refusal;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Refusal> {
        let header = |name: &str| parts.headers.get(name).and_then(|value| value.to_str().ok());
        let (actor, org) = match header(AUTHORIZATION.as_str()).and_then(|value| value.strip_prefix(BEARER)) {
            Some(token) => {
                let claims = app.callers.key.verified(token).ok_or(Refusal::NotAllowed)?;
                (claims.actor, Org::parse(&claims.org)?)
            }
            None => {
                let shown = header(TOKEN).ok_or(Refusal::NotAllowed)?;
                let same = |token: &Secret| token.is(shown.as_bytes());
                let actor = match (same(&app.callers.web), same(&app.callers.agent)) {
                    (true, _) => Actor::Web,
                    (false, true) => Actor::Agent,
                    (false, false) => return Err(Refusal::NotAllowed),
                };
                info!(
                    caller = actor.name(),
                    "a caller proved itself the retiring way, by x-internal-token and x-organization-id, which ends after this release"
                );
                (actor, Org::parse(header(ORGANISATION).ok_or(Refusal::NoOrganisation)?)?)
            }
        };
        let who = actor.who();
        let route = parts.extensions.get::<MatchedPath>().map(MatchedPath::as_str);
        if who == Who::Agent && !AGENT_MAY.iter().any(|&(method, path)| method == parts.method.as_str() && Some(path) == route) {
            return Err(Refusal::NotThisCaller);
        }
        Span::current().record("caller", actor.name()).record("org", org.as_str());
        Ok(Self { org, who })
    }
}

#[cfg(test)]
mod tests {
    use super::{Actor, CallerKey};
    use jsonwebtoken::{Algorithm, EncodingKey, Header, encode, get_current_timestamp};
    use serde_json::json;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    const PUBLIC: &str = "eN10VJNuB7A0sy31YF8tC5RPaH-sVVxiNDSdqTlChW0";
    const PRIVATE: &str = "302e020100300506032b657004220420ca831b16d5d83e39e7879a933253742af8ae49b7086ee86eb36636e94b1548f3";
    const STRANGER: &str = "302e020100300506032b657004220420681052377eb4fd332e67a8dc9c7c9778607f8c9c399c430f8157410790a58cfa";

    fn signed(by: &str, claims: &serde_json::Value) -> Result<String, Box<dyn std::error::Error>> {
        Ok(encode(&Header::new(Algorithm::EdDSA), claims, &EncodingKey::from_ed_der(&hex::decode(by)?))?)
    }

    fn claims(aud: &str, actor: &str, exp: u64) -> serde_json::Value {
        json!({ "aud": aud, "org": "org_1", "actor": actor, "exp": exp })
    }

    #[test]
    fn a_token_the_bff_signed_for_the_file_service_names_its_office_and_actor() -> Outcome {
        let key = CallerKey::from_public(PUBLIC).ok_or("the public key is refused")?;
        let later = get_current_timestamp() + 300;
        for (said, actor) in [("web", Actor::Web), ("agent", Actor::Agent), ("maintenance", Actor::Maintenance)] {
            let verified = key.verified(&signed(PRIVATE, &claims("files", said, later))?).ok_or("a good token is refused")?;
            assert_eq!((verified.org.as_str(), verified.actor), ("org_1", actor));
        }
        Ok(())
    }

    #[test]
    fn a_token_expired_for_another_audience_by_another_key_or_naming_no_known_actor_is_refused() -> Outcome {
        let key = CallerKey::from_public(PUBLIC).ok_or("the public key is refused")?;
        let later = get_current_timestamp() + 300;
        let refused = [
            signed(PRIVATE, &claims("files", "agent", get_current_timestamp() - 3600))?,
            signed(PRIVATE, &claims("bff", "agent", later))?,
            signed(STRANGER, &claims("files", "agent", later))?,
            signed(PRIVATE, &claims("files", "admin", later))?,
            signed(PRIVATE, &json!({ "aud": "files", "org": "org_1", "actor": "web" }))?,
            "not.a.token".to_owned(),
        ];
        for token in refused {
            assert!(key.verified(&token).is_none(), "{token} was accepted");
        }
        Ok(())
    }

    #[test]
    fn only_the_32_bytes_of_a_public_ed25519_key_are_a_caller_key() {
        assert!(CallerKey::from_public(PUBLIC).is_some());
        for wrong in ["", "not base64!", "eN10VJNu", "MC4CAQAwBQYDK2VwBCIEIMqDGxbV2D4554eakzJTdCr4rkm3CG7obrNmNulLFUjz"] {
            assert!(CallerKey::from_public(wrong).is_none(), "{wrong} was taken");
        }
    }
}
