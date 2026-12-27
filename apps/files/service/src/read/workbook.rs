use crate::read::kind::{ListedSheet, RowEnd, listed_sheets, widened};
use bytes::Bytes;
use reader::Pdf;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;

const SPREADSHEETS: [&str; 4] = ["xlsx", "xlsm", "xls", "ods"];
const MOST_CELLS_ON_ONE_PAGE: usize = 30_000;
const LEAST_PAGE_HEIGHT: f32 = 2.0;
const LONGEST_PAGE_SIDE: f32 = 100_000.0;
const ROW_HEIGHT: f64 = 15.0;
const LAST_COLUMN: u32 = 16_383;
const COLUMN_WIDTH: u32 = 48;
const HEADLINE: u32 = 60;
const HEADLINE_LETTER_WIDTH: u32 = 16;
const LETTER_WIDTH: u32 = 7;
const READABLE_WIDTH: f32 = 842.0;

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
    sheets.iter().all(|sheet| may_be_one_page(sheet.grid, sheet.filled, 0))
}

pub(crate) fn may_be_one_page(grid: bool, filled: usize, rows: u32) -> bool {
    grid && filled <= MOST_CELLS_ON_ONE_PAGE && f64::from(rows) * ROW_HEIGHT <= f64::from(LONGEST_PAGE_SIDE)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Kept {
    names: Vec<String>,
    pages: Vec<usize>,
    of: usize,
}

impl Kept {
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

#[derive(Debug, Clone)]
pub(crate) struct Layout {
    pub(crate) pdf: Bytes,
    pub(crate) kept: Kept,
    widths: Vec<f32>,
    cut: Vec<(usize, usize)>,
}

impl Layout {
    pub(crate) async fn of(sheets: &Arc<Vec<ListedSheet>>, pdf: Bytes) -> Option<Self> {
        let sheets = Arc::clone(sheets);
        let read = move || {
            let opened = Pdf::open(Bytes::clone(&pdf)).ok()?;
            let sizes = opened.page_sizes();
            let kept = Kept::among(&sheets, &sizes)?;
            let mut cut = Vec::new();
            for ((at, sheet), page) in sheets.iter().enumerate().zip(1..) {
                if sheet.shown && !sheet.row_ends.is_empty() {
                    let printed = opened.words(page, None).ok()?;
                    cut.extend(not_printed(&sheet.row_ends, printed.words.iter().map(|word| word.text.as_str())).into_iter().map(|end| (at, end)));
                }
            }
            Some(Self { pdf, kept, cut, widths: sizes.into_iter().map(|(width, _)| width).collect() })
        };
        tokio::task::spawn_blocking(read).await.ok()?
    }

    pub(crate) fn shows_more_than(&self, other: &Self) -> bool {
        self.cut.len() < other.cut.len()
    }

    pub(crate) fn reach(&self, sheets: &[ListedSheet]) -> BTreeMap<String, u32> {
        let cut_on = |at: usize| self.cut.iter().filter(move |(sheet, _)| *sheet == at);
        let reached = sheets.iter().zip(&self.widths).enumerate().filter_map(|(at, (sheet, width))| {
            let ends: Vec<&RowEnd> = cut_on(at).filter_map(|(_, end)| sheet.row_ends.get(*end)).collect();
            Some((sheet.name.clone(), still_readable(&ends, *width)?))
        });
        reached.collect()
    }
}

fn still_readable(ends: &[&RowEnd], page_width: f32) -> Option<u32> {
    let most = page_width.max(READABLE_WIDTH);
    let runs_on_too_far = |end: &&RowEnd| end.merged_to.is_none() && f64::from(run_on(end)) > f64::from(most);
    if ends.iter().any(runs_on_too_far) { None } else { ends.iter().map(|end| column_reached(end)).max() }
}

fn not_printed<'a>(ends: &[RowEnd], printed: impl Iterator<Item = &'a str>) -> Vec<usize> {
    let printed: HashSet<&str> = printed.flat_map(str::split_whitespace).collect();
    let cut = |end: &RowEnd| end.text.split_whitespace().any(|word| !printed.contains(word));
    ends.iter().enumerate().filter(|(_, end)| cut(end)).map(|(at, _)| at).collect()
}

fn run_on(end: &RowEnd) -> u32 {
    let letters = u32::try_from(end.text.chars().count()).unwrap_or(u32::MAX);
    letters.saturating_mul(if letters <= HEADLINE { HEADLINE_LETTER_WIDTH } else { LETTER_WIDTH })
}

fn column_reached(end: &RowEnd) -> u32 {
    end.merged_to.unwrap_or(end.column.saturating_add(1).saturating_add(run_on(end) / COLUMN_WIDTH)).min(LAST_COLUMN)
}

pub(crate) async fn wider(workbook: &Bytes, reach: &BTreeMap<String, u32>) -> Option<Bytes> {
    if reach.is_empty() {
        return None;
    }
    let (workbook, reach) = (Bytes::clone(workbook), reach.clone());
    tokio::task::spawn_blocking(move || widened(&workbook, &reach)).await.ok()?.map(Bytes::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE: (f32, f32) = (800.0, 600.0);
    const NOTHING_ON_IT: (f32, f32) = (48.2, 1.0);

    fn sheet(name: &str, shown: bool) -> ListedSheet {
        ListedSheet { name: name.to_owned(), shown, grid: true, filled: 10, row_ends: Vec::new() }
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

    #[test]
    fn a_text_is_cut_where_one_of_its_words_is_not_on_the_page() {
        let end = |text: &str| RowEnd { column: 0, merged_to: None, text: text.to_owned() };
        let ends = [end("Raumbuch"), end("bis zu 6.000 erhöhen")];
        assert_eq!(not_printed(&ends, ["Raumbuch", "bis zu 6.000 erhö"].into_iter()), [1]);
        assert_eq!(not_printed(&ends, ["Raumbuch bis zu", "6.000 erhöhen"].into_iter()), Vec::<usize>::new());
    }

    #[test]
    fn a_page_reaches_past_a_text_that_runs_on_unless_it_would_open_too_small_to_read() {
        let end = |merged_to, letters| RowEnd { column: 2, merged_to, text: "x".repeat(letters) };
        let reached = |ends: &[RowEnd], width| still_readable(&ends.iter().collect::<Vec<_>>(), width);
        assert_eq!(reached(&[end(Some(5), 900)], 100.0), Some(5));
        assert_eq!(reached(&[end(None, 30)], 100.0), Some(13));
        assert_eq!(reached(&[end(None, 30), end(None, 120)], 100.0), Some(20));
        assert_eq!(reached(&[end(None, 30), end(None, 460)], 1_368.0), None);
        assert_eq!(reached(&[], 100.0), None);
    }

    #[tokio::test]
    async fn only_a_spreadsheet_is_laid_out_by_its_sheets() {
        assert_eq!(sheets_as_pages("docx", &Bytes::from_static(b"PK")).await, None);
        assert_eq!(sheets_as_pages("xlsx", &Bytes::from_static(b"not a workbook")).await, None);
    }
}
