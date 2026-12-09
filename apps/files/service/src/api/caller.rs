use super::refusal::Refusal;
use super::{App, TOKEN};
use crate::domain::Org;
use crate::outside::provider::Secret;
use axum::extract::{FromRequestParts, MatchedPath};
use axum::http::request::Parts;
use std::sync::Arc;
use tracing::Span;

const ORGANISATION: &str = "x-organization-id";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Who {
    Web,
    Agent,
}

impl Who {
    const fn name(self) -> &'static str {
        match self {
            Self::Web => "web",
            Self::Agent => "agent",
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

#[derive(Debug)]
pub(super) struct Caller {
    pub(super) org: Org,
    pub(super) who: Who,
}

impl FromRequestParts<Arc<App>> for Caller {
    type Rejection = Refusal;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Refusal> {
        let header = |name: &str| parts.headers.get(name).and_then(|value| value.to_str().ok());
        let shown = header(TOKEN).ok_or(Refusal::NotAllowed)?;
        let same = |token: &Secret| token.is(shown.as_bytes());
        let who = match (same(&app.callers.web), same(&app.callers.agent)) {
            (true, _) => Who::Web,
            (false, true) => Who::Agent,
            (false, false) => return Err(Refusal::NotAllowed),
        };
        let route = parts.extensions.get::<MatchedPath>().map(MatchedPath::as_str);
        if who == Who::Agent && !AGENT_MAY.iter().any(|&(method, path)| method == parts.method.as_str() && Some(path) == route) {
            return Err(Refusal::NotThisCaller);
        }
        let org = Org::parse(header(ORGANISATION).ok_or(Refusal::NoOrganisation)?)?;
        Span::current().record("caller", who.name()).record("org", org.as_str());
        Ok(Self { org, who })
    }
}
