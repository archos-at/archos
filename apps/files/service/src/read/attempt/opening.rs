use super::trouble::{admitted, database_trouble, form_trouble, joined};
use super::{Hands, dependency, recovered};
use crate::domain::{Document, Failure, File, Org, Outcome, Waiting};
use crate::read::capture::{Capture, capture};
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
    pub(super) capture: Option<Capture>,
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
    match kind {
        Kind::Pdf => opened_pdf(document, hands, bytes, Vec::new()).await,
        Kind::Form { notes } => {
            let noting = tokio::task::spawn_blocking(move || if notes { kind::notes(&bytes) } else { Vec::new() });
            let notes = joined(document, noting.await)?;
            let file = hands.db.file(&document.org, document.file).await.map_err(|error| database_trouble(document, &error))?;
            let form = pdf_form(hands, own_key, &file.ok_or(Outcome::Failed(Failure::BytesMissing))?).await?;
            opened_pdf(document, hands, form, notes).await
        }
        Kind::Image => opened_picture(bytes).map_err(Outcome::Failed),
        Kind::Text => {
            let name = document.name.clone();
            unpictured(document, bytes, move |bytes| Ok(kind::text_pages(&name, bytes))).await
        }
        Kind::Sheet => unpictured(document, bytes, |bytes| kind::sheet_pages(bytes).ok_or(Failure::Unreadable)).await,
    }
}

async fn unpictured(document: &Document, bytes: Held, read: impl FnOnce(&[u8]) -> Result<Vec<Page>, Failure> + Send + 'static) -> Result<Opened, Outcome> {
    let opening = tokio::task::spawn_blocking(move || {
        read(&bytes).map(|pages| Opened { count: pages.len(), pages, pictures: Pictures::None, bytes: Some(bytes), capture: None })
    });
    joined(document, opening.await)?.map_err(Outcome::Failed)
}

fn opened_picture(bytes: Held) -> Result<Opened, Failure> {
    let (width, height) = Raster::dimensions(&bytes).map_err(|_| Failure::Unreadable)?;
    let ink = Ink { pictures: 1, picture_cover: 1.0, largest_picture_long_side: width.max(height), ..Ink::default() };
    let page = Page { number: 1, width: width as f32, height: height as f32, blocks: Vec::new(), ink };
    let capture = capture(&bytes);
    Ok(Opened { pages: vec![page], count: 1, pictures: Pictures::Picture(Arc::new(bytes)), bytes: None, capture })
}

async fn opened_pdf(document: &Document, hands: &Hands, bytes: Held, notes: Vec<(u32, String)>) -> Result<Opened, Outcome> {
    let opening = tokio::task::spawn_blocking(move || {
        Pdf::open(bytes).map_err(|error| match error {
            OpenError::Encrypted => Failure::Encrypted,
            OpenError::Invalid => Failure::Unreadable,
            OpenError::TooManyPages(_) => Failure::Unsupported,
        })
    });
    let pdf = Arc::new(joined(document, opening.await)?.map_err(Outcome::Failed)?);
    let reading = Arc::clone(&pdf);
    let (pages, _read) = admitted(document, hands.understander.room.run(pdf.reading_bytes(), move || reading.pages()).await)?;
    let count = pages.len();
    let mut pages: Vec<Page> = pages.into_iter().filter_map(|page| page.inspect_err(|error| warn!(%error, "a page of the PDF cannot be read")).ok()).collect();
    kind::with_notes(&mut pages, notes);
    Ok(Opened { pages, count, pictures: Pictures::Pdf(pdf), bytes: None, capture: None })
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
