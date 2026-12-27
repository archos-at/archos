use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode, get_current_timestamp};
use serde_json::json;
use std::error::Error;

pub mod bulk;
pub mod pdf;
pub mod provider;
pub mod resident;
pub mod today;
pub mod trace_store;

pub const CALLER_KEY: &str = "IUiFeuMQrCW3VIXOnxOMoqHo6sksi-0F04kCNLhAnwE";
const SIGNING_KEY: &str = "MC4CAQAwBQYDK2VwBCIEIEhvwr5ggytrutlZNh+va/OOlMaooDinOXzjRjPNw2Xr";
const SIGNED_FOR_SECONDS: u64 = 24 * 60 * 60;

pub fn caller_token(org: &str, actor: &str) -> String {
    signed(org, actor).unwrap_or_else(|refused| format!("no token was signed: {refused}"))
}

fn signed(org: &str, actor: &str) -> Result<String, Box<dyn Error>> {
    let claims = json!({ "aud": "files", "org": org, "actor": actor, "exp": get_current_timestamp() + SIGNED_FOR_SECONDS });
    let key = EncodingKey::from_ed_der(&STANDARD.decode(SIGNING_KEY)?);
    Ok(encode(&Header::new(Algorithm::EdDSA), &claims, &key)?)
}
