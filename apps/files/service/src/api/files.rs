use super::caller::{Caller, Who};
use super::refusal::Refusal;
use super::wire::{OldObject, Refused, Upload, Usage};
use super::{App, PLATFORM, UNKNOWN_MEDIA};
use crate::domain::{self, Admission, Admitted, File, FileId, Home, Org};
use crate::storage::db::DbError;
use crate::storage::store::{Kept, Store, StoreError};
use axum::Json;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::header::{CONTENT_LENGTH, CONTENT_TYPE};
use axum::http::{HeaderMap, StatusCode};
use std::sync::Arc;
use tracing::warn;
use uuid::Uuid;

const LEGACY_OFFICE_KEYS: &str = "org";
const LEGACY_CORPUS_KEYS: &str = "base-corpus";

#[utoipa::path(put, path = "/v1/files/{id}", params(("id" = Uuid, Path), Upload), request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 201, body = File), (status = "default", body = Refused)))]
pub(super) async fn upload(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(id): Path<Uuid>,
    Query(wanted): Query<Upload>,
    headers: HeaderMap,
    body: Body,
) -> Result<(StatusCode, Json<File>), Refusal> {
    if caller.who != Who::Web && (wanted.adopt.is_some() || wanted.adopt_bucket.is_some()) {
        return Err(Refusal::NotThisCaller);
    }
    let id = FileId(id);
    let home = Home::parse(&wanted.home)?;
    let adopted = match (&wanted.adopt, wanted.from, wanted.adopt_bucket.as_deref()) {
        (None, _, None) => None,
        (Some(key), None, bucket) => Some(adoptable(&app, &caller.org, key, bucket).await?),
        _ => return Err(Refusal::BadSource),
    };
    if let Some(refusal) = held(&app, &caller.org, id).await? {
        if let (Some(adopted), Refusal::AlreadyStored(stored)) = (&adopted, &refusal) {
            adopted.discard_if_holding(&stored.sha256).await;
        }
        return Err(refusal);
    }
    let header = |name| headers.get(name).and_then(|value| value.to_str().ok());
    let announced = header(CONTENT_LENGTH).and_then(|length| length.parse::<i64>().ok()).unwrap_or(0);
    if let Some(limit) = wanted.limit {
        let used = app.db.used(&caller.org).await?;
        if used + announced > limit {
            return Err(Refusal::OverLimit { used, limit });
        }
    }
    let key = format!("{}/{}/{}", caller.org.as_str(), id.0, Uuid::new_v4());
    let announced_media = || header(CONTENT_TYPE).unwrap_or(UNKNOWN_MEDIA).to_owned();
    let (kept, media) = match (wanted.from, &adopted) {
        (Some(source), _) => {
            let source = app.db.file(&caller.org, FileId(source)).await?.ok_or(Refusal::NoSuchFile)?;
            app.store.copy(&source.key, &key).await?;
            (Kept { size: source.size, sha256: source.sha256 }, source.media)
        }
        (None, Some(adopted)) => {
            let old = match adopted.store.stream(&adopted.key).await {
                Err(StoreError::Objects(object_store::Error::NotFound { .. })) => return Err(Refusal::NoSuchFile),
                other => other?,
            };
            (app.store.keep(&key, old, app.max_bytes).await?, announced_media())
        }
        (None, None) => (app.store.keep(&key, body.into_data_stream(), app.max_bytes).await?, announced_media()),
    };
    let admission = Admission { id, org: caller.org, home, media, size: kept.size, sha256: kept.sha256, key, limit: wanted.limit };
    let refused = match app.db.admit(&admission).await {
        Ok(Admitted::New(file)) => {
            if let Some(adopted) = &adopted {
                adopted.discard().await;
            }
            return Ok((StatusCode::CREATED, Json(file)));
        }
        Ok(Admitted::IdTaken) => held(&app, &admission.org, id).await?.unwrap_or(Refusal::IdInUse),
        Ok(Admitted::OverLimit { used }) => Refusal::OverLimit { used, limit: wanted.limit.unwrap_or(used) },
        Err(error) => error.into(),
    };
    if let Err(left) = app.store.discard(&admission.key).await {
        warn!(key = admission.key, error = %left, "a copy of a file that was not admitted stays in the store");
    }
    Err(refused)
}

#[utoipa::path(get, path = "/v1/adoptable", params(OldObject), responses((status = 204), (status = "default", body = Refused)))]
pub(super) async fn adoptable_object(State(app): State<Arc<App>>, caller: Caller, Query(old): Query<OldObject>) -> Result<StatusCode, Refusal> {
    if caller.who != Who::Web {
        return Err(Refusal::NotThisCaller);
    }
    let adopted = adoptable(&app, &caller.org, &old.key, old.bucket.as_deref()).await?;
    match adopted.store.size(&adopted.key).await? {
        Some(_) => Ok(StatusCode::NO_CONTENT),
        None => Err(Refusal::NoSuchFile),
    }
}

#[derive(Debug)]
struct Adopted {
    store: Store,
    key: String,
}

impl Adopted {
    async fn discard(&self) {
        if let Err(left) = self.store.discard(&self.key).await {
            warn!(bucket = self.store.bucket(), key = self.key, error = %left, "an adopted object stays where it was");
        }
    }

    async fn discard_if_holding(&self, sha256: &domain::Digest) {
        match self.store.digest(&self.key).await {
            Ok(held) if held == *sha256 => self.discard().await,
            Ok(_) => warn!(bucket = self.store.bucket(), key = self.key, "an object adopted into a stored file holds other bytes, so it stays"),
            Err(StoreError::Objects(object_store::Error::NotFound { .. })) => {}
            Err(unread) => warn!(bucket = self.store.bucket(), key = self.key, error = %unread, "an adopted object could not be read, so it stays"),
        }
    }
}

async fn adoptable(app: &App, org: &Org, key: &str, bucket: Option<&str>) -> Result<Adopted, Refusal> {
    let segments: Vec<&str> = key.split('/').collect();
    let inside = segments.iter().all(|segment| !matches!(*segment, "" | "." | ".."));
    let office_s = match segments.as_slice() {
        [LEGACY_OFFICE_KEYS, owner, _, ..] => *owner == org.as_str(),
        [LEGACY_CORPUS_KEYS, _, ..] => org.as_str() == PLATFORM,
        _ => false,
    };
    if !(inside && office_s) {
        return Err(Refusal::BadSource);
    }
    let shared = app.store.bucket();
    let store = match bucket {
        None => app.store.clone(),
        Some(named) if named == shared => app.store.clone(),
        Some(named) if named == app.tenant_buckets.of(org) => app.store.in_bucket(named)?,
        Some(_) => return Err(Refusal::BadSource),
    };
    if store.bucket() == shared && owned(app, key).await? {
        return Err(Refusal::BadSource);
    }
    Ok(Adopted { store, key: key.to_owned() })
}

async fn owned(app: &App, key: &str) -> Result<bool, DbError> {
    match key.split('/').nth(1).map(Uuid::parse_str) {
        Some(Ok(file)) => app.db.file_id_taken(FileId(file)).await,
        _ => Ok(false),
    }
}

async fn held(app: &App, org: &Org, id: FileId) -> Result<Option<Refusal>, DbError> {
    Ok(match app.db.file(org, id).await? {
        Some(stored) => Some(Refusal::AlreadyStored(Box::new(stored))),
        None if app.db.file_id_taken(id).await? => Some(Refusal::IdInUse),
        None => None,
    })
}

#[utoipa::path(get, path = "/v1/files/{id}", params(("id" = Uuid, Path)), responses((status = 200, body = File), (status = "default", body = Refused)))]
pub(super) async fn file(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<Json<File>, Refusal> {
    app.db.file(&caller.org, FileId(id)).await?.map(Json).ok_or(Refusal::NoSuchFile)
}

#[utoipa::path(delete, path = "/v1/files/{id}", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = Refused)))]
pub(super) async fn forget_file(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<StatusCode, Refusal> {
    if !app.db.forget_file(&caller.org, FileId(id)).await? {
        return Err(Refusal::NoSuchFile);
    }
    app.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(delete, path = "/v1/homes/{home}", params(("home" = String, Path)), responses((status = 204), (status = "default", body = Refused)))]
pub(super) async fn forget_home(State(app): State<Arc<App>>, caller: Caller, Path(home): Path<String>) -> Result<StatusCode, Refusal> {
    app.db.forget_home(&caller.org, &Home::parse(&home)?).await?;
    app.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(get, path = "/v1/usage", responses((status = 200, body = Usage), (status = "default", body = Refused)))]
pub(super) async fn usage(State(app): State<Arc<App>>, caller: Caller) -> Result<Json<Usage>, Refusal> {
    let homes = app.db.usage(&caller.org).await?;
    Ok(Json(Usage { bytes: homes.iter().map(|home| home.bytes).sum(), homes }))
}
