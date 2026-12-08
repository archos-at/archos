use crate::provider::Secret;
use crate::store::Bucket;
use hmac::{Hmac, KeyInit, Mac};
use reqwest::Url;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use time::OffsetDateTime;

pub const LONGEST_SECONDS: u32 = 604_800;
const LONGEST_NAME: usize = 255;
const NAMELESS: &str = "download";
const ALGORITHM: &str = "AWS4-HMAC-SHA256";
const SHOWN_INLINE: [&str; 9] =
    ["application/pdf", "image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp", "image/svg+xml", "image/bmp", "image/tiff"];

#[derive(Debug, Clone)]
pub struct Signer {
    scheme: String,
    host: String,
    base: String,
    bucket: String,
    region: String,
    access_key: String,
    secret_key: Secret,
}

#[derive(Debug, Clone, Copy)]
pub struct Served<'a> {
    pub key: &'a str,
    pub name: &'a str,
    pub inline: bool,
    pub media: &'a str,
    pub seconds: u32,
}

impl Signer {
    pub fn new(bucket: &Bucket, reached_at: &Url) -> Self {
        let host = reached_at.host_str().unwrap_or_default();
        Self {
            scheme: reached_at.scheme().to_owned(),
            host: reached_at.port().map_or_else(|| host.to_owned(), |port| format!("{host}:{port}")),
            base: reached_at.path().trim_end_matches('/').to_owned(),
            bucket: bucket.name.clone(),
            region: bucket.region.clone(),
            access_key: bucket.access_key.clone(),
            secret_key: Secret(bucket.secret_key.clone()),
        }
    }

    pub fn link(&self, served: Served<'_>, now: OffsetDateTime) -> String {
        let path = format!("{}/{}/{}", self.base, percent(&self.bucket, ""), percent(served.key, "/"));
        let answered = [
            ("response-content-disposition", disposition(served.inline && shown_inline(served.media), served.name)),
            ("response-content-type", served.media.to_owned()),
        ];
        format!("{}://{}{path}?{}", self.scheme, self.host, self.signed(&self.host, &path, &answered, served.seconds, now))
    }

    fn signed(&self, host: &str, path: &str, answered: &[(&str, String)], seconds: u32, now: OffsetDateTime) -> String {
        let day = format!("{:04}{:02}{:02}", now.year(), u8::from(now.month()), now.day());
        let moment = format!("{day}T{:02}{:02}{:02}Z", now.hour(), now.minute(), now.second());
        let scope = format!("{day}/{}/s3/aws4_request", self.region);
        let mut asked: BTreeMap<String, String> = answered.iter().map(|(name, value)| (percent(name, ""), percent(value, ""))).collect();
        asked.insert("X-Amz-Algorithm".to_owned(), ALGORITHM.to_owned());
        asked.insert("X-Amz-Credential".to_owned(), percent(&format!("{}/{scope}", self.access_key), ""));
        asked.insert("X-Amz-Date".to_owned(), moment.clone());
        asked.insert("X-Amz-Expires".to_owned(), seconds.to_string());
        asked.insert("X-Amz-SignedHeaders".to_owned(), "host".to_owned());
        let query = asked.iter().map(|(name, value)| format!("{name}={value}")).collect::<Vec<_>>().join("&");
        let request = format!("GET\n{path}\n{query}\nhost:{host}\n\nhost\nUNSIGNED-PAYLOAD");
        let to_sign = format!("{ALGORITHM}\n{moment}\n{scope}\n{}", hex::encode(Sha256::digest(request.as_bytes())));
        let first = format!("AWS4{}", self.secret_key.0).into_bytes();
        let key = [day.as_str(), self.region.as_str(), "s3", "aws4_request"].iter().fold(first, |key, part| keyed(&key, part));
        format!("{query}&X-Amz-Signature={}", hex::encode(keyed(&key, &to_sign)))
    }
}

fn keyed(key: &[u8], text: &str) -> Vec<u8> {
    let hashed = Hmac::<Sha256>::new_from_slice(key).map(|mut hash| {
        hash.update(text.as_bytes());
        hash.finalize().into_bytes().to_vec()
    });
    hashed.unwrap_or_default()
}

pub fn percent(text: &str, kept: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.~".contains(&byte) || kept.as_bytes().contains(&byte) {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn shown_inline(media: &str) -> bool {
    let plain = media.split(';').next().unwrap_or_default().trim().to_ascii_lowercase();
    SHOWN_INLINE.contains(&plain.as_str())
}

pub fn disposition(inline: bool, name: &str) -> String {
    let plain: String = name.chars().filter(|character| !matches!(character, '\r' | '\n' | '"')).collect();
    let plain: String = plain.trim().chars().take(LONGEST_NAME).collect();
    let plain = if plain.is_empty() { NAMELESS } else { plain.as_str() };
    let ascii: String = plain.chars().map(|character| if (' '..='~').contains(&character) && character != '\\' { character } else { '_' }).collect();
    format!("{}; filename=\"{ascii}\"; filename*=UTF-8''{}", if inline { "inline" } else { "attachment" }, percent(plain, "!"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(unix: i64) -> OffsetDateTime {
        OffsetDateTime::from_unix_timestamp(unix).unwrap_or(OffsetDateTime::UNIX_EPOCH)
    }

    fn signer(access_key: &str, secret_key: &str) -> Signer {
        Signer {
            scheme: "http".to_owned(),
            host: "seaweedfs:8333".to_owned(),
            base: String::new(),
            bucket: "grid-documents".to_owned(),
            region: "us-east-1".to_owned(),
            access_key: access_key.to_owned(),
            secret_key: Secret(secret_key.to_owned()),
        }
    }

    #[test]
    fn a_link_carries_the_signature_the_object_store_documents_for_it() {
        let documented = signer("AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY");
        let query = documented.signed("examplebucket.s3.amazonaws.com", "/test.txt", &[], 86_400, at(1_369_353_600));
        let expected = "X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request\
            &X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host\
            &X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404";
        assert_eq!(query, expected);
    }

    #[test]
    fn a_link_names_the_browser_endpoint_the_bucket_the_download_and_its_lifetime() {
        let served = Served { key: "org_1/file/a b", name: "Grundriß EG.pdf", inline: true, media: "application/pdf", seconds: 600 };
        let link = signer("key", "secret").link(served, at(1_796_725_805));
        assert!(link.starts_with("http://seaweedfs:8333/grid-documents/org_1/file/a%20b?X-Amz-Algorithm=AWS4-HMAC-SHA256&"), "{link}");
        assert!(link.contains("&X-Amz-Date=20261208T103005Z&X-Amz-Expires=600&X-Amz-SignedHeaders=host&"), "{link}");
        let named = "&response-content-disposition=inline%3B%20filename%3D%22Grundri_%20EG.pdf%22%3B%20filename%2A%3DUTF-8%27%27Grundri%25C3%259F%2520EG.pdf";
        assert!(link.contains(named), "{link}");
        assert!(link.contains("&response-content-type=application%2Fpdf&X-Amz-Signature="), "{link}");
    }

    #[test]
    fn a_link_shows_inline_only_what_the_web_app_previews_and_hands_out_the_rest() {
        let served = |media| Served { key: "org_1/file/page", name: "page.html", inline: true, media, seconds: 600 };
        let link = signer("key", "secret").link(served("text/html; charset=utf-8"), at(1_796_725_805));
        assert!(link.contains("&response-content-disposition=attachment%3B"), "{link}");
        let link = signer("key", "secret").link(served("Image/PNG"), at(1_796_725_805));
        assert!(link.contains("&response-content-disposition=inline%3B"), "{link}");
    }

    #[test]
    fn a_download_name_is_written_as_the_web_app_writes_it() {
        assert_eq!(disposition(false, "plan.pdf"), "attachment; filename=\"plan.pdf\"; filename*=UTF-8''plan.pdf");
        assert_eq!(disposition(true, " Über \"uns\"\r\n(1)*.pdf "), "inline; filename=\"_ber uns(1)*.pdf\"; filename*=UTF-8''%C3%9Cber%20uns%281%29%2A.pdf");
        assert_eq!(disposition(false, "a\\b.pdf"), "attachment; filename=\"a_b.pdf\"; filename*=UTF-8''a%5Cb.pdf");
        assert_eq!(disposition(false, " \r\n"), "attachment; filename=\"download\"; filename*=UTF-8''download");
    }
}
