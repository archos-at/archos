use super::App;
use super::caller::Caller;
use super::refusal::Refusal;
use super::wire::{PageWords, Pages, PagesWanted, Part, PictureWanted, Refused};
use crate::domain::{FileId, PageText};
use crate::read::form::Original;
use crate::read::picture::{self, PictureError};
use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::header::CONTENT_TYPE;
use axum::response::{IntoResponse, Response};
use std::sync::Arc;
use uuid::Uuid;

const PAGES_AT_ONCE: i32 = 200;
const JPEG: &str = "image/jpeg";

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}", params(("id" = Uuid, Path), ("number" = i32, Path)), responses((status = 200, body = PageText), (status = "default", body = Refused)))]
pub(super) async fn page(State(app): State<Arc<App>>, caller: Caller, Path((id, number)): Path<(Uuid, i32)>) -> Result<Json<PageText>, Refusal> {
    app.db.page(&caller.org, FileId(id), number).await?.map(Json).ok_or(Refusal::NoSuchFile)
}

#[utoipa::path(get, path = "/v1/files/{id}/pages", params(("id" = Uuid, Path), PagesWanted), responses((status = 200, body = Pages), (status = "default", body = Refused)))]
pub(super) async fn pages(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(id): Path<Uuid>,
    Query(wanted): Query<PagesWanted>,
) -> Result<Json<Pages>, Refusal> {
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let (from, limit) = (wanted.from.unwrap_or(1), wanted.limit.unwrap_or(PAGES_AT_ONCE).clamp(1, PAGES_AT_ONCE));
    Ok(Json(Pages { count: file.pages, pages: app.db.pages(file.id, from, limit).await? }))
}

fn page_number(number: i32) -> Result<u32, PictureError> {
    u32::try_from(number).ok().filter(|number| *number > 0).ok_or(PictureError::NoSuchPage(0))
}

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}/picture", params(("id" = Uuid, Path), ("number" = i32, Path), PictureWanted, Part), responses((status = 200, body = Vec<u8>, content_type = "image/jpeg"), (status = "default", body = Refused)))]
pub(super) async fn picture(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path((id, number)): Path<(Uuid, i32)>,
    Query(wanted): Query<PictureWanted>,
    Query(part): Query<Part>,
) -> Result<Response, Refusal> {
    let part = part.shares()?;
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let drawn = picture::page(app.drawing(), Original::from(&file), page_number(number)?, part, wanted.long_side).await?;
    Ok(([(CONTENT_TYPE, JPEG)], drawn).into_response())
}

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}/words", params(("id" = Uuid, Path), ("number" = i32, Path), Part), responses((status = 200, body = PageWords), (status = "default", body = Refused)))]
pub(super) async fn page_words(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path((id, number)): Path<(Uuid, i32)>,
    Query(part): Query<Part>,
) -> Result<Json<PageWords>, Refusal> {
    let part = part.shares()?;
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let read = picture::words(app.drawing(), Original::from(&file), page_number(number)?, part).await?;
    Ok(Json(read.into()))
}

#[utoipa::path(get, path = "/v1/files/{id}/thumbnail", params(("id" = Uuid, Path)), responses((status = 200, body = Vec<u8>, content_type = "image/jpeg"), (status = "default", body = Refused)))]
pub(super) async fn thumbnail(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<Response, Refusal> {
    let file = app.db.file(&caller.org, FileId(id)).await?.ok_or(Refusal::NoSuchFile)?;
    let drawn = picture::thumbnail(app.drawing(), Original::from(&file)).await?;
    Ok(([(CONTENT_TYPE, JPEG)], drawn).into_response())
}
