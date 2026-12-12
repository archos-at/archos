use crate::api::TOKEN;
use crate::domain::{File, FileId};
use crate::outside::provider::Secret;
use crate::storage::db::{Db, DbError};
use crate::storage::store::{Held, Store, StoreError};
use bytes::Bytes;
use moka::future::Cache;
use reqwest::multipart::{Form as Fields, Part};
use reqwest::{Client, StatusCode, Url};
use std::fmt;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;
use tracing::warn;

const PDF_MAGIC: &[u8] = b"%PDF-";
const CONVERTED_WITHIN: Duration = Duration::from_secs(120);
const FAILURE_REMEMBERED: Duration = Duration::from_secs(300);
const MOST_REMEMBERED: u64 = 1000;
const OFFICE_ROUTE: &str = "forms/libreoffice/convert";
const DRAWING_ROUTE: &str = "v1/renditions/dxf";
const UNTYPED: [&str; 2] = ["", "application/octet-stream"];
const OFFICE: [(&str, &str); 14] = [
    ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"),
    ("application/vnd.ms-word.document.macroenabled.12", "docm"),
    ("application/msword", "doc"),
    ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"),
    ("application/vnd.ms-excel.sheet.macroenabled.12", "xlsm"),
    ("application/vnd.ms-excel", "xls"),
    ("application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx"),
    ("application/vnd.ms-powerpoint.presentation.macroenabled.12", "pptm"),
    ("application/vnd.ms-powerpoint", "ppt"),
    ("application/vnd.oasis.opendocument.text", "odt"),
    ("application/vnd.oasis.opendocument.spreadsheet", "ods"),
    ("application/vnd.oasis.opendocument.presentation", "odp"),
    ("application/rtf", "rtf"),
    ("text/rtf", "rtf"),
];
const DRAWING: [&str; 4] = ["image/vnd.dxf", "image/x-dxf", "application/dxf", "application/x-dxf"];
const PICTURE: [&str; 4] = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
const PICTURE_EXTENSIONS: [&str; 4] = ["png", "jpg", "jpeg", "webp"];
pub(crate) const PDF: &str = "application/pdf";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Pdf,
    Office(&'static str),
    Drawing,
    Picture,
    Other,
}

impl Kind {
    pub(crate) fn of(media: &str, name: Option<&str>) -> Self {
        let media = media.split(';').next().unwrap_or_default().trim().to_ascii_lowercase();
        let extension = name.and_then(|name| name.trim().rsplit_once('.')).map(|(_, extension)| extension.to_ascii_lowercase());
        let extension = extension.as_deref();
        let office = OFFICE.iter().find(|(named, own)| **named == media || Some(*own) == extension).map(|(_, own)| *own);
        let picture = PICTURE.contains(&media.as_str()) || extension.is_some_and(|extension| PICTURE_EXTENSIONS.contains(&extension));
        match () {
            () if media == PDF || extension == Some("pdf") => Self::Pdf,
            () if DRAWING.contains(&media.as_str()) || extension == Some("dxf") => Self::Drawing,
            () if office.is_some() => office.map_or(Self::Other, Self::Office),
            () if picture => Self::Picture,
            () => Self::Other,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Original<'a> {
    pub(crate) id: FileId,
    pub(crate) key: &'a str,
    pub(crate) media: &'a str,
}

impl<'a> From<&'a File> for Original<'a> {
    fn from(file: &'a File) -> Self {
        Self { id: file.id, key: &file.key, media: &file.media }
    }
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum FormError {
    #[error("this file has no PDF form")]
    NoSuchForm,
    #[error("no converter for this kind of file is configured ({0} is not set)")]
    NoConverter(&'static str),
    #[error("the converter could not make a PDF of this file")]
    Refused,
    #[error("the converter did not answer: {0}")]
    Unreachable(String),
    #[error(transparent)]
    Store(#[from] StoreError),
    #[error(transparent)]
    Db(#[from] DbError),
}

impl FormError {
    pub(crate) fn retold(&self) -> Self {
        match self {
            Self::NoSuchForm => Self::NoSuchForm,
            Self::NoConverter(setting) => Self::NoConverter(setting),
            Self::Refused => Self::Refused,
            Self::Unreachable(why) => Self::Unreachable(why.clone()),
            Self::Store(error) => Self::Unreachable(error.to_string()),
            Self::Db(error) => Self::Unreachable(error.to_string()),
        }
    }
}

impl From<Arc<FormError>> for FormError {
    fn from(shared: Arc<Self>) -> Self {
        Arc::try_unwrap(shared).unwrap_or_else(|shared| shared.retold())
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Converters {
    pub(crate) office: Option<Url>,
    pub(crate) drawing: Option<Url>,
    pub(crate) token: Secret,
    pub(crate) at_once: usize,
}

#[derive(Clone)]
pub(crate) struct Forms {
    http: Client,
    converters: Converters,
    converting: Arc<Semaphore>,
    making: Cache<FileId, ()>,
    failed: Cache<FileId, ()>,
}

impl fmt::Debug for Forms {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.debug_struct("Forms").field("converters", &self.converters).field("failed", &self.failed.entry_count()).finish_non_exhaustive()
    }
}

pub(crate) fn pdf_key(original: &str) -> String {
    format!("{original}.pdf")
}

impl Forms {
    pub(crate) fn new(converters: Converters) -> Result<Self, reqwest::Error> {
        let converting = Arc::new(Semaphore::new(converters.at_once));
        let failed = Cache::builder().max_capacity(MOST_REMEMBERED).time_to_live(FAILURE_REMEMBERED).build();
        Ok(Self { http: Client::builder().timeout(CONVERTED_WITHIN).build()?, converters, converting, making: Cache::new(MOST_REMEMBERED), failed })
    }

    pub(crate) async fn kind(&self, db: &Db, original: Original<'_>) -> Result<Kind, FormError> {
        let named = Kind::of(original.media, None);
        if named != Kind::Other || !UNTYPED.contains(&original.media.trim()) {
            return Ok(named);
        }
        Ok(Kind::of(original.media, db.name_of(original.id).await?.as_deref()))
    }

    pub(crate) async fn pdf(&self, db: &Db, store: &Store, original: Original<'_>) -> Result<Held, FormError> {
        let key = self.pdf_at(db, store, original).await?;
        Ok(store.held(&key).await?)
    }

    pub(crate) async fn pdf_at(&self, db: &Db, store: &Store, original: Original<'_>) -> Result<String, FormError> {
        match self.kind(db, original).await? {
            Kind::Pdf => Ok(original.key.to_owned()),
            kind @ (Kind::Office(_) | Kind::Drawing) => self.made(db, store, original, kind).await,
            Kind::Picture | Kind::Other => Err(FormError::NoSuchForm),
        }
    }

    pub(crate) async fn loose<E: From<FormError>>(&self, name: &str, media: &str, body: impl Future<Output = Result<Bytes, E>>) -> Result<Bytes, E> {
        match Kind::of(media, Some(name)) {
            Kind::Pdf => {
                let bytes = body.await?;
                if bytes.starts_with(PDF_MAGIC) { Ok(bytes) } else { Err(FormError::Refused.into()) }
            }
            kind @ (Kind::Office(_) | Kind::Drawing) => {
                self.converter(kind)?;
                let _turn = self.converting.acquire().await.map_err(|_| FormError::Unreachable("the service is stopping".to_owned()))?;
                let bytes = body.await?;
                Ok(self.converted(kind, bytes).await?)
            }
            Kind::Picture | Kind::Other => Err(FormError::NoSuchForm.into()),
        }
    }

    async fn made(&self, db: &Db, store: &Store, original: Original<'_>, kind: Kind) -> Result<String, FormError> {
        let key = pdf_key(original.key);
        if made_already(store, &key).await? {
            return Ok(key);
        }
        if self.failed.contains_key(&original.id) {
            return Err(FormError::Refused);
        }
        self.converter(kind)?;
        let made = self.making.try_get_with(original.id, self.made_alone(db, store, original, kind, &key)).await;
        self.making.invalidate(&original.id).await;
        made.map(|()| key).map_err(FormError::from)
    }

    async fn made_alone(&self, db: &Db, store: &Store, original: Original<'_>, kind: Kind, key: &str) -> Result<(), FormError> {
        if made_already(store, key).await? {
            return Ok(());
        }
        let _turn = self.converting.acquire().await.map_err(|_| FormError::Unreachable("the service is stopping".to_owned()))?;
        let everywhere = db.making_a_form_of(original.id).await?;
        if made_already(store, key).await? {
            return Ok(());
        }
        let held = store.held(original.key).await?;
        let pdf = match self.converted(kind, Bytes::clone(&held)).await {
            Err(FormError::Refused) => {
                self.failed.insert(original.id, ()).await;
                return Err(FormError::Refused);
            }
            other => other?,
        };
        drop(held);
        store.put(key, pdf).await?;
        everywhere.commit().await.map_err(DbError::from)?;
        if !db.still_stored(original.id).await? {
            store.discard(key).await?;
            return Err(FormError::NoSuchForm);
        }
        Ok(())
    }

    fn converter(&self, kind: Kind) -> Result<&Url, FormError> {
        match kind {
            Kind::Office(_) => self.converters.office.as_ref().ok_or(FormError::NoConverter("GOTENBERG_URL")),
            Kind::Drawing => self.converters.drawing.as_ref().ok_or(FormError::NoConverter("BACKEND_URL")),
            Kind::Pdf | Kind::Picture | Kind::Other => Err(FormError::NoSuchForm),
        }
    }

    async fn converted(&self, kind: Kind, bytes: Bytes) -> Result<Bytes, FormError> {
        let base = self.converter(kind)?;
        let at = |route: &str| format!("{}/{route}", base.as_str().trim_end_matches('/'));
        let request = match kind {
            Kind::Office(extension) => {
                let part = Part::stream(bytes).file_name(format!("document.{extension}"));
                self.http.post(at(OFFICE_ROUTE)).multipart(Fields::new().part("files", part))
            }
            _ => self
                .http
                .post(at(DRAWING_ROUTE))
                .header(TOKEN, &self.converters.token)
                .header("content-type", "application/octet-stream")
                .header("x-filename", "drawing.dxf")
                .body(bytes),
        };
        let answer = request.send().await.map_err(|error| FormError::Unreachable(error.without_url().to_string()))?;
        let status = answer.status();
        if matches!(status, StatusCode::BAD_REQUEST | StatusCode::PAYLOAD_TOO_LARGE | StatusCode::UNSUPPORTED_MEDIA_TYPE | StatusCode::UNPROCESSABLE_ENTITY) {
            warn!(status = status.as_u16(), "the converter refused a file");
            return Err(FormError::Refused);
        }
        if !status.is_success() {
            return Err(FormError::Unreachable(format!("the converter answered {status}")));
        }
        let pdf = answer.bytes().await.map_err(|error| FormError::Unreachable(error.without_url().to_string()))?;
        if pdf.starts_with(PDF_MAGIC) { Ok(pdf) } else { Err(FormError::Refused) }
    }
}

async fn made_already(store: &Store, key: &str) -> Result<bool, StoreError> {
    Ok(store.size(key).await?.is_some_and(|size| size > 0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_kind_is_known_by_its_media_type_or_else_by_its_name() {
        assert_eq!(Kind::of("application/pdf", None), Kind::Pdf);
        assert_eq!(Kind::of("application/vnd.openxmlformats-officedocument.wordprocessingml.document; charset=binary", None), Kind::Office("docx"));
        assert_eq!(Kind::of("application/octet-stream", Some("Plan.XLSX")), Kind::Office("xlsx"));
        assert_eq!(Kind::of("application/dxf", None), Kind::Drawing);
        assert_eq!(Kind::of("application/octet-stream", Some("lageplan.dxf")), Kind::Drawing);
        assert_eq!(Kind::of("image/jpeg", None), Kind::Picture);
        assert_eq!(Kind::of("application/octet-stream", Some("foto.jpeg")), Kind::Picture);
        assert_eq!(Kind::of("text/plain", Some("notes.txt")), Kind::Other);
    }

    #[tokio::test]
    async fn a_loose_file_is_taken_in_only_once_a_conversion_is_free() -> Result<(), Box<dyn std::error::Error>> {
        let converters = Converters { office: Url::parse("http://converter.invalid").ok(), drawing: None, token: Secret::from(""), at_once: 1 };
        let forms = Forms::new(converters)?;
        let busy = forms.converting.acquire().await?;
        let taken_in = std::sync::atomic::AtomicBool::new(false);
        let body = async {
            taken_in.store(true, std::sync::atomic::Ordering::SeqCst);
            Ok::<_, FormError>(Bytes::from_static(b"PK"))
        };
        let waiting = tokio::time::timeout(std::time::Duration::from_millis(50), forms.loose("Plan.docx", "application/octet-stream", body)).await;
        assert!(waiting.is_err(), "the conversion waits for a free turn");
        assert!(!taken_in.load(std::sync::atomic::Ordering::SeqCst), "its bytes are not read while it waits");
        drop(busy);
        let refused = forms.loose("notes.txt", "text/plain", async { Err::<Bytes, _>(FormError::Refused) }).await;
        assert!(matches!(refused, Err(FormError::NoSuchForm)), "a file no form is made of is refused before its bytes are read");
        Ok(())
    }
}
