#[cfg(test)]
mod against_stores;
mod fields;

use crate::domain::{Digest, DocumentId, Org, Scope};
use crate::outside::provider::Secret;
use crate::read::references::{Reference, references};
use crate::read::understanding::Learned;
use crate::read::understanding::document::TypeTag;
use caseless::default_case_fold_str;
use fields::{Wanted, missing_fields, stored_type, wanted_fields};
use lazy_regex::{Lazy, Regex, lazy_regex};
use passages::Passage;
use qdrant_client::qdrant::r#match::MatchValue;
use qdrant_client::qdrant::vector_output::Vector as StoredVector;
use qdrant_client::qdrant::vectors_config::Config;
use qdrant_client::qdrant::with_vectors_selector::SelectorOptions as VectorsWanted;
use qdrant_client::qdrant::{
    CollectionInfo, Condition, CreateAliasBuilder, CreateCollectionBuilder, CreateFieldIndexCollectionBuilder, DeletePayloadPointsBuilder, DeletePointsBuilder,
    Distance, DocumentBuilder, Filter, HnswConfigDiffBuilder, Modifier, NamedVectors, PayloadIncludeSelector, PointId, PointStruct, RetrievedPoint,
    ScrollPointsBuilder, SetPayloadPointsBuilder, SparseVectorParamsBuilder, SparseVectorsConfigBuilder, StrictModeConfigBuilder, TurboQuantBitSize,
    TurboQuantizationBuilder, UpsertPointsBuilder, Vector, VectorParamsBuilder, VectorsConfigBuilder, VectorsSelector,
};
use qdrant_client::{Payload, Qdrant, QdrantError};
use redis::aio::{ConnectionManager, ConnectionManagerConfig};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest as _, Sha256};
use std::collections::{BTreeSet, HashMap};
use std::fmt;
use std::num::NonZeroU32;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use time::OffsetDateTime;
use tokio::sync::OnceCell;
use tonic::Code;
use tracing::warn;
use utoipa::openapi::RefOr;
use utoipa::openapi::schema::{ObjectBuilder, Schema, Type};
use utoipa::{PartialSchema, ToSchema};
use uuid::Uuid;

const DENSE: &str = "dense";
const LEXICAL: &str = "lexical";
const BM25_MODEL: &str = "qdrant/bm25";
const BM25_LENGTH: &str = "bm25_length";
const FINGERPRINT: &str = "embed_fingerprint";
const EMBED_MODEL: &str = "embed_model";
const LEGACY_METADATA_PREFIX: &str = "aiq:";
const FIRST_VERSION: &str = "_v1";
const TENANT_PREFIXES: [&str; 5] = ["office_shelf_", "archiv_", "proj_", "s_", "personal_"];
const PASSAGE_NAMESPACE: Uuid = Uuid::from_u128(0x6f3f_1c0e_8a7d_5b8e_9a51_3c1d_2f7e_4b60);
const WRITE_BATCH: usize = 64;
const READ_PAGE: u32 = 256;
const EMBEDDED_FROM: [&str; 10] =
    [TEXT_FIELD, "file_name", "doc_class", "page_label", "content_type", "chunking", "clause_id", "clause_ids", "clause_title", "clause_path"];
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const VERSION_WITHIN: Duration = Duration::from_secs(3);
const PAYLOAD_M: u64 = 16;
const WRITE_CONSISTENCY: u32 = 1;
const AGENT: &str = "agent";
const MAIL: &str = "mail";
const MOST_TAGS: usize = 5;
const VERSION_KEY: &str = "knowledge:collection-version:";
const RAISE_VERSION: &str = "local value = redis.call('INCR', KEYS[1])
local floor = tonumber(ARGV[1])
if value < floor then
  value = floor
  redis.call('SET', KEYS[1], value)
end
return value";

const TENANT_FIELD: &str = "scope";
const TEXT_FIELD: &str = "text";
const STEMMED_FIELD: &str = "text_stem";
const CONTENT_HASH_FIELD: &str = "content_hash";
const READ_FROM_A_DIGEST: [&str; 1] = ["ifc"];
const STEMMER_LANGUAGE: &str = "german";
const KEYWORD_FIELDS: [&str; 52] = [
    "approved_by",
    "authored_by",
    "chunk_id",
    "chunking",
    "clause_id",
    "clause_ids",
    "clause_parent_id",
    "clause_path",
    "clause_title",
    "content_type",
    "country_id",
    "doc_class",
    "document_id",
    "document_type",
    "dossier_facts",
    "drawing_scale",
    "drawing_type",
    "file_name",
    "folder_ancestors",
    "folder_path",
    "grid_document_id",
    "guideline",
    "image_format",
    "image_key",
    "kind",
    "knowledge_edition_id",
    "licence_class",
    "office_id",
    "page_end",
    "page_label",
    "paragraph_refs",
    "parties",
    "producer",
    "project_facts.bauweise",
    "project_facts.bundesland",
    "project_facts.construction_method",
    "project_facts.federal_state",
    "project_facts.nutzungen",
    "project_facts.uses",
    "project_facts.vorhabensart",
    "project_facts.work_type",
    "project_id",
    "project_status",
    "punkt_id",
    "punkt_parent_id",
    "punkt_path",
    "punkt_title",
    "references",
    "richtlinie",
    "source_format",
    "tags",
    "topics",
];
const INTEGER_FIELDS: [&str; 15] = [
    "chunk_ordinal",
    "clause_depth",
    "image_index",
    "indexed_at",
    "pages_not_read",
    "project_facts.building_class",
    "project_facts.gebaeudeklasse",
    "punkt_depth",
    "reading_order",
    "section_order",
    "section_part",
    "segment_index",
    "stored_image_index",
    "table_index",
    "table_part",
];
const DATETIME_FIELDS: [&str; 2] = ["added_at", "document_date"];
const BOOL_FIELDS: [&str; 2] = ["released", "superseded"];
const DOC_CLASSES_STORED_UNDER_OLD_NAMES: [(&str, &str); 9] = [
    ("oib_guideline", "oib_richtlinie"),
    ("oib_guide", "oib_leitfaden"),
    ("oib_explanatory_note", "oib_erlaeuterung"),
    ("oib_definitions", "oib_begriffe"),
    ("oib_reference", "oib_referenz"),
    ("oib_amendment", "oib_aenderung"),
    ("external_standard", "norm_extern"),
    ("law", "gesetz"),
    ("other", "sonstiges"),
];

static PARAGRAPH: Lazy<Regex> = lazy_regex!(r"(?i)§+\s*(\d+(?:\.\d+)?)([a-z]*)");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Collection {
    Corpus,
    Office,
}

impl Collection {
    pub const ALL: [Self; 2] = [Self::Corpus, Self::Office];

    pub(crate) fn of(scope: &str) -> Self {
        if TENANT_PREFIXES.iter().any(|prefix| scope.starts_with(prefix)) { Self::Office } else { Self::Corpus }
    }

    pub fn alias(self) -> &'static str {
        match self {
            Self::Corpus => "piloti_corpus",
            Self::Office => "piloti_office",
        }
    }

    fn first_name(self) -> String {
        format!("{}{FIRST_VERSION}", self.alias())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Licence {
    PublicOpen,
    PublicRestricted,
    Licensed,
}

static TWO_CAPITALS: Lazy<Regex> = lazy_regex!("^[A-Z]{2}$");

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub(crate) struct Country(String);

impl TryFrom<String> for Country {
    type Error = String;

    fn try_from(code: String) -> Result<Self, String> {
        if TWO_CAPITALS.is_match(&code) { Ok(Self(code)) } else { Err(format!("{code:?} is not a country of two capital letters")) }
    }
}

impl From<Country> for String {
    fn from(country: Country) -> Self {
        country.0
    }
}

impl PartialSchema for Country {
    fn schema() -> RefOr<Schema> {
        ObjectBuilder::new().schema_type(Type::String).pattern(Some(TWO_CAPITALS.as_str())).into()
    }
}

impl ToSchema for Country {}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ProjectStatus {
    Active,
    Paused,
    Closed,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(default)]
pub(crate) struct ProjectFacts {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) federal_state: Option<String>,
    pub(crate) building_class: BTreeSet<i64>,
    pub(crate) construction_method: Vec<String>,
    pub(crate) uses: Vec<String>,
    pub(crate) work_type: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Project {
    #[serde(default)]
    pub(crate) facts: ProjectFacts,
    pub(crate) status: ProjectStatus,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(default)]
pub(crate) struct AgentAuthorship {
    pub(crate) approved_by: Option<String>,
    pub(crate) approved_at: Option<String>,
    pub(crate) producer: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct MailThread {
    pub(crate) latest_sent_at: String,
    pub(crate) message_count: Option<u32>,
    pub(crate) locale: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct MailOrigin {
    pub(crate) sent_at: String,
    pub(crate) sender_trust: String,
    pub(crate) received_at: Option<String>,
    pub(crate) from_name: Option<String>,
    pub(crate) from_domain: Option<String>,
    pub(crate) signer_domain: Option<String>,
    pub(crate) forwarded_by_name: Option<String>,
    pub(crate) forwarded_by_domain: Option<String>,
    pub(crate) forwarded_at: Option<String>,
    pub(crate) thread_document_id: Option<String>,
    pub(crate) locale: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(default)]
pub(crate) struct Facts {
    pub(crate) licence: Option<Licence>,
    #[schema(value_type = Option<u32>, minimum = 1)]
    pub(crate) quote_limit: Option<NonZeroU32>,
    pub(crate) ai_processing_attested: Option<bool>,
    pub(crate) edition: Option<String>,
    pub(crate) country: Option<Country>,
    pub(crate) released: Option<bool>,
    pub(crate) doc_class: Option<String>,
    pub(crate) project: Option<Project>,
    pub(crate) written_by_agent: Option<AgentAuthorship>,
    pub(crate) filed_mail: bool,
    pub(crate) mail_thread: Option<MailThread>,
    pub(crate) mail_origin: Option<MailOrigin>,
    pub(crate) tags: Option<Vec<String>>,
    pub(crate) topics: Option<Vec<String>>,
    pub(crate) type_tag: Option<String>,
    pub(crate) superseded: bool,
    #[serde(with = "time::serde::rfc3339::option")]
    pub(crate) added: Option<OffsetDateTime>,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Entry<'a> {
    pub(crate) id: DocumentId,
    pub(crate) org: &'a Org,
    pub(crate) scope: &'a Scope,
    pub(crate) name: &'a str,
    pub(crate) folder: &'a str,
    pub(crate) size: i64,
    pub(crate) sha256: &'a Digest,
    pub(crate) facts: &'a Facts,
    pub(crate) learned: Option<&'a Learned>,
}

#[derive(Debug, Clone)]
pub(crate) struct Servers {
    pub(crate) qdrant_url: String,
    pub(crate) qdrant_key: Option<Secret>,
    pub(crate) redis_url: Secret,
    pub(crate) embed_base_url: String,
    pub(crate) embed_model: String,
    pub(crate) office_shards: u32,
    pub(crate) replication: u32,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum IndexError {
    #[error("the index could not be reached: {0}")]
    Unreachable(String),
    #[error("the index refused the request: {0}")]
    Refused(String),
    #[error("collection {collection} is not what this writer needs: {}", .differences.join("; "))]
    Different { collection: &'static str, differences: Vec<String> },
    #[error("{passages} passages came with {vectors} vectors")]
    Uneven { passages: usize, vectors: usize },
}

impl From<QdrantError> for IndexError {
    fn from(error: QdrantError) -> Self {
        let refused = [
            Code::InvalidArgument,
            Code::NotFound,
            Code::AlreadyExists,
            Code::PermissionDenied,
            Code::Unauthenticated,
            Code::FailedPrecondition,
            Code::Unimplemented,
        ];
        match &error {
            QdrantError::ResponseError { status } if refused.contains(&status.code()) => Self::Refused(status.message().to_owned()),
            QdrantError::ConversionError(_) | QdrantError::JsonToPayload(_) | QdrantError::InvalidUri(_) => Self::Refused(error.to_string()),
            _ => Self::Unreachable(error.to_string()),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Others {
    Kept,
    Removed,
}

#[derive(Clone)]
pub(crate) struct Index {
    qdrant: Qdrant,
    versions: ConnectionManager,
    servers: Servers,
    created: Arc<(OnceCell<()>, OnceCell<()>)>,
    version_floors: Arc<Mutex<HashMap<String, i64>>>,
}

impl fmt::Debug for Index {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.debug_struct("Index").field("servers", &self.servers).finish_non_exhaustive()
    }
}

impl Index {
    pub(crate) fn new(servers: Servers) -> Result<Self, IndexError> {
        let key = servers.qdrant_key.as_ref().map(|key| key.exposed().to_owned());
        let qdrant = Qdrant::from_url(&servers.qdrant_url).api_key(key).timeout(REQUEST_TIMEOUT).skip_compatibility_check().build()?;
        let unusable = |error: redis::RedisError| IndexError::Refused(format!("the Redis address is not usable: {error}"));
        let redis = redis::Client::open(servers.redis_url.exposed()).map_err(unusable)?;
        let patience =
            ConnectionManagerConfig::new().set_number_of_retries(1).set_connection_timeout(Some(VERSION_WITHIN)).set_response_timeout(Some(VERSION_WITHIN));
        let versions = ConnectionManager::new_lazy_with_config(redis, patience).map_err(unusable)?;
        Ok(Self { qdrant, versions, servers, created: Arc::default(), version_floors: Arc::default() })
    }

    pub(crate) async fn replace(&self, entry: Entry<'_>, passages: &[Passage], vectors: Vec<Vec<f32>>) -> Result<usize, IndexError> {
        self.write(entry, passages, vectors, 0, Others::Removed).await
    }

    pub(crate) async fn write(&self, entry: Entry<'_>, passages: &[Passage], vectors: Vec<Vec<f32>>, from: usize, others: Others) -> Result<usize, IndexError> {
        if passages.len() != vectors.len() {
            return Err(IndexError::Uneven { passages: passages.len(), vectors: vectors.len() });
        }
        let Some(dense_size) = vectors.first().map(Vec::len) else {
            if others == Others::Removed {
                self.remove(entry.scope, entry.id).await?;
            }
            return Ok(0);
        };
        let collection = Collection::of(entry.scope.as_str());
        let bm25 = self.opened(collection, dense_size as u64).await?;
        let mut shared = written(document_fields(entry, OffsetDateTime::now_utc().unix_timestamp()));
        let own_type = entry.learned.and_then(|learned| learned.document.as_ref()).map(|understood| understood.facts.document_type);
        let named: Vec<String> = references(passages, own_type).iter().map(Reference::indexed).collect();
        shared.insert("references".to_owned(), json!(named));
        let document = entry.id.0.to_string();
        let version = hex::encode(&entry.sha256.0);
        let content_hash = content_hash_of(entry);
        let mut written = Vec::with_capacity(passages.len());
        let mut points = Vec::with_capacity(passages.len());
        for ((ordinal, passage), vector) in passages.iter().enumerate().map(|(at, passage)| (from + at, passage)).zip(vectors) {
            let id = passage_id(entry.scope.as_str(), &document, &version, ordinal, &passage.text);
            let payload = Payload::try_from(Value::Object(passage_fields(passage, ordinal, id, content_hash.as_deref(), &shared)))?;
            let mut named = NamedVectors::default().add_vector(DENSE, vector);
            if !passage.text.trim().is_empty() {
                named = named.add_vector(LEXICAL, Vector::from(DocumentBuilder::new(passage.text.as_str(), BM25_MODEL).options(bm25.clone()).build()));
            }
            points.push(PointStruct::new(id.to_string(), named, payload));
            written.push(id.to_string());
        }
        self.qdrant.upsert_points_chunked(UpsertPointsBuilder::new(collection.alias(), points).wait(true), WRITE_BATCH).await?;
        if others == Others::Removed {
            let older = older_than(entry, written);
            self.qdrant.delete_points(DeletePointsBuilder::new(collection.alias()).points(older).wait(true)).await?;
        }
        self.raise_version(entry.scope.as_str()).await;
        Ok(passages.len())
    }

    pub(crate) async fn stored_vectors(&self, entry: Entry<'_>, passages: &[Passage]) -> Result<Vec<Option<Vec<f32>>>, IndexError> {
        let embedded = PayloadIncludeSelector::from(EMBEDDED_FROM.map(str::to_owned).to_vec());
        let points = self.points_of(entry, embedded, VectorsSelector::from(vec![DENSE.to_owned()])).await?;
        let mut stored: HashMap<String, Vec<f32>> = HashMap::new();
        for point in points {
            if let Some(StoredVector::Dense(dense)) = point.vectors.and_then(|vectors| vectors.get_vector_by_name(DENSE)) {
                let payload: Map<String, Value> = point.payload.into_iter().map(|(key, value)| (key, Value::from(value))).collect();
                stored.insert(embedded_from(&payload), dense.data);
            }
        }
        let shared = written(document_fields(entry, 0));
        Ok(passages.iter().map(|passage| stored.get(&embedded_from(&embedded_fields(passage, &shared))).cloned()).collect())
    }

    async fn points_of(&self, entry: Entry<'_>, fields: PayloadIncludeSelector, vectors: impl Into<VectorsWanted>) -> Result<Vec<RetrievedPoint>, IndexError> {
        let alias = Collection::of(entry.scope.as_str()).alias();
        let vectors = vectors.into();
        let mut points = Vec::new();
        let mut from: Option<PointId> = None;
        loop {
            let asked = ScrollPointsBuilder::new(alias)
                .filter(of_document(entry.scope, entry.id))
                .limit(READ_PAGE)
                .with_vectors(vectors.clone())
                .with_payload(fields.clone());
            let asked = match from.take() {
                Some(offset) => asked.offset(offset),
                None => asked,
            };
            let page = match self.qdrant.scroll(asked).await {
                Err(QdrantError::ResponseError { status }) if status.code() == Code::NotFound => break,
                page => page?,
            };
            points.extend(page.result);
            from = page.next_page_offset;
            if from.is_none() {
                break;
            }
        }
        Ok(points)
    }

    async fn name_version_where_missing(&self, entry: Entry<'_>) -> Result<(), IndexError> {
        let Some(content_hash) = content_hash_of(entry) else { return Ok(()) };
        let points = self.points_of(entry, PayloadIncludeSelector::from(vec![CONTENT_HASH_FIELD.to_owned()]), false).await?;
        let unnamed: Vec<PointId> = points.into_iter().filter(|point| !point.payload.contains_key(CONTENT_HASH_FIELD)).filter_map(|point| point.id).collect();
        if unnamed.is_empty() {
            return Ok(());
        }
        let named = Payload::try_from(json!({ CONTENT_HASH_FIELD: content_hash }))?;
        let alias = Collection::of(entry.scope.as_str()).alias();
        self.qdrant.set_payload(SetPayloadPointsBuilder::new(alias, named).points_selector(unnamed).wait(true)).await?;
        Ok(())
    }

    pub(crate) async fn place(&self, entry: Entry<'_>) -> Result<(), IndexError> {
        let alias = Collection::of(entry.scope.as_str()).alias();
        let mut fields = document_fields(entry, 0);
        fields.remove("indexed_at");
        let cleared: Vec<String> = fields.iter().filter(|(_, value)| value.is_null()).map(|(key, _)| key.clone()).collect();
        let placed = SetPayloadPointsBuilder::new(alias, Payload::try_from(Value::Object(written(fields)))?)
            .points_selector(of_document(entry.scope, entry.id))
            .wait(true);
        match self.qdrant.set_payload(placed).await {
            Err(QdrantError::ResponseError { status }) if status.code() == Code::NotFound => return Ok(()),
            placed => placed?,
        };
        if !cleared.is_empty() {
            let emptied = DeletePayloadPointsBuilder::new(alias, cleared).points_selector(of_document(entry.scope, entry.id)).wait(true);
            self.qdrant.delete_payload(emptied).await?;
        }
        self.name_version_where_missing(entry).await?;
        self.raise_version(entry.scope.as_str()).await;
        Ok(())
    }

    pub(crate) async fn remove(&self, scope: &Scope, id: DocumentId) -> Result<(), IndexError> {
        let alias = Collection::of(scope.as_str()).alias();
        match self.qdrant.delete_points(DeletePointsBuilder::new(alias).points(of_document(scope, id)).wait(true)).await {
            Err(QdrantError::ResponseError { status }) if status.code() == Code::NotFound => return Ok(()),
            removed => removed?,
        };
        self.raise_version(scope.as_str()).await;
        Ok(())
    }

    #[cfg(test)]
    pub(crate) async fn open(&self, collection: Collection, dense_size: u64) -> Result<(), IndexError> {
        self.opened(collection, dense_size).await.map(|_| ())
    }

    async fn opened(&self, collection: Collection, dense_size: u64) -> Result<HashMap<String, qdrant_client::qdrant::Value>, IndexError> {
        let created = match collection {
            Collection::Corpus => &self.created.0,
            Collection::Office => &self.created.1,
        };
        created.get_or_try_init(|| self.create_if_missing(collection, dense_size)).await?;
        let alias = collection.alias();
        let mut described = self.described(alias).await?;
        let missing = missing_fields(&described);
        if !missing.is_empty() {
            self.add_fields(alias, missing).await?;
            described = self.described(alias).await?;
        }
        let differences = differences(&described, dense_size, &self.fingerprint());
        if !differences.is_empty() {
            return Err(IndexError::Different { collection: alias, differences });
        }
        Ok(bm25_options(&described))
    }

    async fn create_if_missing(&self, collection: Collection, dense_size: u64) -> Result<(), IndexError> {
        let alias = collection.alias();
        if self.has_alias(alias).await? {
            return Ok(());
        }
        let name = collection.first_name();
        if let Err(refused) = self.qdrant.create_collection(self.wanted(collection, &name, dense_size)).await
            && !self.qdrant.collection_exists(&name).await?
        {
            return Err(refused.into());
        }
        self.add_fields(&name, wanted_fields()).await?;
        if let Err(refused) = self.qdrant.create_alias(CreateAliasBuilder::new(name, alias)).await
            && !self.has_alias(alias).await?
        {
            return Err(refused.into());
        }
        Ok(())
    }

    async fn described(&self, alias: &str) -> Result<CollectionInfo, IndexError> {
        self.qdrant.collection_info(alias).await?.result.ok_or_else(|| IndexError::Unreachable(format!("{alias} was not described")))
    }

    async fn add_fields(&self, collection: &str, fields: Vec<Wanted>) -> Result<(), IndexError> {
        for (field, kind, params) in fields {
            let mut index = CreateFieldIndexCollectionBuilder::new(collection, field, kind).wait(true);
            if let Some(params) = params {
                index = index.field_index_params(params);
            }
            self.qdrant.create_field_index(index).await?;
        }
        Ok(())
    }

    async fn has_alias(&self, alias: &str) -> Result<bool, IndexError> {
        Ok(self.qdrant.list_aliases().await?.aliases.iter().any(|known| known.alias_name == alias))
    }

    fn wanted(&self, collection: Collection, name: &str, dense_size: u64) -> CreateCollectionBuilder {
        let mut dense = VectorsConfigBuilder::default();
        dense.add_named_vector_params(DENSE, VectorParamsBuilder::new(dense_size, Distance::Cosine));
        let mut lexical = SparseVectorsConfigBuilder::default();
        lexical.add_named_vector_params(LEXICAL, SparseVectorParamsBuilder::default().modifier(Modifier::Idf));
        let identity = [(FINGERPRINT, self.fingerprint()), (EMBED_MODEL, self.servers.embed_model.clone())];
        let metadata: HashMap<String, Value> =
            identity.into_iter().flat_map(|(key, value)| [(key.to_owned(), json!(value)), (format!("{LEGACY_METADATA_PREFIX}{key}"), json!(value))]).collect();
        let wanted = CreateCollectionBuilder::new(name)
            .vectors_config(dense)
            .sparse_vectors_config(lexical)
            .replication_factor(self.servers.replication)
            .write_consistency_factor(WRITE_CONSISTENCY)
            .quantization_config(TurboQuantizationBuilder::default().bits(TurboQuantBitSize::Bits4).build())
            .strict_mode_config(StrictModeConfigBuilder::default().enabled(true).unindexed_filtering_retrieve(false).unindexed_filtering_update(false))
            .metadata(metadata);
        match collection {
            Collection::Corpus => wanted.shard_number(1),
            Collection::Office => wanted.shard_number(self.servers.office_shards).hnsw_config(HnswConfigDiffBuilder::default().payload_m(PAYLOAD_M)),
        }
    }

    fn fingerprint(&self) -> String {
        embed_fingerprint(&self.servers.embed_model, &self.servers.embed_base_url)
    }

    async fn raise_version(&self, scope: &str) {
        let floor = self.version_floors.lock().map(|floors| floors.get(scope).copied().unwrap_or(0) + 1).unwrap_or(1);
        let raised: Result<i64, redis::RedisError> = async {
            let mut connection = self.versions.clone();
            redis::Script::new(RAISE_VERSION).key(format!("{VERSION_KEY}{scope}")).arg(floor).invoke_async(&mut connection).await
        }
        .await;
        match raised {
            Ok(version) => {
                if let Ok(mut floors) = self.version_floors.lock() {
                    floors.insert(scope.to_owned(), version);
                }
            }
            Err(error) => warn!(scope, %error, "the collection version could not be raised; cached search results stay until they expire"),
        }
    }
}

pub(crate) fn passage_id(scope: &str, document: &str, file_version: &str, ordinal: usize, text: &str) -> Uuid {
    let text_hash = hex::encode(Sha256::digest(text.as_bytes()));
    Uuid::new_v5(&PASSAGE_NAMESPACE, [scope, document, file_version, &ordinal.to_string(), &text_hash].join("\0").as_bytes())
}

pub(crate) fn embed_fingerprint(model: &str, base_url: &str) -> String {
    let identity = format!("{{\"base_url\": {}, \"model\": {}}}", json!(base_url.trim_end_matches('/')), json!(model));
    hex::encode(Sha256::digest(identity.as_bytes())).chars().take(16).collect()
}

pub(crate) fn paragraph_refs(text: &str) -> Vec<String> {
    let mut refs: Vec<String> = Vec::new();
    for found in PARAGRAPH.captures_iter(text) {
        let number = found.get(1).map_or("", |number| number.as_str());
        let letters = found.get(2).map_or("", |letters| letters.as_str());
        let letter = if letters.chars().count() == 1 { letters } else { "" };
        let key = default_case_fold_str(&format!("§ {number}{letter}"));
        if !refs.contains(&key) {
            refs.push(key);
        }
    }
    refs
}

pub(crate) fn folder_ancestors(folder: &str) -> Vec<String> {
    let folded = default_case_fold_str(folder.trim().trim_matches('/'));
    let parts: Vec<&str> = folded.split('/').filter(|part| !part.is_empty()).collect();
    (1..=parts.len()).map(|depth| parts.iter().take(depth).copied().collect::<Vec<_>>().join("/")).collect()
}

fn of_document(scope: &Scope, id: DocumentId) -> Filter {
    Filter::must([Condition::matches(TENANT_FIELD, scope.as_str().to_owned()), Condition::matches("document_id", id.0.to_string())])
}

const CORPUS_SCOPE: &str = "base_corpus";
const LEGACY_CORPUS_SCOPE: &str = "oib_knowledge"; // drop after 2027-W02, with the Python ingest's points that carry no document_id

fn older_than(entry: Entry<'_>, written: Vec<String>) -> Filter {
    let stamped = of_document(entry.scope, entry.id);
    if entry.scope.as_str() != CORPUS_SCOPE {
        return Filter { must_not: vec![Condition::has_id(written)], ..stamped };
    }
    let unstamped = Filter {
        must: vec![
            Condition::matches(TENANT_FIELD, vec![CORPUS_SCOPE.to_owned(), LEGACY_CORPUS_SCOPE.to_owned()]),
            Condition::matches("file_name", MatchValue::Keyword(entry.name.to_owned())),
            Condition::is_empty("document_id"),
        ],
        ..Filter::default()
    };
    Filter { should: vec![Condition::from(stamped), Condition::from(unstamped)], must_not: vec![Condition::has_id(written)], ..Filter::default() }
}

fn stored_doc_class(class: &str) -> &str {
    DOC_CLASSES_STORED_UNDER_OLD_NAMES.iter().find(|(current, _)| *current == class).map_or(class, |(_, stored)| stored)
}

fn said_as<T: Serialize>(value: &T) -> Option<String> {
    match serde_json::to_value(value) {
        Ok(Value::String(said)) => Some(said),
        _ => None,
    }
}

fn is_type_tag(tag: &str) -> bool {
    serde_json::from_value::<TypeTag>(json!(tag)).is_ok()
}

fn tags(facts: &Facts, learned: Option<&Learned>) -> Option<Vec<String>> {
    let understood = learned.and_then(|learned| learned.document.as_ref()).map(|understood| &understood.facts);
    let read = understood.map(|facts| {
        let mut tags: Vec<String> = said_as(&facts.tag).into_iter().chain(facts.disciplines.iter().filter_map(said_as)).collect();
        tags.truncate(MOST_TAGS);
        tags
    });
    let tags = facts.tags.clone().or(read);
    let Some(chosen) = facts.type_tag.as_deref().filter(|chosen| is_type_tag(chosen)) else { return tags };
    let others = tags.unwrap_or_default().into_iter().filter(|tag| !is_type_tag(tag) && tag != chosen);
    Some(std::iter::once(chosen.to_owned()).chain(others).take(MOST_TAGS).collect())
}

fn embedded_from(fields: &Map<String, Value>) -> String {
    Value::from_iter(EMBEDDED_FROM.iter().map(|field| fields.get(*field).cloned().unwrap_or(Value::Null))).to_string()
}

fn written(fields: Map<String, Value>) -> Map<String, Value> {
    fields.into_iter().filter(|(_, value)| !value.is_null()).collect()
}

fn document_fields(entry: Entry<'_>, now: i64) -> Map<String, Value> {
    let (scope, facts) = (entry.scope.as_str(), entry.facts);
    let understood = entry.learned.and_then(|learned| learned.document.as_ref()).map(|understood| &understood.facts);
    let doc_class = facts.doc_class.as_deref().map(stored_doc_class);
    let hidden_until_released = Collection::of(scope) == Collection::Corpus && facts.country.is_none();
    let authorship = facts.written_by_agent.as_ref();
    let said = |text: &Option<String>| text.as_deref().map(str::trim).filter(|text| !text.is_empty()).map(str::to_owned);
    let fields = json!({
        "scope": scope,
        "file_name": entry.name,
        "file_size": entry.size,
        "document_id": entry.id.0.to_string(),
        "office_id": entry.org.as_str(),
        "indexed_at": now,
        "folder_ancestors": folder_ancestors(entry.folder),
        "doc_class": doc_class,
        "chunk_doc_class": doc_class.unwrap_or(""),
        "licence_class": facts.licence,
        "quote_max_chars": facts.quote_limit,
        "ai_processing_attested": facts.ai_processing_attested,
        "knowledge_edition_id": said(&facts.edition),
        "country_id": facts.country,
        "released": facts.released.or(hidden_until_released.then_some(false)),
        "project_facts": facts.project.as_ref().map(|project| &project.facts),
        "project_status": facts.project.as_ref().map(|project| project.status),
        "authored_by": authorship.map(|_| AGENT),
        "approved_by": authorship.and_then(|agent| said(&agent.approved_by)),
        "approved_at": authorship.and_then(|agent| said(&agent.approved_at)),
        "producer": authorship.and_then(|agent| said(&agent.producer)),
        "source_format": facts.filed_mail.then_some(MAIL),
        "tags": tags(facts, entry.learned),
        "topics": facts.topics.clone().or_else(|| understood.map(|understood| understood.topics.clone())),
        "document_type": understood.and_then(|understood| said_as(&understood.document_type)),
        "superseded": facts.superseded,
    });
    match fields {
        Value::Object(fields) => fields,
        _ => Map::new(),
    }
}

fn embedded_fields(passage: &Passage, shared: &Map<String, Value>) -> Map<String, Value> {
    let mut fields = match serde_json::to_value(&passage.place) {
        Ok(Value::Object(place)) => place,
        _ => Map::new(),
    };
    fields.extend(shared.clone());
    fields.insert(TEXT_FIELD.to_owned(), json!(passage.text));
    fields
}

fn read_from_its_own_file(name: &str) -> bool {
    !name.rsplit_once('.').is_some_and(|(_, ending)| READ_FROM_A_DIGEST.iter().any(|digested| ending.trim().eq_ignore_ascii_case(digested)))
}

fn content_hash_of(entry: Entry<'_>) -> Option<String> {
    read_from_its_own_file(entry.name).then(|| format!("sha256:{}", hex::encode(&entry.sha256.0)))
}

fn passage_fields(passage: &Passage, ordinal: usize, id: Uuid, content_hash: Option<&str>, shared: &Map<String, Value>) -> Map<String, Value> {
    let mut fields = embedded_fields(passage, shared);
    if let Some(content_hash) = content_hash {
        fields.insert(CONTENT_HASH_FIELD.to_owned(), json!(content_hash));
    }
    fields.insert("text_stem".to_owned(), json!(passage.text));
    fields.insert("chunk_id".to_owned(), json!(id.to_string()));
    fields.insert("reading_order".to_owned(), json!(passage.page));
    fields.insert("chunk_ordinal".to_owned(), json!(ordinal));
    fields.insert("paragraph_refs".to_owned(), json!(paragraph_refs(&passage.text)));
    if let Some(changes) = &passage.changes {
        fields.insert("change_marks".to_owned(), json!(changes.marks));
        fields.insert("changes_against".to_owned(), json!(changes.against));
    }
    fields
}

fn differences(described: &CollectionInfo, dense_size: u64, fingerprint: &str) -> Vec<String> {
    let mut differences = Vec::new();
    let config = described.config.as_ref();
    let params = config.and_then(|config| config.params.as_ref());
    let dense = match params.and_then(|params| params.vectors_config.as_ref()).and_then(|vectors| vectors.config.as_ref()) {
        Some(Config::ParamsMap(named)) => named.map.get(DENSE).map(|dense| (dense.size, dense.distance)),
        _ => None,
    };
    if dense != Some((dense_size, Distance::Cosine as i32)) {
        differences.push(format!("the vector {DENSE} is {dense:?}, wanted cosine of size {dense_size}"));
    }
    let modifier = params.and_then(|params| params.sparse_vectors_config.as_ref()).and_then(|sparse| sparse.map.get(LEXICAL)).map(|lexical| lexical.modifier);
    if modifier != Some(Some(Modifier::Idf as i32)) {
        differences.push(format!("the sparse vector {LEXICAL} with IDF is missing"));
    }
    let strict = config
        .and_then(|config| config.strict_mode_config.as_ref())
        .map(|strict| (strict.enabled, strict.unindexed_filtering_retrieve, strict.unindexed_filtering_update));
    if strict != Some((Some(true), Some(false), Some(false))) {
        differences.push(format!("strict mode is {strict:?}"));
    }
    let stored = stored_metadata(described, FINGERPRINT).and_then(|stored| stored.as_str().cloned());
    if stored.as_deref() != Some(fingerprint) {
        differences.push(format!("it was written with the embedding {stored:?}, this writer embeds with {fingerprint}"));
    }
    for (field, kind, params) in wanted_fields() {
        let index = described.payload_schema.get(field);
        let same_type = index.is_some_and(|index| index.data_type == stored_type(kind) as i32);
        let same_params = params.is_none() || index.and_then(|index| index.params.as_ref()).and_then(|stored| stored.index_params.as_ref()) == params.as_ref();
        if !same_type || !same_params {
            differences.push(format!("the payload index {field} is missing or built differently"));
        }
    }
    differences
}

fn stored_metadata<'a>(described: &'a CollectionInfo, key: &str) -> Option<&'a qdrant_client::qdrant::Value> {
    let metadata = &described.config.as_ref()?.metadata;
    metadata.get(key).or_else(|| metadata.get(&format!("{LEGACY_METADATA_PREFIX}{key}")))
}

fn bm25_options(described: &CollectionInfo) -> HashMap<String, qdrant_client::qdrant::Value> {
    let mut options: HashMap<String, qdrant_client::qdrant::Value> =
        [("language".to_owned(), STEMMER_LANGUAGE.into()), ("ascii_folding".to_owned(), true.into())].into();
    let length = stored_metadata(described, BM25_LENGTH).and_then(|length| length.as_struct());
    for (key, value) in length.into_iter().flat_map(|length| &length.fields) {
        if ["k", "b", "avg_len"].contains(&key.as_str()) {
            options.insert(key.clone(), value.clone());
        }
    }
    options
}

#[cfg(test)]
mod index_rules {
    use super::*;

    #[test]
    fn passage_id_is_the_one_python_derives() {
        let file_version = hex::encode(Sha256::digest(b"%PDF-example"));
        let id = passage_id("proj_example", "8f2b6c1e-0000-4000-8000-000000000001", &file_version, 0, "Seite eins.");
        assert_eq!(id.to_string(), "ef451ea9-4596-5267-8e1b-6d63c65bdd1a");
    }

    #[test]
    fn fingerprint_is_the_one_python_derives() {
        assert_eq!(embed_fingerprint("openai/text-embedding-3-large", "https://openrouter.ai/api/v1/"), "5856831d5cc5ecf7");
    }

    #[test]
    fn scopes_go_to_the_collection_python_reads() {
        for office in ["proj_9c", "s_chat", "office_shelf_org_1", "archiv_org_1", "personal_org__user"] {
            assert_eq!(Collection::of(office), Collection::Office, "{office}");
        }
        for corpus in ["base_corpus", "Proj_upper"] {
            assert_eq!(Collection::of(corpus), Collection::Corpus, "{corpus}");
        }
    }

    #[test]
    fn paragraph_refs_follow_the_python_pattern() {
        assert_eq!(paragraph_refs("nach § 3a und §§ 12.1 sowie §3abs, wieder § 3A"), ["§ 3a", "§ 12.1", "§ 3"]);
        assert_eq!(paragraph_refs("ohne Verweis"), Vec::<String>::new());
    }

    #[test]
    fn folder_ancestors_are_folded_prefixes() {
        assert_eq!(folder_ancestors("/Brandschutz/Fluchtwege/"), ["brandschutz", "brandschutz/fluchtwege"]);
        assert_eq!(folder_ancestors("Hauptstraße 3"), ["hauptstrasse 3"]);
        assert_eq!(folder_ancestors(""), Vec::<String>::new());
    }

    #[test]
    fn every_payload_index_is_named_once() {
        let names: BTreeSet<&str> = wanted_fields().into_iter().map(|(field, _, _)| field).collect();
        assert_eq!(names.len(), 74);
        assert_eq!(wanted_fields().len(), 74);
    }

    #[test]
    fn a_kept_vector_is_compared_on_every_field_a_passage_is_embedded_with() {
        let heading = passages::Heading { id: "3".to_owned(), ids: Vec::new(), title: "Löschwasser".to_owned(), path: "3 Löschwasser".to_owned(), depth: 1 };
        let pages = passages::Pages { first: 2, last: 3 };
        let region = passages::Region { kind: "floor_plan".to_owned(), scale: Some("1:100".to_owned()), data: "{}".to_owned(), index: 0, of: 1 };
        let caption = passages::Caption { id: "T1".to_owned(), title: "Räume".to_owned() };
        let places = [
            passages::Place::Page { page: 1 },
            passages::Place::OutsideClauses { page: 1 },
            passages::Place::Clause { pages, heading: heading.clone() },
            passages::Place::Section { pages, order: 1, part: 0, heading: Some(heading) },
            passages::Place::CaptionedTable { pages, caption, part: 0 },
            passages::Place::Table { page: 1, index: 0, part: None, home: None },
            passages::Place::Drawing { page: 4, region },
        ];
        for place in places {
            let embedded = Passage { text: "Die Löschwasserversorgung erfolgt über den Hydranten.".to_owned(), page: 1, place, changes: None }
                .embedded("Plan.pdf", Some("plan"));
            let header = embedded.split("\n\n").next().unwrap_or_default();
            for field in header.lines().filter_map(|line| line.split_once(": ").map(|(field, _)| field)) {
                assert!(EMBEDDED_FROM.contains(&field), "{field} is part of what a passage is embedded from, so a vector kept for it is compared on it");
            }
        }
    }

    #[test]
    fn a_vector_is_not_kept_for_a_heading_that_names_other_clauses() {
        let under = |ids: &[&str]| {
            let ids = ids.iter().map(|id| (*id).to_owned()).collect();
            let heading = passages::Heading { id: "2.1".to_owned(), ids, title: "Wände".to_owned(), path: "2.1 Wände".to_owned(), depth: 1 };
            let place = passages::Place::Clause { pages: passages::Pages { first: 1, last: 1 }, heading };
            embedded_from(&embedded_fields(&Passage { text: "Die Wände.".to_owned(), page: 1, place, changes: None }, &Map::new()))
        };
        assert_eq!(under(&["2.1", "2.2"]), under(&["2.1", "2.2"]));
        assert_ne!(under(&["2.1", "2.2"]), under(&["2.1", "2.3"]), "the header names every clause of the heading");
    }

    #[test]
    fn a_passage_names_the_version_it_was_read_from_as_documents_name_it() -> Result<(), Box<dyn std::error::Error>> {
        let (org, scope, facts) = (Org::parse("org_example")?, Scope::parse("proj_example")?, Facts::default());
        let sha256 = Digest(Sha256::digest(b"%PDF-example").to_vec());
        let entry = Entry {
            id: DocumentId(Uuid::nil()),
            org: &org,
            scope: &scope,
            name: "Plan.pdf",
            folder: "",
            size: 1,
            sha256: &sha256,
            facts: &facts,
            learned: None,
        };
        let passage = Passage { text: "Der erste Rettungsweg fuehrt ins Freie.".to_owned(), page: 1, place: passages::Place::Page { page: 1 }, changes: None };
        let content_hash = format!("sha256:{}", hex::encode(&sha256.0));
        let fields = passage_fields(&passage, 0, Uuid::nil(), Some(content_hash.as_str()), &written(document_fields(entry, 0)));
        assert_eq!(fields.get(CONTENT_HASH_FIELD), Some(&json!(content_hash)));
        assert!(!document_fields(entry, 0).contains_key(CONTENT_HASH_FIELD), "a declaration restamps document fields onto passages read from an older version");
        Ok(())
    }

    #[test]
    fn a_passage_of_a_change_list_carries_its_marks_and_the_edition_they_are_against() {
        let mark = passages::Mark { start: 4, end: 9, kind: passages::Kind::Content };
        let changes = passages::Changes { against: Some("Ausgabe April 2019".to_owned()), marks: vec![mark] };
        let marked = Passage { text: "Die Module.".to_owned(), page: 1, place: passages::Place::Page { page: 1 }, changes: Some(changes) };
        let fields = passage_fields(&marked, 0, Uuid::nil(), None, &Map::new());
        assert_eq!(fields.get("change_marks"), Some(&json!([{"start": 4, "end": 9, "kind": "content"}])));
        assert_eq!(fields.get("changes_against"), Some(&json!("Ausgabe April 2019")));
        let plain = Passage { changes: None, ..marked };
        let fields = passage_fields(&plain, 0, Uuid::nil(), None, &Map::new());
        assert!(!fields.contains_key("change_marks") && !fields.contains_key("changes_against"));
    }

    #[test]
    fn a_model_read_from_its_digest_names_no_content_hash_of_its_version() {
        assert!(!read_from_its_own_file("Bestand.IFC"), "an IFC model is indexed from its digest, whose hash no version of the model carries");
        assert!(read_from_its_own_file("Plan.pdf"));
        assert!(read_from_its_own_file("notiz"));
    }

    #[test]
    fn facts_read_what_they_write() -> Result<(), Box<dyn std::error::Error>> {
        let facts: Facts = serde_json::from_value(json!({
            "licence": "public_restricted", "quote_limit": 300, "country": "AT", "released": true,
            "project": { "facts": { "federal_state": "wien", "building_class": [4, 2] }, "status": "active" },
            "added": "2026-10-19T10:49:00Z",
            "filed_mail": true, "mail_thread": { "latest_sent_at": "2026-10-18T07:30:00Z", "message_count": 3, "locale": "en" },
            "mail_origin": { "sent_at": "2026-10-18T07:30:00Z", "sender_trust": "external_unverified", "from_domain": "example.com" },
        }))?;
        assert_eq!(serde_json::from_value::<Facts>(serde_json::to_value(&facts)?)?, facts);
        assert_eq!(facts.mail_thread.as_ref().and_then(|thread| thread.message_count), Some(3));
        assert_eq!(facts.mail_origin.as_ref().and_then(|origin| origin.from_domain.as_deref()), Some("example.com"));
        assert!(serde_json::from_value::<Facts>(json!({ "country": "at" })).is_err());
        assert!(serde_json::from_value::<Facts>(json!({ "quote_limit": 0 })).is_err());
        Ok(())
    }
}
