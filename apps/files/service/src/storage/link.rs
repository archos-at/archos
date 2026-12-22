use crate::storage::store::{Bucket, StoreError, at};
use axum::http::Method;
use object_store::aws::{AmazonS3, AmazonS3Builder};
use object_store::signer::{SignedUrlOptions, Signer as _};
use reqwest::Url;
use std::sync::Arc;
use std::time::Duration;

pub(crate) const LONGEST_SECONDS: u32 = 604_800;
const LONGEST_NAME: usize = 255;
const NAMELESS: &str = "download";
const SHOWN_INLINE: [&str; 9] =
    ["application/pdf", "image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp", "image/svg+xml", "image/bmp", "image/tiff"];

#[derive(Debug, Clone)]
pub(crate) struct Signer {
    reached_by_browsers: Arc<AmazonS3>,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Served<'a> {
    pub(crate) key: &'a str,
    pub(crate) name: &'a str,
    pub(crate) inline: bool,
    pub(crate) media: &'a str,
    pub(crate) seconds: u32,
}

impl Signer {
    pub(crate) fn new(bucket: &Bucket, reached_at: &Url) -> Result<Self, StoreError> {
        let reached_by_browsers = AmazonS3Builder::new()
            .with_endpoint(reached_at.as_str().trim_end_matches('/'))
            .with_bucket_name(&bucket.name)
            .with_region(&bucket.region)
            .with_access_key_id(&bucket.access_key)
            .with_secret_access_key(bucket.secret_key.exposed())
            .with_virtual_hosted_style_request(false)
            .build()?;
        Ok(Self { reached_by_browsers: Arc::new(reached_by_browsers) })
    }

    pub(crate) async fn link(&self, served: Served<'_>) -> Result<Url, StoreError> {
        let answered = SignedUrlOptions::default().with_query([
            ("response-content-disposition", disposition(served.inline && shown_inline(served.media), served.name)),
            ("response-content-type", served.media.to_owned()),
        ]);
        let lifetime = Duration::from_secs(u64::from(served.seconds));
        Ok(self.reached_by_browsers.signed_url_opts(Method::GET, &at(served.key)?, lifetime, &answered).await?)
    }
}

fn percent(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.~!".contains(&byte) {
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

pub(crate) fn disposition(inline: bool, name: &str) -> String {
    let plain: String = name.chars().filter(|character| !matches!(character, '\r' | '\n' | '"')).collect();
    let plain: String = plain.trim().chars().take(LONGEST_NAME).collect();
    let plain = if plain.is_empty() { NAMELESS } else { plain.as_str() };
    let ascii: String = plain.chars().map(|character| if (' '..='~').contains(&character) && character != '\\' { character } else { '_' }).collect();
    format!("{}; filename=\"{ascii}\"; filename*=UTF-8''{}", if inline { "inline" } else { "attachment" }, percent(plain))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outside::provider::Secret;
    use std::collections::HashMap;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    fn signer(reached_at: &str) -> Result<Signer, Box<dyn std::error::Error>> {
        let bucket = Bucket {
            endpoint: "http://seaweedfs:8333".to_owned(),
            name: "grid-documents".to_owned(),
            region: "us-east-1".to_owned(),
            access_key: "key".to_owned(),
            secret_key: Secret::from("secret"),
        };
        Ok(Signer::new(&bucket, &Url::parse(reached_at)?)?)
    }

    fn asked(link: &Url) -> HashMap<String, String> {
        link.query_pairs().map(|(name, value)| (name.into_owned(), value.into_owned())).collect()
    }

    #[tokio::test]
    async fn a_link_names_the_browser_endpoint_the_bucket_the_download_and_its_lifetime() -> Outcome {
        let served = Served { key: "org_1/file/a b", name: "Grundriß EG.pdf", inline: true, media: "application/pdf", seconds: 600 };
        let link = signer("http://files.example:8333/s3/")?.link(served).await?;
        assert!(link.as_str().starts_with("http://files.example:8333/s3/grid-documents/org_1/file/a%20b?"), "{link}");
        let asked = asked(&link);
        let named = "inline; filename=\"Grundri_ EG.pdf\"; filename*=UTF-8''Grundri%C3%9F%20EG.pdf";
        assert_eq!(asked.get("response-content-disposition").map(String::as_str), Some(named));
        assert_eq!(asked.get("response-content-type").map(String::as_str), Some("application/pdf"));
        assert_eq!(asked.get("X-Amz-Expires").map(String::as_str), Some("600"));
        assert!(asked.get("X-Amz-Credential").is_some_and(|credential| credential.starts_with("key/")), "{link}");
        assert!(asked.contains_key("X-Amz-Signature"), "{link}");
        Ok(())
    }

    #[tokio::test]
    async fn a_link_reaches_a_key_with_an_umlaut_by_its_very_characters() -> Outcome {
        let served = Served { key: "org/org_1/02 Pläne/Grundriss Ä-B.pdf", name: "Grundriss Ä-B.pdf", inline: true, media: "application/pdf", seconds: 600 };
        let link = signer("http://files.example:8333")?.link(served).await?;
        assert_eq!(link.path(), "/grid-documents/org/org_1/02%20Pl%C3%A4ne/Grundriss%20%C3%84-B.pdf");
        Ok(())
    }

    #[tokio::test]
    async fn a_link_shows_inline_only_what_the_web_app_previews_and_hands_out_the_rest() -> Outcome {
        let served = |media| Served { key: "org_1/file/page", name: "page.html", inline: true, media, seconds: 600 };
        let signer = signer("http://seaweedfs:8333")?;
        let shown = |link: Url| asked(&link).remove("response-content-disposition").unwrap_or_default();
        assert!(shown(signer.link(served("text/html; charset=utf-8")).await?).starts_with("attachment;"));
        assert!(shown(signer.link(served("Image/PNG")).await?).starts_with("inline;"));
        Ok(())
    }

    #[test]
    fn a_download_name_is_written_as_the_web_app_writes_it() {
        assert_eq!(disposition(false, "plan.pdf"), "attachment; filename=\"plan.pdf\"; filename*=UTF-8''plan.pdf");
        assert_eq!(disposition(true, " Über \"uns\"\r\n(1)*.pdf "), "inline; filename=\"_ber uns(1)*.pdf\"; filename*=UTF-8''%C3%9Cber%20uns%281%29%2A.pdf");
        assert_eq!(disposition(false, "a\\b.pdf"), "attachment; filename=\"a_b.pdf\"; filename*=UTF-8''a%5Cb.pdf");
        assert_eq!(disposition(false, " \r\n"), "attachment; filename=\"download\"; filename*=UTF-8''download");
    }
}
