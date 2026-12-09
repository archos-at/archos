use super::trouble::{database_trouble, form_trouble, joined};
use super::{Hands, dependency, recovered};
use crate::domain::{Document, Failure, File, Org, Outcome, Waiting};
use crate::read::form::Original;
use crate::read::kind::{self, Kind};
use crate::read::understanding::Pictures;
use crate::storage::store::{Held, StoreError};
use reader::{Ink, OpenError, Page, Pdf, Raster};
use std::sync::Arc;
use tracing::warn;

#[derive(Debug)]
pub(super) struct Opened {
    pub(super) pages: Vec<Page>,
    pub(super) count: usize,
    pub(super) pictures: Pictures,
    pub(super) bytes: Option<Held>,
}

pub(super) async fn opened(document: &Document, hands: &Hands, own_key: Option<&Org>) -> Result<Opened, Outcome> {
    let bytes = hands.store.held(&document.key).await.map_err(|error| match error {
        StoreError::Objects(object_store::Error::NotFound { .. }) => Outcome::Failed(Failure::BytesMissing),
        error => {
            warn!(document = %document.id.0, %error, "file bytes could not be fetched");
            Outcome::Later(Waiting::StoreUnreachable)
        }
    })?;
    let kind = kind::of(&document.media, &document.name, &bytes).ok_or(Outcome::Failed(Failure::Unsupported))?;
    if let Kind::Form { notes } = kind {
        let noting = tokio::task::spawn_blocking(move || if notes { kind::notes(&bytes) } else { Vec::new() });
        let notes = joined(document, noting.await)?;
        let file = hands.db.file(&document.org, document.file).await.map_err(|error| database_trouble(document, &error))?;
        let form = pdf_form(hands, own_key, &file.ok_or(Outcome::Failed(Failure::BytesMissing))?).await?;
        let opening = tokio::task::spawn_blocking(move || opened_pdf(form, notes));
        return joined(document, opening.await)?.map_err(Outcome::Failed);
    }
    let name = document.name.clone();
    let opening = tokio::task::spawn_blocking(move || opened_as(kind, &name, bytes));
    joined(document, opening.await)?.map_err(Outcome::Failed)
}

fn opened_as(kind: Kind, name: &str, bytes: Held) -> Result<Opened, Failure> {
    let unpictured = |pages: Vec<Page>, bytes: Held| Opened { count: pages.len(), pages, pictures: Pictures::None, bytes: Some(bytes) };
    match kind {
        Kind::Pdf => opened_pdf(bytes, Vec::new()),
        Kind::Form { .. } => Err(Failure::Unsupported),
        Kind::Text => Ok(unpictured(kind::text_pages(name, &bytes), bytes)),
        Kind::Sheet => kind::sheet_pages(&bytes).map(|pages| unpictured(pages, bytes)).ok_or(Failure::Unreadable),
        Kind::Image => {
            let picture = Raster::decode(&bytes).map_err(|_| Failure::Unreadable)?;
            let ink = Ink { pictures: 1, picture_cover: 1.0, largest_picture_long_side: picture.width().max(picture.height()), ..Ink::default() };
            let page = Page { number: 1, width: picture.width() as f32, height: picture.height() as f32, blocks: Vec::new(), ink };
            Ok(Opened { pages: vec![page], count: 1, pictures: Pictures::Picture(Arc::new(picture)), bytes: Some(bytes) })
        }
    }
}

fn opened_pdf(bytes: Held, notes: Vec<(u32, String)>) -> Result<Opened, Failure> {
    let pdf = Pdf::open(bytes).map_err(|error| match error {
        OpenError::Encrypted => Failure::Encrypted,
        OpenError::Invalid => Failure::Unreadable,
        OpenError::TooManyPages(_) => Failure::Unsupported,
    })?;
    let pages = pdf.pages();
    let count = pages.len();
    let mut pages: Vec<Page> = pages.into_iter().filter_map(|page| page.inspect_err(|error| warn!(%error, "a page of the PDF cannot be read")).ok()).collect();
    kind::with_notes(&mut pages, notes);
    Ok(Opened { pages, count, pictures: Pictures::Pdf(Arc::new(pdf)), bytes: None })
}

async fn pdf_form(hands: &Hands, own_key: Option<&Org>, file: &File) -> Result<Held, Outcome> {
    let converter = dependency(Waiting::ConverterUnreachable, own_key);
    if let Some(waiting) = hands.breakers.first_open([&converter]) {
        return Err(Outcome::Later(waiting));
    }
    let form = hands.forms.pdf(&hands.db, &hands.store, Original::from(file)).await.map_err(|error| form_trouble(file, error))?;
    recovered(hands, [&converter]).await;
    Ok(form)
}
