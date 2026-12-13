use super::answer::{Answered, Binary, FileBytes, Octets, Pdf, Zip};
use super::body::Json;
use super::caller::Caller;
use super::refusal::{NotFound, NotInRange, Refusal, Refuses, TooLarge, Unprocessable};
use super::values::{FileAt, RangeAsked};
use super::wire::{Form, InForm, Link, LinkWanted, PdfWanted, ZipWanted};
use super::zip::{self, Entry, LARGEST_ENTRY};
use super::{App, UNKNOWN_MEDIA};
use crate::domain::{File, FileId};
use crate::read::form::{FormError, Original};
use crate::storage::link::Served;
use crate::storage::store::StoreError;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::http::header::CONTENT_TYPE;
use std::collections::HashSet;
use std::ops::Range;
use std::sync::Arc;
use time::{Duration, OffsetDateTime};

const PDF: &str = "application/pdf";
const LOOSE_MOST: usize = 64 << 20;
pub(super) const PACKED_AT_ONCE: usize = 10_000;

#[utoipa::path(get, path = "/v1/files/{id}/bytes", params(FileAt, InForm, RangeAsked))]
pub(super) async fn bytes(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(at): Path<FileAt>,
    Query(wanted): Query<InForm>,
    asked: RangeAsked,
) -> Result<FileBytes, Refuses<(NotFound, NotInRange, Unprocessable)>> {
    let file = app.db.file(&caller.org, at.id).await?.ok_or(Refusal::NoSuchFile)?;
    let (key, media) = form_of(&app, &file, wanted.form).await?;
    let size = if key == file.key { u64::try_from(file.size).unwrap_or_default() } else { app.store.size(&key).await?.ok_or(FormError::NoSuchForm)? };
    let Some(part) = asked.range.and_then(|asked| range(&asked, size)) else {
        let whole = app.store.stream(&key).await?;
        return Ok(FileBytes::Whole { media, size, body: Body::from_stream(whole) });
    };
    let part = part.ok_or(Refusal::NotInRange { size })?;
    let (first, last) = (part.start, part.end - 1);
    let piece = app.store.part(&key, part).await?;
    Ok(FileBytes::Part { media, first, last, size, body: Body::from_stream(piece) })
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

#[utoipa::path(post, path = "/v1/files/{id}/link", params(FileAt))]
pub(super) async fn link(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(at): Path<FileAt>,
    Json(wanted): Json<LinkWanted>,
) -> Result<Answered<Link>, Refuses<(NotFound, Unprocessable)>> {
    let file = app.db.file(&caller.org, at.id).await?.ok_or(Refusal::NoSuchFile)?;
    let (key, media) = form_of(&app, &file, wanted.form).await?;
    let now = OffsetDateTime::now_utc().replace_nanosecond(0).unwrap_or(OffsetDateTime::now_utc());
    let seconds = wanted.seconds.get();
    let served = Served { key: &key, name: &wanted.name, inline: wanted.inline, media: &media, seconds };
    Ok(Answered(Link { url: app.signer.link(served).await?.into(), expires: now + Duration::seconds(i64::from(seconds)) }))
}

#[utoipa::path(post, path = "/v1/pdf", params(PdfWanted), request_body(content = inline(Octets), content_type = "application/octet-stream"))]
pub(super) async fn pdf(
    State(app): State<Arc<App>>,
    _: Caller,
    Query(wanted): Query<PdfWanted>,
    headers: HeaderMap,
    body: Body,
) -> Result<Binary<Pdf>, Refuses<(NotFound, TooLarge, Unprocessable)>> {
    let media = headers.get(CONTENT_TYPE).and_then(|value| value.to_str().ok()).unwrap_or(UNKNOWN_MEDIA).to_owned();
    let bytes = async { axum::body::to_bytes(body, LOOSE_MOST).await.map_err(|_| Refusal::from(StoreError::TooLarge(LOOSE_MOST as u64))) };
    Ok(Binary::of(app.forms.loose(&wanted.name, &media, bytes).await?))
}

#[utoipa::path(post, path = "/v1/zip")]
pub(super) async fn zip(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<ZipWanted>) -> Result<Binary<Zip>, Refuses<(NotFound, TooLarge)>> {
    let mut paths = HashSet::new();
    let distinct = wanted.entries.iter().map(|entry| &entry.path).chain(&wanted.directories).all(|path| paths.insert(path));
    if wanted.entries.is_empty() || wanted.entries.len() + wanted.directories.len() > PACKED_AT_ONCE || !distinct {
        return Err(Refusal::BadEntries.into());
    }
    let ids: Vec<FileId> = wanted.entries.iter().map(|entry| entry.file).collect::<HashSet<_>>().into_iter().collect();
    let found = app.db.files(&caller.org, &ids).await?;
    if found.len() != ids.len() {
        return Err(Refusal::NoSuchFile.into());
    }
    if found.iter().any(|file| u64::try_from(file.size).is_ok_and(|size| size > LARGEST_ENTRY)) {
        return Err(StoreError::TooLarge(LARGEST_ENTRY).into());
    }
    let key_of = |id: FileId| found.iter().find(|file| file.id == id).map(|file| file.key.clone()).unwrap_or_default();
    let entries = wanted.entries.into_iter().map(|entry| Entry { key: key_of(entry.file), path: entry.path.into() }).collect();
    let directories = wanted.directories.into_iter().map(String::from).collect();
    Ok(Binary::of(Body::from_stream(zip::packed(app.store.clone(), directories, entries))))
}
