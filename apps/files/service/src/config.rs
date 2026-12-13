use crate::api::{CallerKeys, Callers};
use crate::domain::Claims;
use crate::observe::Sink;
use crate::outside::embedding::{DEFAULT_MODEL, Embedding};
use crate::outside::index::Servers;
use crate::outside::provider::{AtOnce, DEFAULT_BASE_URL, DEFAULT_CALLS_AT_ONCE, DEFAULT_CALLS_PER_KEY, Secret};
use crate::outside::reach::{self, Reach};
use crate::read::understanding::PAGES_AT_ONCE;
use crate::read::understanding::model::Models;
use crate::storage::store::{Bucket, DEFAULT_TENANT_PREFIX, TenantBuckets};
use reqwest::Url;
use std::net::SocketAddr;
use std::time::Duration;
use strum::VariantNames;

const DEFAULT_LISTEN: &str = "0.0.0.0:8700";
const DEFAULT_REGION: &str = "us-east-1";
const DEFAULT_AT_ONCE: usize = 8;
const CONNECTIONS_BESIDE_CONVERSIONS: usize = 3;
const DEFAULT_CONVERTING_AT_ONCE: usize = 2;
const DEFAULT_MAX_BYTES: u64 = 1 << 30;
const DEFAULT_LEASE_SECONDS: u64 = 30;
const DEFAULT_READ_DEADLINE_SECONDS: u64 = 3600;

#[derive(Debug, Clone)]
pub(crate) struct Config {
    pub(crate) listen: SocketAddr,
    pub(crate) database_url: Secret,
    pub(crate) callback_token: Secret,
    pub(crate) callers: Callers,
    pub(crate) bucket: Bucket,
    pub(crate) tenant_buckets: TenantBuckets,
    pub(crate) at_once: usize,
    pub(crate) db_connections: u32,
    pub(crate) converting_at_once: usize,
    pub(crate) pages_at_once: usize,
    pub(crate) max_bytes: u64,
    pub(crate) lease: Duration,
    pub(crate) read_deadline: Duration,
    pub(crate) patience: Patience,
    pub(crate) index: Servers,
    pub(crate) embedding: Embedding,
    pub(crate) models: Models,
    pub(crate) calls_at_once: AtOnce,
    pub(crate) tracing: Option<Sink>,
    pub(crate) changes_to: Option<Url>,
    pub(crate) agent_changes_to: Option<Url>,
    pub(crate) public_endpoint: Url,
    pub(crate) web_app: Option<Url>,
    pub(crate) office_converter: Option<Url>,
    pub(crate) drawing_converter: Option<Url>,
    pub(crate) office_reach: Reach,
    pub(crate) migrates_at_start: bool,
    pub(crate) claims: Claims,
}

#[derive(Debug, Clone)]
pub(crate) struct Migration {
    pub(crate) database_url: Secret,
    pub(crate) runtime_role: Option<String>,
}

impl Migration {
    pub(crate) fn from_env() -> Result<Self, ConfigError> {
        Self::from(|name| std::env::var(name).ok().filter(|value| !value.is_empty()))
    }

    pub(crate) fn from(setting: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let database_url = setting("FILES_DATABASE_URL").ok_or_else(|| ConfigError(vec!["FILES_DATABASE_URL is not set".to_owned()]))?;
        Ok(Self { database_url: Secret::from(database_url), runtime_role: setting("FILES_RUNTIME_ROLE") })
    }
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[error("configuration is incomplete or wrong: {}", .0.join(", "))]
pub(crate) struct ConfigError(Vec<String>);

impl Config {
    pub(crate) fn from_env() -> Result<Self, ConfigError> {
        Self::from(|name| std::env::var(name).ok().filter(|value| !value.is_empty()))
    }

    pub(crate) fn from(setting: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let mut wrong = Vec::new();
        let mut needed = |name: &str| {
            setting(name).unwrap_or_else(|| {
                wrong.push(format!("{name} is not set"));
                String::new()
            })
        };
        let database_url = Secret::from(needed("FILES_DATABASE_URL"));
        let callback_token = Secret::from(needed("FILES_CALLBACK_TOKEN"));
        let (web, agent) = (Secret::from(needed("FILES_WEB_TOKEN")), Secret::from(needed("FILES_AGENT_TOKEN")));
        let caller_key = needed("FILES_CALLER_KEY");
        let bucket = Bucket {
            endpoint: needed("FILES_S3_ENDPOINT"),
            name: needed("FILES_S3_BUCKET"),
            region: setting("FILES_S3_REGION").unwrap_or_else(|| DEFAULT_REGION.to_owned()),
            access_key: needed("FILES_S3_ACCESS_KEY"),
            secret_key: Secret::from(needed("FILES_S3_SECRET_KEY")),
        };
        let key = needed("OPENROUTER_API_KEY");
        let embed_key = setting("EMBED_API_KEY").unwrap_or_else(|| key.clone());
        let mut models = Models::openrouter(&key);
        if let Some(decisions) = setting("DECISIONS_URL") {
            models.decision.url = decisions;
        }
        if let Some(own) = setting("DECISIONS_API_KEY") {
            models.decision.key = Secret::from(own);
        }
        if let Some(model) = setting("DECISIONS_IMAGE_MODEL") {
            models.decision.model = model;
        }
        for reading in [&mut models.transcription, &mut models.vision, &mut models.text] {
            if let Some(base) = setting("VLM_BASE_URL") {
                reading.url = format!("{}/chat/completions", base.trim_end_matches('/'));
            }
            if let Some(model) = setting("VLM_MODEL") {
                reading.model = model;
            }
            if let Some(own) = setting("VLM_API_KEY") {
                reading.key = Secret::from(own);
            }
        }
        let tracing = match (setting("LANGFUSE_HOST"), setting("LANGFUSE_PUBLIC_KEY"), setting("LANGFUSE_SECRET_KEY")) {
            (Some(host), Some(public_key), Some(secret_key)) => Some(Sink {
                host,
                public_key,
                secret_key: Secret::from(secret_key),
                environment: setting("APP_ENV").map(|name| name.to_lowercase().replace(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_'), "-")),
                release: setting("GIT_SHA"),
                tags: setting("POSTHOG_DEPLOYMENT").map(|stack| format!("deployment:{stack}")).into_iter().collect(),
            }),
            _ => None,
        };
        let index = Servers {
            qdrant_url: needed("QDRANT_GRPC_URL"),
            qdrant_key: setting("QDRANT_API_KEY").map(Secret::from),
            redis_url: Secret::from(needed("REDIS_URL")),
            embed_base_url: setting("EMBED_BASE_URL").unwrap_or_else(|| DEFAULT_BASE_URL.to_owned()),
            embed_model: setting("EMBED_MODEL").unwrap_or_else(|| DEFAULT_MODEL.to_owned()),
            office_shards: 1,
            replication: 1,
        };
        let mut embedding = Embedding::at(&index.embed_base_url, &index.embed_model, embed_key);
        if let Some(preferred) = setting("OPENROUTER_PREFERRED_PROVIDERS") {
            let preferred: Vec<String> = preferred.split(',').map(|slug| slug.trim().to_owned()).filter(|slug| !slug.is_empty()).collect();
            for model in [&mut embedding.endpoint, &mut models.decision, &mut models.transcription, &mut models.vision, &mut models.text] {
                model.preferred_providers.clone_from(&preferred);
            }
        }
        let parsed = |name: &str, fallback: String| setting(name).unwrap_or(fallback);
        let office_shards = parsed("QDRANT_SHARD_NUMBER", "1".to_owned());
        let replication = parsed("QDRANT_REPLICATION_FACTOR", "1".to_owned());
        let tenant_prefix = setting("FILES_TENANT_BUCKET_PREFIX").unwrap_or_else(|| DEFAULT_TENANT_PREFIX.to_owned());
        let tenant_buckets = TenantBuckets::prefixed(&tenant_prefix).ok_or_else(|| {
            wrong.push(format!("FILES_TENANT_BUCKET_PREFIX is not 2 to 29 lowercase letters, digits or '-' ending in '-': {tenant_prefix}"));
        });
        let caller_keys = CallerKeys::from_public(&caller_key).ok_or_else(|| {
            if !caller_key.is_empty() {
                wrong.push(
                    "FILES_CALLER_KEY is not the public Ed25519 keys of the callers' signing keys, each its 32 bytes in base64url, separated by commas"
                        .to_owned(),
                );
            }
        });
        let changes_to = address("FILES_CHANGES_URL", setting("FILES_CHANGES_URL"), &mut wrong);
        let agent_changes_to = address("FILES_AGENT_CHANGES_URL", setting("FILES_AGENT_CHANGES_URL"), &mut wrong);
        let web_app = address("FRONTEND_INTERNAL_URL", setting("FRONTEND_INTERNAL_URL"), &mut wrong);
        let office_converter = address("GOTENBERG_URL", setting("GOTENBERG_URL"), &mut wrong);
        let drawing_converter = address("BACKEND_URL", setting("BACKEND_URL"), &mut wrong);
        let office_reach = Reach::from_setting(setting(reach::SETTING).as_deref());
        let reached_by_browsers = setting("FILES_S3_PUBLIC_ENDPOINT").map(|url| ("FILES_S3_PUBLIC_ENDPOINT", url));
        let reached = reached_by_browsers.or_else(|| (!bucket.endpoint.is_empty()).then(|| ("FILES_S3_ENDPOINT", bucket.endpoint.clone())));
        let public_endpoint = reached.and_then(|(name, url)| address(name, Some(url), &mut wrong));
        let listen = parsed("FILES_LISTEN", DEFAULT_LISTEN.to_owned());
        let at_once = parsed("FILES_AT_ONCE", DEFAULT_AT_ONCE.to_string());
        let max_bytes = parsed("FILES_MAX_BYTES", DEFAULT_MAX_BYTES.to_string());
        let pages_at_once = parsed("FILES_PAGES_AT_ONCE", PAGES_AT_ONCE.to_string());
        let pages_at_once = pages_at_once
            .parse()
            .ok()
            .filter(|pages| *pages > 0)
            .ok_or_else(|| wrong.push(format!("FILES_PAGES_AT_ONCE is not a positive number: {pages_at_once}")));
        let lease = parsed("FILES_LEASE_SECONDS", DEFAULT_LEASE_SECONDS.to_string());
        let patience = parsed("FILES_PATIENCE", "1".to_owned());
        let patience = patience
            .parse()
            .ok()
            .and_then(Patience::share)
            .ok_or_else(|| wrong.push(format!("FILES_PATIENCE is not a share above 0 and at most 1: {patience}")));
        let mut calls = |name: &str, fallback: usize| {
            let said = setting(name).unwrap_or_else(|| fallback.to_string());
            said.parse().ok().filter(|calls| *calls > 0).ok_or_else(|| wrong.push(format!("{name} is not a positive number: {said}")))
        };
        let calls_at_once = (calls("FILES_MODEL_CALLS_AT_ONCE", DEFAULT_CALLS_AT_ONCE), calls("FILES_MODEL_CALLS_PER_KEY", DEFAULT_CALLS_PER_KEY));
        let converting_at_once = calls("FILES_CONVERTING_AT_ONCE", DEFAULT_CONVERTING_AT_ONCE);
        let db_connections = calls("FILES_DB_CONNECTIONS", converting_at_once.unwrap_or(DEFAULT_CONVERTING_AT_ONCE) + CONNECTIONS_BESIDE_CONVERSIONS);
        let listen = listen.parse().map_err(|_| wrong.push(format!("FILES_LISTEN is not an address: {listen}")));
        let at_once = at_once.parse().map_err(|_| wrong.push(format!("FILES_AT_ONCE is not a number: {at_once}")));
        let max_bytes = max_bytes.parse().map_err(|_| wrong.push(format!("FILES_MAX_BYTES is not a number: {max_bytes}")));
        let lease =
            lease.parse().ok().filter(|seconds| *seconds > 0).ok_or_else(|| wrong.push(format!("FILES_LEASE_SECONDS is not a positive number: {lease}")));
        let read_deadline = parsed("FILES_READ_DEADLINE_SECONDS", DEFAULT_READ_DEADLINE_SECONDS.to_string());
        let read_deadline = match (read_deadline.parse::<u64>(), lease) {
            (Ok(seconds), Ok(lease)) if seconds > lease => Ok(seconds),
            _ => {
                wrong.push(format!("FILES_READ_DEADLINE_SECONDS is not a number of seconds above FILES_LEASE_SECONDS: {read_deadline}"));
                Err(())
            }
        };
        let office_shards = office_shards.parse().map_err(|_| wrong.push(format!("QDRANT_SHARD_NUMBER is not a number: {office_shards}")));
        let replication = replication.parse().map_err(|_| wrong.push(format!("QDRANT_REPLICATION_FACTOR is not a number: {replication}")));
        let ((Ok(all), Ok(per_key)), Ok(db_connections), Ok(converting_at_once)) = (calls_at_once, db_connections, converting_at_once) else {
            return Err(ConfigError(wrong));
        };
        if converting_at_once >= db_connections {
            wrong.push(format!(
                "FILES_CONVERTING_AT_ONCE ({converting_at_once}) must stay below FILES_DB_CONNECTIONS ({db_connections}): each conversion holds a connection while it runs"
            ));
        }
        let migrates_at_start = match setting("FILES_MIGRATES_AT_START").as_deref() {
            None | Some("true") => true,
            Some("false") => false,
            Some(other) => {
                wrong.push(format!("FILES_MIGRATES_AT_START is neither true nor false: {other}"));
                true
            }
        };
        let claims = match setting("FILES_CLAIMS") {
            None => Claims::default(),
            Some(said) => said.parse().unwrap_or_else(|_| {
                wrong.push(format!("FILES_CLAIMS is none of {}: {said}", Claims::VARIANTS.join(", ")));
                Claims::default()
            }),
        };
        if web == agent || web == callback_token || agent == callback_token {
            wrong.push("FILES_WEB_TOKEN, FILES_AGENT_TOKEN and FILES_CALLBACK_TOKEN must differ: the service tells its callers apart by them".to_owned());
        }
        let callers = caller_keys.map(|keys| Callers { web, agent, keys });
        match (
            listen,
            at_once,
            pages_at_once,
            max_bytes,
            (lease, read_deadline),
            patience,
            office_shards,
            replication,
            public_endpoint,
            tenant_buckets,
            callers,
        ) {
            (
                Ok(listen),
                Ok(at_once),
                Ok(pages_at_once),
                Ok(max_bytes),
                (Ok(lease), Ok(read_deadline)),
                Ok(patience),
                Ok(office_shards),
                Ok(replication),
                Some(public_endpoint),
                Ok(tenant_buckets),
                Ok(callers),
            ) if wrong.is_empty() => Ok(Self {
                listen,
                database_url,
                callback_token,
                callers,
                bucket,
                tenant_buckets,
                at_once,
                db_connections: db_connections as u32,
                converting_at_once,
                pages_at_once,
                max_bytes,
                lease: Duration::from_secs(lease),
                read_deadline: Duration::from_secs(read_deadline),
                patience,
                index: Servers { office_shards, replication, ..index },
                embedding,
                models,
                calls_at_once: AtOnce { all, per_key },
                tracing,
                changes_to,
                agent_changes_to,
                public_endpoint,
                web_app,
                office_converter,
                drawing_converter,
                office_reach,
                migrates_at_start,
                claims,
            }),
            _ => Err(ConfigError(wrong)),
        }
    }
}

fn address(name: &str, value: Option<String>, wrong: &mut Vec<String>) -> Option<Url> {
    let url = value?;
    Url::parse(&url).map_err(|_| wrong.push(format!("{name} is not a URL: {url}"))).ok()
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Patience(f64);

impl Patience {
    pub(crate) const FULL: Self = Self(1.0);

    #[must_use]
    pub(crate) fn share(of_full: f64) -> Option<Self> {
        (of_full.is_finite() && of_full > 0.0 && of_full <= 1.0).then_some(Self(of_full))
    }

    #[must_use]
    pub(crate) fn waited(self, full: Duration) -> Duration {
        full.mul_f64(self.0)
    }

    #[must_use]
    pub(crate) fn seconds(self, full: f64) -> f64 {
        full * self.0
    }
}

impl Default for Patience {
    fn default() -> Self {
        Self::FULL
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PUBLIC: &str = "eN10VJNuB7A0sy31YF8tC5RPaH-sVVxiNDSdqTlChW0";

    fn settled(extra: &[(&str, &str)]) -> Result<Config, ConfigError> {
        let base = [
            ("FILES_DATABASE_URL", "postgres://files"),
            ("FILES_CALLBACK_TOKEN", "token"),
            ("FILES_WEB_TOKEN", "web"),
            ("FILES_AGENT_TOKEN", "agent"),
            ("FILES_CALLER_KEY", PUBLIC),
            ("FILES_S3_ENDPOINT", "http://s3:8333"),
            ("FILES_S3_BUCKET", "grid-documents"),
            ("FILES_S3_ACCESS_KEY", "access"),
            ("FILES_S3_SECRET_KEY", "secret"),
            ("OPENROUTER_API_KEY", "key"),
            ("QDRANT_GRPC_URL", "http://qdrant:6334"),
            ("REDIS_URL", "redis://dragonfly:6379"),
        ];
        Config::from(|name| extra.iter().chain(base.iter()).find(|(key, _)| *key == name).map(|(_, value)| (*value).to_owned()))
    }

    #[test]
    fn the_default_pool_holds_every_conversion_and_three_more_for_the_short_transactions_of_reads_and_requests() -> Result<(), ConfigError> {
        let config = settled(&[])?;
        assert_eq!((config.converting_at_once, config.db_connections), (2, 5));
        assert_eq!(settled(&[("FILES_CONVERTING_AT_ONCE", "4")])?.db_connections, 7);
        assert_eq!(settled(&[("FILES_AT_ONCE", "30")])?.db_connections, 5);
        assert_eq!(settled(&[("FILES_DB_CONNECTIONS", "6")])?.db_connections, 6);
        Ok(())
    }

    #[test]
    fn an_office_endpoint_must_be_public_unless_the_operator_allows_private_gateways() -> Result<(), ConfigError> {
        assert_eq!(settled(&[])?.office_reach, Reach::Public);
        assert_eq!(settled(&[("BYOK_ALLOW_PRIVATE_BASE_URLS", "false")])?.office_reach, Reach::Public);
        assert_eq!(settled(&[("BYOK_ALLOW_PRIVATE_BASE_URLS", "true")])?.office_reach, Reach::Anywhere);
        Ok(())
    }

    #[test]
    fn the_service_migrates_its_schema_at_start_unless_a_job_does() -> Result<(), ConfigError> {
        assert!(settled(&[])?.migrates_at_start);
        assert!(!settled(&[("FILES_MIGRATES_AT_START", "false")])?.migrates_at_start);
        let refused = settled(&[("FILES_MIGRATES_AT_START", "no")]).err().map(|wrong| wrong.to_string()).unwrap_or_default();
        assert!(refused.contains("FILES_MIGRATES_AT_START is neither true nor false: no"), "{refused}");
        Ok(())
    }

    #[test]
    fn a_replica_claims_every_read_unless_it_is_told_to_claim_only_the_interactive_or_only_the_bulk_ones() -> Result<(), ConfigError> {
        assert_eq!(settled(&[])?.claims, Claims::All);
        assert_eq!(settled(&[("FILES_CLAIMS", "interactive")])?.claims, Claims::Interactive);
        assert_eq!(settled(&[("FILES_CLAIMS", "bulk")])?.claims, Claims::Bulk);
        let refused = settled(&[("FILES_CLAIMS", "uploads")]).err().map(|wrong| wrong.to_string()).unwrap_or_default();
        assert!(refused.contains("FILES_CLAIMS is none of all, interactive, bulk: uploads"), "{refused}");
        Ok(())
    }

    #[test]
    fn a_migration_needs_only_the_owners_address_and_names_the_role_it_grants_to() -> Result<(), ConfigError> {
        let migration = Migration::from(|name| match name {
            "FILES_DATABASE_URL" => Some("postgres://files:secret@db/files".to_owned()),
            "FILES_RUNTIME_ROLE" => Some("files_rw".to_owned()),
            _ => None,
        })?;
        assert_eq!((migration.database_url.exposed(), migration.runtime_role.as_deref()), ("postgres://files:secret@db/files", Some("files_rw")));
        assert!(!format!("{migration:?}").contains("secret@"));
        assert!(Migration::from(|_| None).is_err());
        Ok(())
    }

    #[test]
    fn refuses_more_conversions_than_connections_to_hold_them() {
        let refused = settled(&[("FILES_CONVERTING_AT_ONCE", "5"), ("FILES_DB_CONNECTIONS", "5")]).err().map(|wrong| wrong.to_string()).unwrap_or_default();
        assert!(refused.contains("FILES_CONVERTING_AT_ONCE (5) must stay below FILES_DB_CONNECTIONS (5)"), "{refused}");
        assert!(settled(&[("FILES_CONVERTING_AT_ONCE", "5"), ("FILES_DB_CONNECTIONS", "8")]).is_ok());
    }

    #[test]
    fn a_read_may_run_an_hour_and_never_less_than_its_lease() -> Result<(), ConfigError> {
        assert_eq!(settled(&[])?.read_deadline, Duration::from_secs(3600));
        let refused = settled(&[("FILES_READ_DEADLINE_SECONDS", "30")]).err().map(|wrong| wrong.to_string()).unwrap_or_default();
        assert!(refused.contains("FILES_READ_DEADLINE_SECONDS"), "{refused}");
        Ok(())
    }

    #[test]
    fn an_office_s_bucket_starts_with_the_prefix_the_cluster_grants() -> Result<(), ConfigError> {
        assert_eq!(settled(&[])?.tenant_buckets, TenantBuckets::prefixed("grid-org-").ok_or_else(|| ConfigError(Vec::new()))?);
        let refused = settled(&[("FILES_TENANT_BUCKET_PREFIX", "Grid_")]).err().map(|wrong| wrong.to_string()).unwrap_or_default();
        assert!(refused.contains("FILES_TENANT_BUCKET_PREFIX"), "{refused}");
        Ok(())
    }

    #[test]
    fn the_service_holds_the_public_key_its_callers_tokens_are_verified_by() {
        let refused = settled(&[("FILES_CALLER_KEY", "-----BEGIN PRIVATE KEY-----")]).err().map(|wrong| wrong.to_string()).unwrap_or_default();
        assert!(refused.contains("FILES_CALLER_KEY is not the public Ed25519 keys"), "{refused}");
        let unset = Config::from(|name| (name != "FILES_CALLER_KEY").then(|| "x".to_owned())).err().map(|wrong| wrong.to_string()).unwrap_or_default();
        assert!(unset.contains("FILES_CALLER_KEY is not set") && !unset.contains("FILES_CALLER_KEY is not the public"), "{unset}");
    }

    #[test]
    fn a_configuration_never_shows_a_credential() -> Result<(), ConfigError> {
        let credentials = [
            ("FILES_DATABASE_URL", "postgres://files:pw-database@db/files"),
            ("FILES_CALLBACK_TOKEN", "tok-callback"),
            ("FILES_WEB_TOKEN", "tok-web"),
            ("FILES_AGENT_TOKEN", "tok-agent"),
            ("FILES_S3_SECRET_KEY", "s3-secret"),
            ("OPENROUTER_API_KEY", "sk-openrouter"),
            ("REDIS_URL", "redis://:pw-redis@dragonfly:6379"),
            ("QDRANT_API_KEY", "qdrant-key"),
            ("LANGFUSE_HOST", "http://langfuse"),
            ("LANGFUSE_PUBLIC_KEY", "pk-langfuse"),
            ("LANGFUSE_SECRET_KEY", "sk-langfuse"),
        ];
        let shown = format!("{:?}", settled(&credentials)?);
        for (name, credential) in credentials.iter().filter(|(name, _)| !matches!(*name, "LANGFUSE_HOST" | "LANGFUSE_PUBLIC_KEY")) {
            assert!(!shown.contains(credential), "{name} is shown: {shown}");
        }
        Ok(())
    }
}
