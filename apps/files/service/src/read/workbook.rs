use crate::read::kind::{ListedSheet, listed_sheets};
use bytes::Bytes;
use reader::Pdf;
use serde_json::{Value, json};

const SPREADSHEETS: [&str; 4] = ["xlsx", "xlsm", "xls", "ods"];
const MOST_CELLS_ON_ONE_PAGE: usize = 30_000;
const LEAST_PAGE_HEIGHT: f32 = 2.0;
const LONGEST_PAGE_SIDE: f32 = 100_000.0;

pub(crate) fn is_spreadsheet(extension: &str) -> bool {
    SPREADSHEETS.contains(&extension)
}

pub(crate) async fn sheets_as_pages(extension: &str, bytes: &Bytes) -> Option<Vec<ListedSheet>> {
    if !is_spreadsheet(extension) {
        return None;
    }
    let bytes = Bytes::clone(bytes);
    let sheets = tokio::task::spawn_blocking(move || listed_sheets(&bytes)).await.ok()??;
    fit_on_a_page_each(&sheets).then_some(sheets)
}

fn fit_on_a_page_each(sheets: &[ListedSheet]) -> bool {
    sheets.iter().all(|sheet| sheet.grid && sheet.filled <= MOST_CELLS_ON_ONE_PAGE)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Kept {
    names: Vec<String>,
    pages: Vec<usize>,
    of: usize,
}

impl Kept {
    pub(crate) async fn of(sheets: Vec<ListedSheet>, pdf: Bytes) -> Option<Self> {
        let sizes = tokio::task::spawn_blocking(move || Pdf::open(pdf).map(|pdf| pdf.page_sizes())).await.ok()?.ok()?;
        Self::among(&sheets, &sizes)
    }

    fn among(sheets: &[ListedSheet], sizes: &[(f32, f32)]) -> Option<Self> {
        if sheets.len() != sizes.len() || sheets.iter().zip(sizes).any(|(sheet, (width, height))| sheet.shown && width.max(*height) > LONGEST_PAGE_SIDE) {
            return None;
        }
        let shown = sheets.iter().zip(sizes).enumerate().filter(|(_, (sheet, (_, height)))| sheet.shown && *height >= LEAST_PAGE_HEIGHT);
        let (pages, names): (Vec<_>, Vec<_>) = shown.map(|(at, (sheet, _))| (at + 1, sheet.name.clone())).unzip();
        (!pages.is_empty()).then_some(Self { names, pages, of: sheets.len() })
    }

    pub(crate) fn every_page(&self) -> bool {
        self.pages.len() == self.of
    }

    pub(crate) fn span(&self) -> String {
        self.pages.iter().map(usize::to_string).collect::<Vec<_>>().join(",")
    }

    pub(crate) fn bookmarks(&self) -> Value {
        self.names.iter().zip(1..).map(|(name, page): (_, usize)| json!({ "title": name, "page": page })).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE: (f32, f32) = (800.0, 600.0);
    const NOTHING_ON_IT: (f32, f32) = (48.2, 1.0);

    fn sheet(name: &str, shown: bool) -> ListedSheet {
        ListedSheet { name: name.to_owned(), shown, grid: true, filled: 10 }
    }

    #[test]
    fn hidden_and_empty_sheets_are_left_out_and_the_rest_keep_their_names() {
        let sheets = [sheet("Räume", true), sheet("Leer", true), sheet("Intern", false), sheet("Kosten", true)];
        let kept = Kept::among(&sheets, &[PAGE, NOTHING_ON_IT, PAGE, PAGE]);
        assert_eq!(kept.as_ref().map(Kept::span).as_deref(), Some("1,4"));
        assert_eq!(kept.as_ref().map(Kept::every_page), Some(false));
        assert_eq!(kept.map(|kept| kept.bookmarks()), Some(json!([{ "title": "Räume", "page": 1 }, { "title": "Kosten", "page": 2 }])));
    }

    #[test]
    fn pages_that_do_not_match_the_sheets_are_not_trusted() {
        assert_eq!(Kept::among(&[sheet("Räume", true), sheet("Intern", false)], &[PAGE]), None);
        assert_eq!(Kept::among(&[sheet("Leer", true)], &[NOTHING_ON_IT]), None);
    }

    #[test]
    fn a_value_far_down_the_sheet_keeps_a_workbook_on_printed_pages() {
        let far_down = (145.0, 3_000_000.0);
        assert_eq!(Kept::among(&[sheet("Räume", true), sheet("Liste", true)], &[PAGE, far_down]), None);
        assert_eq!(Kept::among(&[sheet("Räume", true), sheet("Intern", false)], &[PAGE, far_down]).map(|kept| kept.span()).as_deref(), Some("1"));
    }

    #[test]
    fn a_chart_sheet_or_a_very_long_list_keeps_a_workbook_on_printed_pages() {
        let chart = ListedSheet { grid: false, ..sheet("Diagramm", true) };
        let long = ListedSheet { filled: MOST_CELLS_ON_ONE_PAGE + 1, ..sheet("Liste", true) };
        assert!(fit_on_a_page_each(&[sheet("Räume", true)]));
        assert!(!fit_on_a_page_each(&[sheet("Räume", true), chart]));
        assert!(!fit_on_a_page_each(&[long]));
    }

    #[tokio::test]
    async fn only_a_spreadsheet_is_laid_out_by_its_sheets() {
        assert_eq!(sheets_as_pages("docx", &Bytes::from_static(b"PK")).await, None);
        assert_eq!(sheets_as_pages("xlsx", &Bytes::from_static(b"not a workbook")).await, None);
    }
}
