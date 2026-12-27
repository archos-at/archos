use super::App;
use super::answer::{Answered, Binary, Jpeg};
use super::caller::Caller;
use super::refusal::{NotFound, Refusal, Refuses, Unprocessable};
use super::values::{FileAt, PageAt};
use super::wire::{PageWords, Pages, PagesWanted, Part, PictureWanted};
use crate::domain::PageText;
use crate::read::form::Original;
use crate::read::picture;
use axum::extract::{Path, Query, State};
use std::sync::Arc;

const PAGES_AT_ONCE: i32 = 200;

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}", params(PageAt))]
pub(super) async fn page(State(app): State<Arc<App>>, caller: Caller, Path(at): Path<PageAt>) -> Result<Answered<PageText>, Refuses<NotFound>> {
    Ok(app.db.page(&caller.org, at.id, at.number.row()).await?.map(Answered).ok_or(Refusal::NoSuchFile)?)
}

#[utoipa::path(get, path = "/v1/files/{id}/pages", params(FileAt, PagesWanted))]
pub(super) async fn pages(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(at): Path<FileAt>,
    Query(wanted): Query<PagesWanted>,
) -> Result<Answered<Pages>, Refuses<NotFound>> {
    let file = app.db.file(&caller.org, at.id).await?.ok_or(Refusal::NoSuchFile)?;
    let (from, limit) = (wanted.from.unwrap_or(1), wanted.limit.unwrap_or(PAGES_AT_ONCE).clamp(1, PAGES_AT_ONCE));
    Ok(Answered(Pages { count: file.pages, pages: app.db.pages(file.id, from, limit).await? }))
}

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}/picture", params(PageAt, PictureWanted, Part))]
pub(super) async fn picture(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(at): Path<PageAt>,
    Query(wanted): Query<PictureWanted>,
    Query(part): Query<Part>,
) -> Result<Binary<Jpeg>, Refuses<(NotFound, Unprocessable)>> {
    let part = part.shares()?;
    let file = app.db.file(&caller.org, at.id).await?.ok_or(Refusal::NoSuchFile)?;
    Ok(Binary::of(picture::page(app.drawing(), Original::from(&file), at.number.get(), part, wanted.long_side).await?))
}

#[utoipa::path(get, path = "/v1/files/{id}/pages/{number}/words", params(PageAt, Part))]
pub(super) async fn page_words(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(at): Path<PageAt>,
    Query(part): Query<Part>,
) -> Result<Answered<PageWords>, Refuses<(NotFound, Unprocessable)>> {
    let part = part.shares()?;
    let file = app.db.file(&caller.org, at.id).await?.ok_or(Refusal::NoSuchFile)?;
    let read = picture::words(app.drawing(), Original::from(&file), at.number.get(), part).await?;
    Ok(Answered(read.into()))
}

#[utoipa::path(get, path = "/v1/files/{id}/thumbnail", params(FileAt))]
pub(super) async fn thumbnail(State(app): State<Arc<App>>, caller: Caller, Path(at): Path<FileAt>) -> Result<Binary<Jpeg>, Refuses<(NotFound, Unprocessable)>> {
    let file = app.db.file(&caller.org, at.id).await?.ok_or(Refusal::NoSuchFile)?;
    Ok(Binary::of(picture::thumbnail(app.drawing(), Original::from(&file)).await?))
}
