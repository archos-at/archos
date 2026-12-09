use super::caller::Caller;
use super::refusal::Refusal;
use super::wire::{Form, InForm, Link, LinkWanted, PdfWanted, Refused, ZipWanted};
use super::zip::{self, Entry, LARGEST_ENTRY};
use super::{App, UNKNOWN_MEDIA};
use crate::domain::{File, FileId};
use crate::read::form::{FormError, Original};
use crate::storage::link::{LONGEST_SECONDS, Served};
use crate::storage::store::StoreError;
use axum::Json;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::header::{ACCEPT_RANGES, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, RANGE};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use std::collections::HashSet;
use std::ops::Range;
use std::sync::Arc;
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

const PDF: &str = "application/pdf";
const ZIP: &str = "application/zip";
const LOOSE_MOST: usize = 64 << 20;
pub(super) const PACKED_AT_ONCE: usize = 10_000;
pub(super) const LONGEST_PATH: usize = 1024;

#[utoipa::path(
    get,
    path = "/v1/files/{id}/bytes",
    params(("id" = Uuid, Path), InForm, ("range" = Option<String>, Header, description = "one range of bytes, e.g. bytes=0-1023")),
    responses(
        (status = 200, body = Vec<u8>, content_type = "application/octet-stream"),
        (status = 206, body = Vec<u8>, content_type = "application/octet-stream"),
        (status = "default", body = Refused),
    )
)]
pub(super) async fn bytes(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(id): Path<Uuid>,
    Query(wanted): Query<InForm>,
    headers: HeaderMap,
) -> Result<Response, Refusal> {
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let (key, media) = form_of(&app, &file, wanted.form).await?;
    let size = if key == file.key { u64::try_from(file.size).unwrap_or_default() } else { app.store.size(&key).await?.ok_or(FormError::NoSuchForm)? };
    let asked = headers.get(RANGE).and_then(|value| value.to_str().ok());
    let Some(part) = asked.and_then(|asked| range(asked, size)) else {
        let whole = app.store.stream(&key).await?;
        return Ok(([(CONTENT_TYPE, media), (CONTENT_LENGTH, size.to_string()), (ACCEPT_RANGES, "bytes".to_owned())], Body::from_stream(whole)).into_response());
    };
    let part = part.ok_or(Refusal::NotInRange { size })?;
    let (first, last) = (part.start, part.end - 1);
    let piece = app.store.part(&key, part).await?;
    let described = [
        (CONTENT_TYPE, media),
        (CONTENT_LENGTH, (last - first + 1).to_string()),
        (ACCEPT_RANGES, "bytes".to_owned()),
        (CONTENT_RANGE, format!("bytes {first}-{last}/{size}")),
    ];
    Ok((StatusCode::PARTIAL_CONTENT, described, Body::from_stream(piece)).into_response())
}

fn range(asked: &str, size: u64) -> Option<Option<Range<u64>>> {
    let (first, last) = asked.trim().strip_prefix("bytes=")?.split_once('-')?;
    let (first, last) = (first.trim(), last.trim());
    let parsed = |text: &str| text.parse::<u64>().ok();
    let part = match (first.is_empty(), last.is_empty()) {
        (true, false) => {
            let tail = parsed(last)?;
            (tail > 0 && size > 0).then(|| size.saturating_sub(tail)..size)
        }
        (false, _) => {
            let first = parsed(first)?;
            let last = if last.is_empty() { size.saturating_sub(1) } else { parsed(last)?.min(size.saturating_sub(1)) };
            (first < size && first <= last).then(|| first..last + 1)
        }
        (true, true) => return None,
    };
    Some(part)
}

async fn form_of(app: &App, file: &File, form: Form) -> Result<(String, String), Refusal> {
    Ok(match form {
        Form::Original => (file.key.clone(), file.media.clone()),
        Form::Pdf => (app.forms.pdf_at(&app.db, &app.store, Original::from(file)).await?, PDF.to_owned()),
    })
}

#[utoipa::path(post, path = "/v1/files/{id}/link", params(("id" = Uuid, Path)), request_body = LinkWanted, responses((status = 200, body = Link), (status = "default", body = Refused)))]
pub(super) async fn link(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>, Json(wanted): Json<LinkWanted>) -> Result<Json<Link>, Refusal> {
    if !(1..=LONGEST_SECONDS).contains(&wanted.seconds) {
        return Err(Refusal::BadLifetime);
    }
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let (key, media) = form_of(&app, &file, wanted.form).await?;
    let now = OffsetDateTime::now_utc().replace_nanosecond(0).unwrap_or(OffsetDateTime::now_utc());
    let served = Served { key: &key, name: &wanted.name, inline: wanted.inline, media: &media, seconds: wanted.seconds };
    Ok(Json(Link { url: app.signer.link(served).await?.into(), expires: now + Duration::seconds(i64::from(wanted.seconds)) }))
}

#[utoipa::path(post, path = "/v1/pdf", params(PdfWanted), request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 200, body = Vec<u8>, content_type = "application/pdf"), (status = "default", body = Refused)))]
pub(super) async fn pdf(State(app): State<Arc<App>>, _: Caller, Query(wanted): Query<PdfWanted>, headers: HeaderMap, body: Body) -> Result<Response, Refusal> {
    let media = headers.get(CONTENT_TYPE).and_then(|value| value.to_str().ok()).unwrap_or(UNKNOWN_MEDIA).to_owned();
    let bytes = async { axum::body::to_bytes(body, LOOSE_MOST).await.map_err(|_| Refusal::from(StoreError::TooLarge(LOOSE_MOST as u64))) };
    let pdf = app.forms.loose(&wanted.name, &media, bytes).await?;
    Ok(([(CONTENT_TYPE, PDF)], pdf).into_response())
}

#[utoipa::path(post, path = "/v1/zip", request_body = ZipWanted, responses((status = 200, body = Vec<u8>, content_type = "application/zip"), (status = "default", body = Refused)))]
pub(super) async fn zip(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<ZipWanted>) -> Result<Response, Refusal> {
    let mut paths = HashSet::new();
    let fits = |path: &str| {
        let parts_fit = path.split('/').all(|part| !part.is_empty() && part != "." && part != "..");
        path.len() <= LONGEST_PATH && parts_fit && !path.contains('\\') && !path.chars().any(char::is_control)
    };
    let files_fit = wanted.entries.iter().all(|entry| fits(&entry.path) && paths.insert(&entry.path));
    let directories_fit = wanted.directories.iter().all(|directory| fits(directory) && paths.insert(directory));
    if wanted.entries.is_empty() || wanted.entries.len() + wanted.directories.len() > PACKED_AT_ONCE || !files_fit || !directories_fit {
        return Err(Refusal::BadEntries);
    }
    let ids: Vec<FileId> = wanted.entries.iter().map(|entry| entry.file).collect::<HashSet<_>>().into_iter().collect();
    let found = app.db.files(&caller.org, &ids).await?;
    if found.len() != ids.len() {
        return Err(Refusal::NoSuchFile);
    }
    if found.iter().any(|file| u64::try_from(file.size).is_ok_and(|size| size > LARGEST_ENTRY)) {
        return Err(StoreError::TooLarge(LARGEST_ENTRY).into());
    }
    let key_of = |id: FileId| found.iter().find(|file| file.id == id).map(|file| file.key.clone()).unwrap_or_default();
    let entries = wanted.entries.into_iter().map(|entry| Entry { key: key_of(entry.file), path: entry.path }).collect();
    Ok(([(CONTENT_TYPE, ZIP)], Body::from_stream(zip::packed(app.store.clone(), wanted.directories, entries))).into_response())
}
