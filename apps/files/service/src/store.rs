use crate::domain::Digest;
use bytes::Bytes;
use futures::{Stream, StreamExt};
use object_store::aws::AmazonS3Builder;
use object_store::buffered::BufWriter;
use object_store::path::Path;
use object_store::{GetOptions, GetRange, ObjectStore, ObjectStoreExt, RetryConfig};
use sha2::{Digest as _, Sha256};
use std::ops::Range;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::AsyncWriteExt;

const PARTS_IN_FLIGHT: usize = 4;
const QUICK_RETRIES: usize = 2;
const GIVE_UP_AFTER: Duration = Duration::from_secs(5);

#[derive(Debug, Clone)]
pub struct Store {
    objects: Arc<dyn ObjectStore>,
}

#[derive(Debug, Clone)]
pub struct Bucket {
    pub endpoint: String,
    pub name: String,
    pub region: String,
    pub access_key: String,
    pub secret_key: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Kept {
    pub size: i64,
    pub sha256: Digest,
}

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("object store: {0}")]
    Objects(#[from] object_store::Error),
    #[error("the upload broke off: {0}")]
    Upload(String),
    #[error("the file is larger than {0} bytes")]
    TooLarge(u64),
}

impl Store {
    pub fn s3(bucket: &Bucket) -> Result<Self, StoreError> {
        let objects = AmazonS3Builder::new()
            .with_endpoint(&bucket.endpoint)
            .with_bucket_name(&bucket.name)
            .with_region(&bucket.region)
            .with_access_key_id(&bucket.access_key)
            .with_secret_access_key(&bucket.secret_key)
            .with_allow_http(bucket.endpoint.starts_with("http://"))
            .with_virtual_hosted_style_request(false)
            .with_retry(RetryConfig { max_retries: QUICK_RETRIES, retry_timeout: GIVE_UP_AFTER, ..RetryConfig::default() })
            .build()?;
        Ok(Self { objects: Arc::new(objects) })
    }

    pub async fn keep<E: std::fmt::Display>(&self, key: &str, mut body: impl Stream<Item = Result<Bytes, E>> + Unpin, limit: u64) -> Result<Kept, StoreError> {
        let mut upload = BufWriter::new(Arc::clone(&self.objects), Path::from(key)).with_max_concurrency(PARTS_IN_FLIGHT);
        let mut hash = Sha256::new();
        let mut size: u64 = 0;
        let broken = loop {
            match body.next().await {
                None => break None,
                Some(Err(broke)) => break Some(StoreError::Upload(broke.to_string())),
                Some(Ok(piece)) => {
                    size += piece.len() as u64;
                    if size > limit {
                        break Some(StoreError::TooLarge(limit));
                    }
                    hash.update(&piece);
                    upload.put(piece).await?;
                }
            }
        };
        if let Some(broken) = broken {
            upload.abort().await?;
            return Err(broken);
        }
        upload.shutdown().await.map_err(|error| object_store::Error::Generic { store: "S3", source: error.into() })?;
        Ok(Kept { size: size as i64, sha256: Digest(hash.finalize().to_vec()) })
    }

    pub async fn bytes(&self, key: &str) -> Result<Bytes, StoreError> {
        Ok(self.objects.get(&Path::from(key)).await?.bytes().await?)
    }

    pub async fn stream(&self, key: &str) -> Result<impl Stream<Item = Result<Bytes, object_store::Error>> + Send + 'static, StoreError> {
        Ok(self.objects.get(&Path::from(key)).await?.into_stream())
    }

    pub async fn part(&self, key: &str, bytes: Range<u64>) -> Result<impl Stream<Item = Result<Bytes, object_store::Error>> + Send + 'static, StoreError> {
        let wanted = GetOptions { range: Some(GetRange::Bounded(bytes)), ..GetOptions::default() };
        Ok(self.objects.get_opts(&Path::from(key), wanted).await?.into_stream())
    }

    pub async fn size(&self, key: &str) -> Result<Option<u64>, StoreError> {
        match self.objects.head(&Path::from(key)).await {
            Ok(found) => Ok(Some(found.size)),
            Err(object_store::Error::NotFound { .. }) => Ok(None),
            Err(other) => Err(other.into()),
        }
    }

    pub async fn put(&self, key: &str, bytes: Vec<u8>) -> Result<(), StoreError> {
        self.objects.put(&Path::from(key), bytes.into()).await?;
        Ok(())
    }

    pub async fn copy(&self, from: &str, to: &str) -> Result<(), StoreError> {
        Ok(self.objects.copy(&Path::from(from), &Path::from(to)).await?)
    }

    pub async fn discard(&self, key: &str) -> Result<(), StoreError> {
        match self.objects.delete(&Path::from(key)).await {
            Ok(()) | Err(object_store::Error::NotFound { .. }) => Ok(()),
            Err(other) => Err(other.into()),
        }
    }
}
