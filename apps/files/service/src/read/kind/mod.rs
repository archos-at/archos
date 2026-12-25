mod notes;
mod package;
mod page_words;
mod sheet;
mod text;
mod widen;

use reader::{Block, Ink, Line, Page, Rect, Table, TextBlock};

pub(crate) use notes::notes;
#[cfg(test)]
pub(crate) use sheet::tests::workbook;
pub(crate) use sheet::{ListedSheet, RowEnd, listed_sheets, sheet_pages};
pub(crate) use text::text_pages;
pub(crate) use widen::widened;

pub(crate) const PAGE_WIDTH: f32 = 595.0;
pub(crate) const PAGE_HEIGHT: f32 = 842.0;
const NOTES_SIZE: f32 = 10.0;
const NOTES_LEADING: f32 = 14.0;
const HEADING_SIZE: f32 = 14.0;
const ROWS_PER_PAGE: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Pdf,
    Text,
    Sheet,
    Image,
    Form { notes: bool },
}

const TEXT_ENDINGS: [&str; 5] = ["md", "markdown", "txt", "csv", "tsv"];
const TEXT_MEDIA: [&str; 6] = ["text/markdown", "text/x-markdown", "text/plain", "text/csv", "text/tab-separated-values", "application/csv"];
const SHEET_ENDINGS: [&str; 2] = ["xlsx", "xlsm"];
const SHEET_MEDIA: [&str; 2] = ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel.sheet.macroenabled.12"];
const SLIDE_ENDINGS: [&str; 2] = ["pptx", "pptm"];
const SLIDE_MEDIA: [&str; 2] =
    ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/vnd.ms-powerpoint.presentation.macroenabled.12"];
const FORM_ENDINGS: [&str; 10] = ["docx", "docm", "doc", "odt", "rtf", "ppt", "odp", "xls", "ods", "dxf"];
const FORM_MEDIA: [&str; 11] = [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-word.document.macroenabled.12",
    "application/msword",
    "application/vnd.oasis.opendocument.text",
    "application/rtf",
    "text/rtf",
    "application/vnd.ms-powerpoint",
    "application/vnd.oasis.opendocument.presentation",
    "application/vnd.ms-excel",
    "application/vnd.oasis.opendocument.spreadsheet",
    "image/vnd.dxf",
];
const IMAGE_ENDINGS: [&str; 4] = ["png", "jpg", "jpeg", "webp"];
const IMAGE_MEDIA: [&str; 3] = ["image/png", "image/jpeg", "image/webp"];
const ZIP: &[u8] = b"PK\x03\x04";
const OLE: &[u8] = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1";

fn ending(name: &str) -> String {
    name.rsplit_once('.').map(|(_, ending)| ending.trim().to_lowercase()).unwrap_or_default()
}

fn plain_media(media: &str) -> String {
    media.split(';').next().unwrap_or_default().trim().to_lowercase()
}

fn is_image(bytes: &[u8]) -> bool {
    let webp = bytes.get(..4) == Some(b"RIFF") && bytes.get(8..12) == Some(b"WEBP");
    bytes.starts_with(b"\x89PNG\r\n\x1a\n") || bytes.starts_with(b"\xff\xd8\xff") || webp
}

pub(crate) fn of(media: &str, name: &str, bytes: &[u8]) -> Option<Kind> {
    let (ending, media) = (ending(name), plain_media(media));
    let named = |endings: &[&str], types: &[&str]| endings.contains(&ending.as_str()) || types.contains(&media.as_str());
    if bytes.starts_with(b"%PDF-") {
        return Some(Kind::Pdf);
    }
    if is_image(bytes) {
        return Some(Kind::Image);
    }
    let packed = bytes.starts_with(ZIP);
    if named(&SHEET_ENDINGS, &SHEET_MEDIA) {
        return Some(Kind::Sheet);
    }
    if named(&SLIDE_ENDINGS, &SLIDE_MEDIA) {
        return Some(Kind::Form { notes: packed });
    }
    if named(&FORM_ENDINGS, &FORM_MEDIA) {
        return Some(Kind::Form { notes: false });
    }
    if named(&["pdf"], &["application/pdf"]) {
        return Some(Kind::Pdf);
    }
    if named(&IMAGE_ENDINGS, &IMAGE_MEDIA) {
        return Some(Kind::Image);
    }
    (!packed && !bytes.starts_with(OLE) && named(&TEXT_ENDINGS, &TEXT_MEDIA)).then_some(Kind::Text)
}

pub(crate) type Rows = Vec<Vec<Option<String>>>;

pub(crate) fn blank(number: u32) -> Page {
    Page { number, width: PAGE_WIDTH, height: PAGE_HEIGHT, blocks: Vec::new(), ink: Ink::default() }
}

pub(crate) fn table_pages(heading: Option<&str>, rows: &Rows, next: &mut u32) -> Vec<Page> {
    let rows: Vec<&Vec<Option<String>>> = rows.iter().filter(|row| row.iter().any(Option::is_some)).collect();
    let width = rows.iter().filter_map(|row| row.iter().rposition(Option::is_some)).max().map_or(0, |last| last + 1);
    let Some((head, body)) = rows.split_first() else { return Vec::new() };
    let cut = |row: &Vec<Option<String>>| (0..width).map(|at| row.get(at).cloned().flatten()).collect::<Vec<_>>();
    let mut pages = Vec::new();
    let chunks: Vec<&[&Vec<Option<String>>]> = if body.is_empty() { vec![&[]] } else { body.chunks(ROWS_PER_PAGE).collect() };
    for chunk in chunks {
        let mut page = blank(*next);
        *next += 1;
        let mut top = 0.0;
        if let Some(heading) = heading {
            let bounds = Rect { x0: 0.0, y0: top, x1: page.width, y1: top + HEADING_SIZE };
            let lines = vec![Line { text: heading.to_owned(), bounds, size: HEADING_SIZE, bold: true, tints: Vec::new() }];
            page.blocks.push(Block::Text(TextBlock { bounds, turn: 0, lines }));
            top += HEADING_SIZE * 2.0;
        }
        let table: Rows = std::iter::once(cut(head)).chain(chunk.iter().map(|row| cut(row))).collect();
        let bounds = Rect { x0: 0.0, y0: top, x1: page.width, y1: top + NOTES_LEADING * table.len() as f32 };
        page.height = page.height.max(bounds.y1);
        page.blocks.push(Block::Table(Table { bounds, rows: table, tints: Vec::new() }));
        pages.push(page);
    }
    pages
}

pub(crate) fn with_notes(pages: &mut [Page], notes: Vec<(u32, String)>) {
    for (number, said) in notes {
        let Some(page) = pages.iter_mut().find(|page| page.number == number) else { continue };
        let lines: Vec<&str> = said.lines().map(str::trim).filter(|line| !line.is_empty()).collect();
        let mut top = page.height;
        let mut written = Vec::with_capacity(lines.len());
        for line in lines {
            let bounds = Rect { x0: 0.0, y0: top, x1: page.width, y1: top + NOTES_SIZE };
            written.push(Line { text: line.to_owned(), bounds, size: NOTES_SIZE, bold: false, tints: Vec::new() });
            top += NOTES_LEADING;
        }
        if !written.is_empty() {
            let bounds = Rect { x0: 0.0, y0: page.height, x1: page.width, y1: top };
            page.blocks.push(Block::Text(TextBlock { bounds, turn: 0, lines: written }));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const XLSX: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    #[test]
    fn the_bytes_name_the_kind_before_the_name_does() {
        assert_eq!(of("application/octet-stream", "Plan.docx", b"%PDF-1.7 ..."), Some(Kind::Pdf));
        assert_eq!(of("application/pdf", "Foto.pdf", b"\xff\xd8\xff\xe0 jpeg"), Some(Kind::Image));
        assert_eq!(of("", "bild", b"RIFF\x10\x00\x00\x00WEBPVP8 "), Some(Kind::Image));
        assert_eq!(of("", "bild.png", b"\x89PNG\r\n\x1a\n...."), Some(Kind::Image));
    }

    #[test]
    fn office_files_are_known_by_name_or_media_and_by_their_container() {
        assert_eq!(of(XLSX, "Kosten", b"PK\x03\x04rest"), Some(Kind::Sheet));
        assert_eq!(of("application/octet-stream", "Kosten.XLSM", b"PK\x03\x04rest"), Some(Kind::Sheet));
        assert_eq!(of("", "Vortrag.pptx", b"PK\x03\x04rest"), Some(Kind::Form { notes: true }));
        assert_eq!(of("", "Bericht.docx", b"PK\x03\x04rest"), Some(Kind::Form { notes: false }));
        assert_eq!(of("", "Alt.doc", OLE), Some(Kind::Form { notes: false }));
        assert_eq!(of("", "Alt.xls", OLE), Some(Kind::Form { notes: false }));
        assert_eq!(of("", "Lageplan.dxf", b"  0\nSECTION\n"), Some(Kind::Form { notes: false }));
        assert_eq!(of("", "Brief.rtf", b"{\\rtf1"), Some(Kind::Form { notes: false }));
        assert_eq!(of("", "Vortrag.ppt", OLE), Some(Kind::Form { notes: false }));
    }

    #[test]
    fn a_file_named_as_a_kind_is_read_as_that_kind_even_when_its_bytes_are_broken() {
        assert_eq!(of("", "Bericht.docx", b"plain words"), Some(Kind::Form { notes: false }));
        assert_eq!(of(XLSX, "Kosten", b"plain words"), Some(Kind::Sheet));
        assert_eq!(of("application/pdf", "kaputt", b"not a pdf at all"), Some(Kind::Pdf));
        assert_eq!(of("image/webp", "Foto", b"not a picture"), Some(Kind::Image));
        assert_eq!(of("", "Foto.JPG", b"not a picture"), Some(Kind::Image));
    }

    #[test]
    fn text_is_known_by_name_or_media() {
        for (media, name) in [("text/markdown", "thread"), ("text/plain; charset=utf-8", "x"), ("", "Liste.CSV"), ("", "a.tsv"), ("", "notiz.md")] {
            assert_eq!(of(media, name, b"Hallo"), Some(Kind::Text), "{media} {name}");
        }
        assert_eq!(of("text/plain", "x.txt", b"PK\x03\x04"), None);
        assert_eq!(of("application/zip", "Archiv.zip", b"PK\x03\x04"), None);
        assert_eq!(of("application/octet-stream", "modell.ifc", b"ISO-10303-21;"), None);
    }

    #[test]
    fn a_table_is_cut_into_pages_that_each_repeat_its_head() {
        let row = |cells: &[&str]| cells.iter().map(|cell| Some((*cell).to_owned()).filter(|cell| !cell.is_empty())).collect::<Vec<_>>();
        let mut rows: Rows = vec![row(&["Raum", "Fläche", ""]), row(&["", "", ""])];
        rows.extend((1..=120).map(|at| row(&[&format!("R{at}"), "12,5", ""])));
        let mut next = 3;
        let pages = table_pages(Some("Flächen"), &rows, &mut next);
        assert_eq!((pages.len(), next), (3, 6));
        let tables: Vec<&Table> =
            pages.iter().flat_map(|page| &page.blocks).filter_map(|block| if let Block::Table(table) = block { Some(table) } else { None }).collect();
        assert_eq!(tables.iter().map(|table| table.rows.len()).collect::<Vec<_>>(), vec![51, 51, 21]);
        assert!(tables.iter().all(|table| table.rows.first() == Some(&row(&["Raum", "Fläche"]))));
        assert!(pages.iter().all(|page| page.text().starts_with("Flächen\n\n| Raum | Fläche |")));
        assert!(table_pages(None, &vec![row(&["", ""])], &mut next).is_empty());
    }

    #[test]
    fn notes_are_written_below_their_slide() {
        let mut pages = vec![blank(1), blank(2)];
        with_notes(&mut pages, vec![(2, "Erst die Fassade zeigen.\n\nDann den Schnitt.".to_owned()), (7, "lost".to_owned())]);
        assert!(pages.first().is_some_and(|page| page.blocks.is_empty()));
        assert_eq!(pages.get(1).map(Page::text).as_deref(), Some("Erst die Fassade zeigen.\nDann den Schnitt."));
    }
}
