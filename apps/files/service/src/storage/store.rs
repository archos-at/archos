use crate::domain::{Digest, Org};
use crate::outside::provider::Secret;
use bytes::Bytes;
use futures::{Stream, StreamExt};
use object_store::aws::AmazonS3Builder;
use object_store::buffered::BufWriter;
use object_store::client::{HttpClient, HttpConnector, ReqwestConnector};
#[expect(clippy::disallowed_types, reason = "the one place a key becomes a path")]
use object_store::path::Path;
use object_store::{ClientOptions, GetOptions, GetRange, ObjectStore, ObjectStoreExt, RetryConfig};
use sha2::{Digest as _, Sha256};
use std::ops::{Deref, Range};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tracing::warn;

const PARTS_IN_FLIGHT: usize = 4;
const QUICK_RETRIES: usize = 2;
const STALLED_AFTER: Duration = Duration::from_secs(30);
const RESUMED_WITHIN: Duration = Duration::from_secs(30 * 60);
const ROOM_UNIT: u64 = 1 << 20;
const LONGEST_BUCKET_NAME: usize = 63;
const HASH_CHARACTERS: usize = 32;
const LONGEST_TENANT_PREFIX: usize = LONGEST_BUCKET_NAME - HASH_CHARACTERS - 2;
pub(crate) const DEFAULT_TENANT_PREFIX: &str = "grid-org-";
const REACHABLE_PROBE: &str = "reachable";

#[derive(Debug, Clone)]
pub(crate) struct Store {
    objects: Arc<dyn ObjectStore>,
    room: Arc<Semaphore>,
    units: u32,
    bucket: Bucket,
    connections: Connections,
}

#[derive(Debug, Clone)]
struct Connections(HttpClient);

impl HttpConnector for Connections {
    fn connect(&self, _: &ClientOptions) -> object_store::Result<HttpClient> {
        Ok(self.0.clone())
    }
}

#[derive(Debug)]
pub(crate) struct Held {
    bytes: Bytes,
    _room: OwnedSemaphorePermit,
}

impl Deref for Held {
    type Target = Bytes;

    fn deref(&self) -> &Bytes {
        &self.bytes
    }
}

impl AsRef<[u8]> for Held {
    fn as_ref(&self) -> &[u8] {
        &self.bytes
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Bucket {
    pub(crate) endpoint: String,
    pub(crate) name: String,
    pub(crate) region: String,
    pub(crate) access_key: String,
    pub(crate) secret_key: Secret,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TenantBuckets(String);

impl TenantBuckets {
    pub fn prefixed(prefix: &str) -> Option<Self> {
        let allowed = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';
        let named = (2..=LONGEST_TENANT_PREFIX).contains(&prefix.len())
            && prefix.chars().all(allowed)
            && prefix.ends_with('-')
            && !prefix.starts_with('-')
            && !prefix.starts_with("xn--");
        named.then(|| Self(prefix.to_owned()))
    }

    pub fn of(&self, org: &Org) -> String {
        let hash = hex::encode(Sha256::digest(org.as_str().as_bytes()));
        let hash = hash.get(..HASH_CHARACTERS).unwrap_or(&hash);
        let lowered = org.as_str().to_lowercase();
        let slug = lowered.split(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit())).filter(|run| !run.is_empty()).collect::<Vec<_>>().join("-");
        let room = LONGEST_BUCKET_NAME - self.0.len() - 1 - HASH_CHARACTERS;
        let slug = slug.get(..room.min(slug.len())).unwrap_or_default().trim_end_matches('-');
        if slug.is_empty() { format!("{}{hash}", self.0) } else { format!("{}{slug}-{hash}", self.0) }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Kept {
    pub(crate) size: i64,
    pub(crate) sha256: Digest,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum StoreError {
    #[error("object store: {0}")]
    Objects(#[from] object_store::Error),
    #[error("the upload broke off: {0}")]
    Upload(String),
    #[error("the file is larger than {0} bytes")]
    TooLarge(u64),
}

impl StoreError {
    pub(crate) fn is_defect(&self) -> bool {
        matches!(
            self,
            Self::Objects(
                object_store::Error::NotFound { .. }
                    | object_store::Error::InvalidPath { .. }
                    | object_store::Error::PermissionDenied { .. }
                    | object_store::Error::Unauthenticated { .. }
            )
        )
    }
}

impl Store {
    pub(crate) fn s3(bucket: &Bucket, room: u64) -> Result<Self, StoreError> {
        let options = ClientOptions::new().with_allow_http(bucket.endpoint.starts_with("http://")).with_timeout_disabled().with_read_timeout(STALLED_AFTER);
        let connections = Connections(ReqwestConnector::default().connect(&options)?);
        let units = u32::try_from(room.div_ceil(ROOM_UNIT)).unwrap_or(u32::MAX >> 4).clamp(1, u32::MAX >> 4);
        Self::opened(bucket.clone(), connections, Arc::new(Semaphore::new(units as usize)), units)
    }

    pub(crate) fn bucket(&self) -> &str {
        &self.bucket.name
    }

    pub(crate) fn in_bucket(&self, name: &str) -> Result<Self, StoreError> {
        if name == self.bucket.name {
            return Ok(self.clone());
        }
        Self::opened(Bucket { name: name.to_owned(), ..self.bucket.clone() }, self.connections.clone(), Arc::clone(&self.room), self.units)
    }

    fn opened(bucket: Bucket, connections: Connections, room: Arc<Semaphore>, units: u32) -> Result<Self, StoreError> {
        let objects = AmazonS3Builder::new()
            .with_endpoint(&bucket.endpoint)
            .with_bucket_name(&bucket.name)
            .with_region(&bucket.region)
            .with_access_key_id(&bucket.access_key)
            .with_secret_access_key(bucket.secret_key.exposed())
            .with_virtual_hosted_style_request(false)
            .with_allow_http(bucket.endpoint.starts_with("http://"))
            .with_http_connector(connections.clone())
            .with_retry(RetryConfig { max_retries: QUICK_RETRIES, retry_timeout: RESUMED_WITHIN, ..RetryConfig::default() })
            .build()?;
        Ok(Self { objects: Arc::new(objects), room, units, bucket, connections })
    }

    pub(crate) async fn keep<E: std::fmt::Display>(
        &self,
        key: &str,
        mut body: impl Stream<Item = Result<Bytes, E>> + Unpin,
        limit: u64,
    ) -> Result<Kept, StoreError> {
        let mut upload = BufWriter::new(Arc::clone(&self.objects), at(key)?).with_max_concurrency(PARTS_IN_FLIGHT);
        let mut hash = Sha256::new();
        let mut size: u64 = 0;
        let written = async {
            while let Some(piece) = body.next().await {
                let piece = piece.map_err(|broke| StoreError::Upload(broke.to_string()))?;
                size += piece.len() as u64;
                if size > limit {
                    return Err(StoreError::TooLarge(limit));
                }
                hash.update(&piece);
                upload.put(piece).await?;
            }
            Ok(())
        }
        .await;
        if let Err(written) = written {
            if let Err(abort) = upload.abort().await {
                warn!(key, error = %abort, "an upload that broke off could not be aborted; the bucket's lifecycle rule removes its parts");
            }
            return Err(written);
        }
        upload.shutdown().await.map_err(|error| object_store::Error::Generic { store: "S3", source: error.into() })?;
        Ok(Kept { size: i64::try_from(size).map_err(|_| StoreError::TooLarge(limit))?, sha256: Digest(hash.finalize().to_vec()) })
    }

    pub(crate) async fn held(&self, key: &str) -> Result<Held, StoreError> {
        let size = self.objects.head(&at(key)?).await?.size;
        let units = u32::try_from(size.div_ceil(ROOM_UNIT)).unwrap_or(u32::MAX).clamp(1, self.units);
        let room = Arc::clone(&self.room).acquire_many_owned(units).await.map_err(|_| StoreError::Upload("the service is stopping".to_owned()))?;
        Ok(Held { bytes: self.objects.get(&at(key)?).await?.bytes().await?, _room: room })
    }

    pub(crate) async fn stream(&self, key: &str) -> Result<impl Stream<Item = Result<Bytes, object_store::Error>> + Send + 'static, StoreError> {
        Ok(self.objects.get(&at(key)?).await?.into_stream())
    }

    pub(crate) async fn digest(&self, key: &str) -> Result<Digest, StoreError> {
        let mut read = self.stream(key).await?;
        let mut hash = Sha256::new();
        while let Some(piece) = read.next().await {
            hash.update(piece?);
        }
        Ok(Digest(hash.finalize().to_vec()))
    }

    pub(crate) async fn part(
        &self,
        key: &str,
        bytes: Range<u64>,
    ) -> Result<impl Stream<Item = Result<Bytes, object_store::Error>> + Send + 'static, StoreError> {
        let wanted = GetOptions { range: Some(GetRange::Bounded(bytes)), ..GetOptions::default() };
        Ok(self.objects.get_opts(&at(key)?, wanted).await?.into_stream())
    }

    pub(crate) async fn size(&self, key: &str) -> Result<Option<u64>, StoreError> {
        match self.objects.head(&at(key)?).await {
            Ok(found) => Ok(Some(found.size)),
            Err(object_store::Error::NotFound { .. }) => Ok(None),
            Err(other) => Err(other.into()),
        }
    }

    pub(crate) async fn put(&self, key: &str, bytes: Bytes) -> Result<(), StoreError> {
        self.objects.put(&at(key)?, bytes.into()).await?;
        Ok(())
    }

    pub(crate) async fn copy(&self, from: &str, to: &str) -> Result<(), StoreError> {
        Ok(self.objects.copy(&at(from)?, &at(to)?).await?)
    }

    pub(crate) async fn reachable(&self) -> Result<(), StoreError> {
        match self.objects.head(&at(REACHABLE_PROBE)?).await {
            Ok(_) | Err(object_store::Error::NotFound { .. }) => Ok(()),
            Err(other) => Err(other.into()),
        }
    }

    pub(crate) async fn discard(&self, key: &str) -> Result<(), StoreError> {
        match self.objects.delete(&at(key)?).await {
            Ok(()) | Err(object_store::Error::NotFound { .. }) => Ok(()),
            Err(other) => Err(other.into()),
        }
    }
}

#[expect(clippy::disallowed_types, reason = "the one place a key becomes a path")]
pub(crate) fn at(key: &str) -> Result<Path, StoreError> {
    Path::parse(key).map_err(|bad| StoreError::Objects(bad.into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_reaches_the_object_named_by_its_very_characters() -> Result<(), StoreError> {
        let key = "org/org_1/project/p/02 Pläne/doc/d/Grundriss Ä-B.pdf";
        assert_eq!(at(key)?.as_ref(), key);
        assert!(at("org/../x").is_err());
        Ok(())
    }
    use axum::Router;
    use axum::body::Body;
    use axum::extract::State;
    use axum::http::{HeaderMap, Method, StatusCode, Uri, header};
    use axum::response::Response;
    use axum::routing::{any, get};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::net::TcpListener;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    const LONGER_THAN_A_REQUEST_MAY_TAKE: Duration = Duration::from_secs(31);
    const PIECES: usize = 31;
    const PIECE: usize = 1024;
    const MIB: usize = 1 << 20;
    const FETCHED_SOON: Duration = Duration::from_millis(300);

    #[derive(Clone, Default)]
    struct Stored {
        asked: Arc<AtomicUsize>,
        cut_after: Option<usize>,
        size: usize,
    }

    fn whole(size: usize) -> Vec<u8> {
        (0..size).map(|at| (at % 251) as u8).collect()
    }

    async fn object(State(stored): State<Stored>, method: Method, headers: HeaderMap) -> Response {
        let all = whole(stored.size);
        let base = Response::builder()
            .header(header::ETAG, "\"stored\"")
            .header(header::LAST_MODIFIED, "Tue, 01 Dec 2026 00:00:00 GMT")
            .header(header::CONTENT_LENGTH, all.len());
        if method == Method::HEAD {
            return base.body(Body::empty()).unwrap_or_default();
        }
        stored.asked.fetch_add(1, Ordering::SeqCst);
        let ranged = headers.get(header::RANGE).and_then(|range| range.to_str().ok()).and_then(|range| range.strip_prefix("bytes="));
        if let Some((from, to)) = ranged.and_then(|range| range.split_once('-')) {
            let (from, to): (usize, usize) = (from.parse().unwrap_or(0), to.parse().unwrap_or(all.len() - 1).min(all.len() - 1));
            let part = all.get(from..=to).unwrap_or_default().to_vec();
            return Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::ETAG, "\"stored\"")
                .header(header::LAST_MODIFIED, "Tue, 01 Dec 2026 00:00:00 GMT")
                .header(header::CONTENT_LENGTH, part.len())
                .header(header::CONTENT_RANGE, format!("bytes {from}-{to}/{}", all.len()))
                .body(Body::from(part))
                .unwrap_or_default();
        }
        let Some(cut_after) = stored.cut_after else { return base.body(Body::from(all)).unwrap_or_default() };
        let pause = LONGER_THAN_A_REQUEST_MAY_TAKE / PIECES as u32;
        let pieces: Vec<Vec<u8>> = all.chunks(PIECE).map(<[u8]>::to_vec).collect();
        let trickled = futures::stream::iter(pieces.into_iter().enumerate()).then(move |(at, piece)| async move {
            tokio::time::sleep(pause).await;
            if at == cut_after { Err(std::io::Error::other("the connection broke")) } else { Ok(Bytes::from(piece)) }
        });
        base.body(Body::from_stream(trickled)).unwrap_or_default()
    }

    async fn a_store(stored: Stored, room: u64) -> Result<Store, Box<dyn std::error::Error>> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let endpoint = format!("http://{}", listener.local_addr()?);
        let routes = Router::new().route("/bucket/{*key}", get(object).head(object)).with_state(stored);
        tokio::spawn(async move { axum::serve(listener, routes).await });
        let bucket =
            Bucket { endpoint, name: "bucket".to_owned(), region: "us-east-1".to_owned(), access_key: "key".to_owned(), secret_key: Secret::from("secret") };
        Ok(Store::s3(&bucket, room)?)
    }

    #[test]
    fn an_office_s_bucket_is_named_as_the_web_app_named_it() -> Outcome {
        let buckets = TenantBuckets::prefixed(DEFAULT_TENANT_PREFIX).ok_or("the default prefix is a bucket prefix")?;
        for (org, bucket) in [
            ("org_01H8XYZABCDEF", "grid-org-org-01h8xyzabcdef-795cb936469f4dd1b453acfff15ff81e"),
            ("___", "grid-org-bda251550bf0478f4172a8aeb291d654"),
            ("Org_A-very_long_organisation_name_that_goes_on", "grid-org-org-a-very-long-organ-3ed69735b22d0a72e00d55386a57aec0"),
        ] {
            assert_eq!(buckets.of(&Org::parse(org)?), bucket);
        }
        for prefix in ["", "Grid-", "grid", "-grid-", "xn--grid-", "a-very-long-prefix-of-thirty-chars-"] {
            assert_eq!(TenantBuckets::prefixed(prefix), None, "{prefix}");
        }
        Ok(())
    }

    #[derive(Clone, Default)]
    struct Uploads {
        aborted: Arc<AtomicUsize>,
    }

    async fn refusing_parts(State(uploads): State<Uploads>, method: Method, uri: Uri) -> Response {
        let query = uri.query().unwrap_or_default();
        let answer = match method {
            Method::POST if query.contains("uploads") => Response::builder().body(Body::from(
                "<InitiateMultipartUploadResult><Bucket>bucket</Bucket><Key>large</Key><UploadId>upload-1</UploadId></InitiateMultipartUploadResult>",
            )),
            Method::DELETE if query.contains("uploadId=upload-1") => {
                uploads.aborted.fetch_add(1, Ordering::SeqCst);
                Response::builder().status(StatusCode::NO_CONTENT).body(Body::empty())
            }
            _ => Response::builder().status(StatusCode::FORBIDDEN).body(Body::empty()),
        };
        answer.unwrap_or_default()
    }

    #[tokio::test]
    async fn an_upload_whose_parts_the_store_refuses_is_aborted() -> Outcome {
        let uploads = Uploads::default();
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let endpoint = format!("http://{}", listener.local_addr()?);
        let routes = Router::new().route("/bucket/{*key}", any(refusing_parts)).with_state(uploads.clone());
        tokio::spawn(async move { axum::serve(listener, routes).await });
        let bucket =
            Bucket { endpoint, name: "bucket".to_owned(), region: "us-east-1".to_owned(), access_key: "key".to_owned(), secret_key: Secret::from("secret") };
        let store = Store::s3(&bucket, 1 << 30)?;
        let pieces = futures::stream::iter((0..80).map(|_| Ok::<_, std::io::Error>(Bytes::from(vec![0; MIB]))));
        assert!(store.keep("large", pieces, 1 << 30).await.is_err());
        assert_eq!(uploads.aborted.load(Ordering::SeqCst), 1, "the parts already sent do not stay behind");
        Ok(())
    }

    #[tokio::test]
    async fn a_store_that_answers_is_reachable_and_one_that_fails_is_not() -> Outcome {
        let store = a_store(Stored::default(), 1 << 20).await?;
        assert!(store.reachable().await.is_ok(), "a probe of a key nobody wrote is answered");
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let endpoint = format!("http://{}", listener.local_addr()?);
        let failing = Router::new().route("/bucket/{*key}", any(|| async { StatusCode::FORBIDDEN }));
        tokio::spawn(async move { axum::serve(listener, failing).await });
        let bucket =
            Bucket { endpoint, name: "bucket".to_owned(), region: "us-east-1".to_owned(), access_key: "key".to_owned(), secret_key: Secret::from("secret") };
        assert!(Store::s3(&bucket, 1 << 20)?.reachable().await.is_err());
        Ok(())
    }

    #[tokio::test]
    async fn a_file_that_streams_slowly_is_read_to_its_end_and_resumed_where_it_broke_off() -> Outcome {
        let stored = Stored { cut_after: Some(PIECES - 2), size: PIECES * PIECE, ..Stored::default() };
        let store = a_store(stored.clone(), 1 << 30).await?;
        let read = store.held("plan.pdf").await?;
        assert_eq!(read.as_ref(), whole(PIECES * PIECE).as_slice());
        assert_eq!(stored.asked.load(Ordering::SeqCst), 2, "the second request asks only for what is missing");
        Ok(())
    }

    #[tokio::test]
    async fn a_file_is_fetched_only_once_there_is_room_to_hold_it() -> Outcome {
        let stored = Stored { size: 3 * MIB, ..Stored::default() };
        let store = a_store(stored.clone(), 5 * MIB as u64).await?;
        let first = store.held("first.pdf").await?;
        let waiting = tokio::spawn({
            let store = store.clone();
            async move { store.held("second.pdf").await.map(|held| held.len()) }
        });
        tokio::time::sleep(FETCHED_SOON).await;
        assert_eq!(stored.asked.load(Ordering::SeqCst), 1, "the second file is not fetched while the first fills the room");
        drop(first);
        assert_eq!(waiting.await??, 3 * MIB);
        assert_eq!(stored.asked.load(Ordering::SeqCst), 2);
        Ok(())
    }

    #[tokio::test]
    async fn a_file_larger_than_the_room_is_held_alone() -> Outcome {
        let stored = Stored { size: 3 * MIB, ..Stored::default() };
        let store = a_store(stored, MIB as u64).await?;
        assert_eq!(store.held("large.pdf").await?.len(), 3 * MIB);
        Ok(())
    }
}
