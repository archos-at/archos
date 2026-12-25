use crate::api::TOKEN;
use crate::domain::{File, FileId};
use crate::outside::provider::Secret;
use crate::read::kind::ListedSheet;
use crate::read::workbook::{Layout, is_spreadsheet, sheets_as_pages, wider};
use crate::storage::db::{Db, DbError};
use crate::storage::store::{Held, Store, StoreError};
use bytes::Bytes;
use moka::future::Cache;
use reqwest::multipart::{Form as Fields, Part};
use reqwest::{Client, RequestBuilder, StatusCode, Url};
use std::fmt;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;
use tracing::warn;

const PDF_MAGIC: &[u8] = b"%PDF-";
const CONVERTED_WITHIN: Duration = Duration::from_secs(120);
const BY_SHEETS_WITHIN: Duration = Duration::from_secs(45);
const FAILURE_REMEMBERED: Duration = Duration::from_secs(300);
const MOST_REMEMBERED: u64 = 1000;
const OFFICE_ROUTE: &str = "forms/libreoffice/convert";
const SPLIT_ROUTE: &str = "forms/pdfengines/split";
const BOOKMARKS_ROUTE: &str = "forms/pdfengines/bookmarks/write";
const DRAWING_ROUTE: &str = "v1/renditions/dxf";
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

pub(crate) fn plain_media(media: &str) -> String {
    media.split(';').next().unwrap_or_default().trim().to_ascii_lowercase()
}

impl Kind {
    pub(crate) fn of(media: &str, name: Option<&str>) -> Self {
        let media = plain_media(media);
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

pub(crate) fn pdf_key(original: &str, kind: Kind) -> String {
    format!("{original}{}.pdf", by_sheets(kind))
}

pub(crate) fn by_sheets(kind: Kind) -> &'static str {
    if matches!(kind, Kind::Office(extension) if is_spreadsheet(extension)) { ".whole-sheets" } else { "" }
}

fn file_field(bytes: Bytes, name: String) -> Fields {
    Fields::new().part("files", Part::stream(bytes).file_name(name))
}

impl Forms {
    pub(crate) fn new(converters: Converters) -> Result<Self, reqwest::Error> {
        let converting = Arc::new(Semaphore::new(converters.at_once));
        let failed = Cache::builder().max_capacity(MOST_REMEMBERED).time_to_live(FAILURE_REMEMBERED).build();
        Ok(Self { http: Client::builder().timeout(CONVERTED_WITHIN).build()?, converters, converting, making: Cache::new(MOST_REMEMBERED), failed })
    }

    pub(crate) async fn kind(&self, db: &Db, original: Original<'_>) -> Result<Kind, FormError> {
        match Kind::of(original.media, None) {
            Kind::Other => Ok(Kind::of(original.media, db.name_of(original.id).await?.as_deref())),
            typed => Ok(typed),
        }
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
        let key = pdf_key(original.key, kind);
        if made_already(store, &key).await? {
            return Ok(key);
        }
        if self.failed.contains_key(&original.id) {
            return Err(FormError::Refused);
        }
        self.converter(kind)?;
        self.made_even_if_nobody_waits(db, store, original, kind, &key).await?;
        Ok(key)
    }

    async fn made_even_if_nobody_waits(&self, db: &Db, store: &Store, original: Original<'_>, kind: Kind, key: &str) -> Result<(), FormError> {
        let (forms, db, store, key) = (self.clone(), db.clone(), store.clone(), key.to_owned());
        let (id, source, media) = (original.id, original.key.to_owned(), original.media.to_owned());
        let making = tokio::spawn(async move {
            let original = Original { id, key: &source, media: &media };
            let made = forms.making.try_get_with(id, forms.made_alone(&db, &store, original, kind, &key)).await;
            forms.making.invalidate(&id).await;
            made
        });
        making.await.map_err(|stopped| FormError::Unreachable(stopped.to_string()))?.map_err(FormError::from)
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
        match kind {
            Kind::Office(extension) => {
                match tokio::time::timeout(BY_SHEETS_WITHIN, self.by_sheets(base, extension, &bytes)).await {
                    Ok(Ok(Some(pdf))) => return Ok(pdf),
                    Ok(Ok(None)) => {}
                    Ok(Err(error)) => warn!(%error, "a workbook is printed, its sheets could not be laid out"),
                    Err(_) => warn!("a workbook is printed, laying out its sheets took too long"),
                }
                self.sent(base, OFFICE_ROUTE, file_field(bytes, format!("document.{extension}"))).await
            }
            _ => {
                let request = self.http.post(at(base, DRAWING_ROUTE)).header(TOKEN, &self.converters.token);
                answered(request.header("content-type", "application/octet-stream").header("x-filename", "drawing.dxf").body(bytes)).await
            }
        }
    }

    async fn by_sheets(&self, base: &Url, extension: &str, bytes: &Bytes) -> Result<Option<Bytes>, FormError> {
        let Some(sheets) = sheets_as_pages(extension, bytes).await else {
            return Ok(None);
        };
        let Some(Layout { pdf, kept, .. }) = self.laid_out(base, extension, bytes, &Arc::new(sheets)).await? else {
            return Ok(None);
        };
        if kept.every_page() {
            return Ok(Some(pdf));
        }
        let split = file_field(pdf, "sheets.pdf".to_owned()).text("splitMode", "pages").text("splitSpan", kept.span()).text("splitUnify", "true");
        let shown = self.sent(base, SPLIT_ROUTE, split).await?;
        let named = file_field(shown, "sheets.pdf".to_owned()).text("bookmarks", kept.bookmarks().to_string());
        self.sent(base, BOOKMARKS_ROUTE, named).await.map(Some)
    }

    async fn laid_out(&self, base: &Url, extension: &str, bytes: &Bytes, sheets: &Arc<Vec<ListedSheet>>) -> Result<Option<Layout>, FormError> {
        let whole = |workbook| file_field(workbook, format!("document.{extension}")).text("singlePageSheets", "true");
        let Some(layout) = Layout::of(sheets, self.sent(base, OFFICE_ROUTE, whole(Bytes::clone(bytes))).await?).await else {
            return Ok(None);
        };
        let Some(wide) = wider(bytes, &layout.reach(sheets)).await else {
            return Ok(Some(layout));
        };
        let Ok(again) = self.sent(base, OFFICE_ROUTE, whole(wide)).await else {
            return Ok(Some(layout));
        };
        let widened = Layout::of(sheets, again).await;
        Ok(Some(widened.filter(|widened| widened.shows_more_than(&layout)).unwrap_or(layout)))
    }

    async fn sent(&self, base: &Url, route: &str, fields: Fields) -> Result<Bytes, FormError> {
        answered(self.http.post(at(base, route)).multipart(fields)).await
    }
}

fn at(base: &Url, route: &str) -> String {
    format!("{}/{route}", base.as_str().trim_end_matches('/'))
}

async fn answered(request: RequestBuilder) -> Result<Bytes, FormError> {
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

async fn made_already(store: &Store, key: &str) -> Result<bool, StoreError> {
    Ok(store.size(key).await?.is_some_and(|size| size > 0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::kind::workbook;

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
        for unsaid in ["", "application/zip", "application/x-zip-compressed", "application/force-download"] {
            assert_eq!(Kind::of(unsaid, None), Kind::Other, "{unsaid} leaves it to the name");
            assert_eq!(Kind::of(unsaid, Some("Bericht.docx")), Kind::Office("docx"), "{unsaid}");
        }
    }

    #[test]
    fn a_spreadsheet_keeps_its_form_apart_from_the_printed_pages_made_before() {
        assert_eq!(pdf_key("org/a", Kind::Office("xlsx")), "org/a.whole-sheets.pdf");
        assert_eq!(pdf_key("org/a", Kind::Office("docx")), "org/a.pdf");
        assert_eq!(pdf_key("org/a", Kind::Drawing), "org/a.pdf");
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

    type Asked = Arc<std::sync::Mutex<Vec<(String, String)>>>;

    async fn converter_answering(pages: &[(&str, usize)], failing_at: Option<&'static str>) -> Result<(Forms, Asked), Box<dyn std::error::Error>> {
        let (asked, pdf) = (Asked::default(), testing::pdf::of(pages));
        let heard = Arc::clone(&asked);
        let answer = move |uri: axum::http::Uri, body: Bytes| {
            let said = String::from_utf8_lossy(&body).into_owned();
            let fails = failing_at.is_some_and(|words| said.contains(words));
            if let Ok(mut heard) = heard.lock() {
                heard.push((uri.path().to_owned(), said));
            }
            std::future::ready(if fails { Err(StatusCode::SERVICE_UNAVAILABLE) } else { Ok(pdf.clone()) })
        };
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let office = Url::parse(&format!("http://{}", listener.local_addr()?))?;
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().fallback(answer)).await });
        Ok((Forms::new(Converters { office: Some(office), drawing: None, token: Secret::from(""), at_once: 1 })?, asked))
    }

    async fn asked_for(pages: &[(&str, usize)], name: &str, bytes: Vec<u8>) -> Result<Vec<(String, String)>, Box<dyn std::error::Error>> {
        let (forms, asked) = converter_answering(pages, None).await?;
        forms.loose(name, "", async { Ok::<_, FormError>(Bytes::from(bytes)) }).await?;
        Ok(asked.lock().map_err(|_| "poisoned")?.clone())
    }

    fn a_workbook_with_a_hidden_sheet() -> Vec<u8> {
        workbook(&[("Räume", &[&["Flur"]]), (r#"Intern" state="hidden"#, &[&["Marge"]]), ("Kosten", &[&["Rohbau"]])])
    }

    #[tokio::test]
    async fn a_spreadsheet_becomes_one_named_page_per_sheet_without_the_hidden_ones() -> Result<(), Box<dyn std::error::Error>> {
        let asked = asked_for(&[("Flur", 0), ("Marge", 0), ("Rohbau", 0)], "Raumbuch.xlsx", a_workbook_with_a_hidden_sheet()).await?;
        let routes: Vec<&str> = asked.iter().map(|(route, _)| route.trim_start_matches('/')).collect();
        assert_eq!(routes, [OFFICE_ROUTE, SPLIT_ROUTE, BOOKMARKS_ROUTE]);
        let said = |at: usize, words: &str| asked.get(at).is_some_and(|(_, body)| body.contains(words));
        assert!(said(0, "singlePageSheets") && said(1, "\r\n1,3\r\n"));
        assert!(said(2, r#"[{"page":1,"title":"Räume"},{"page":2,"title":"Kosten"}]"#));
        Ok(())
    }

    #[tokio::test]
    async fn a_sheet_whose_text_is_cut_at_the_page_edge_is_laid_out_once_more() -> Result<(), Box<dyn std::error::Error>> {
        let bytes = workbook(&[("Räume", &[&["Flur mit Garderobe"]])]);
        let asked = asked_for(&[("Flur mit Gard", 0)], "Raumbuch.xlsx", bytes).await?;
        assert_eq!(asked.iter().map(|(_, body)| body.contains("singlePageSheets")).collect::<Vec<_>>(), [true, true]);
        Ok(())
    }

    #[tokio::test]
    async fn a_sheet_that_cannot_be_laid_out_wider_keeps_its_first_layout() -> Result<(), Box<dyn std::error::Error>> {
        let first = testing::pdf::of(&[("Flur mit Gard", 0)]);
        let (printed, turns) = (first.clone(), Arc::new(std::sync::atomic::AtomicUsize::new(0)));
        let answer = move || {
            let first_time = turns.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0;
            std::future::ready(if first_time { Ok(printed.clone()) } else { Err(StatusCode::SERVICE_UNAVAILABLE) })
        };
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let office = Url::parse(&format!("http://{}", listener.local_addr()?))?;
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().fallback(answer)).await });
        let forms = Forms::new(Converters { office: Some(office), drawing: None, token: Secret::from(""), at_once: 1 })?;
        let bytes = Bytes::from(workbook(&[("Räume", &[&["Flur mit Garderobe"]])]));
        assert_eq!(forms.loose("Raumbuch.xlsx", "", async { Ok::<_, FormError>(bytes) }).await?, Bytes::from(first));
        Ok(())
    }

    #[tokio::test]
    async fn a_converter_that_fails_at_the_sheets_still_prints_the_workbook() -> Result<(), Box<dyn std::error::Error>> {
        for failing_at in ["singlePageSheets", "splitSpan", "bookmarks"] {
            let (forms, asked) = converter_answering(&[("a", 0), ("b", 0), ("c", 0)], Some(failing_at)).await?;
            forms.loose("Raumbuch.xlsx", "", async { Ok::<_, FormError>(Bytes::from(a_workbook_with_a_hidden_sheet())) }).await?;
            let last = asked.lock().map_err(|_| "poisoned")?.last().cloned();
            assert!(last.is_some_and(|(route, body)| route.ends_with(OFFICE_ROUTE) && !body.contains("singlePageSheets")), "{failing_at}");
        }
        Ok(())
    }

    #[tokio::test]
    async fn a_file_that_cannot_be_laid_out_by_its_sheets_is_printed_as_any_other() -> Result<(), Box<dyn std::error::Error>> {
        let whole = |asked: &[(String, String)]| asked.iter().map(|(_, body)| body.contains("singlePageSheets")).collect::<Vec<_>>();
        assert_eq!(whole(&asked_for(&[("a", 0)], "Bericht.docx", b"PK".to_vec()).await?), [false]);
        assert_eq!(whole(&asked_for(&[("a", 0)], "Kaputt.xlsx", b"PK".to_vec()).await?), [false]);
        assert_eq!(whole(&asked_for(&[("a", 0)], "Raumbuch.xlsx", a_workbook_with_a_hidden_sheet()).await?), [true, false]);
        Ok(())
    }
}
