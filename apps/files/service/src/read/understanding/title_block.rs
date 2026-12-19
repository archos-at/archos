use crate::read::understanding::look::Storey;
use lazy_regex::{Lazy, Regex, lazy_regex};
use reader::{Block, Page, Rect};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

const SAME_LINE_HEIGHTS: f32 = 0.6;
const RIGHT_REACH_HEIGHTS: f32 = 14.0;
const BELOW_REACH_HEIGHTS: f32 = 3.0;
const LONGEST_VALUE_CHARS: usize = 120;
const TITLE_WORDS: usize = 8;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub(crate) struct TitleBlock {
    #[schemars(description = "Plannummer or Zeichnungsnummer exactly as printed, else null")]
    pub(crate) document_number: Option<String>,
    #[schemars(description = "the Index of this state as printed, a letter or a number without the word Index, else null")]
    pub(crate) revision: Option<String>,
    #[schemars(description = "the date printed with that Index or the Plandatum, as YYYY-MM-DD, else null")]
    pub(crate) revision_date: Option<String>,
    #[schemars(description = "the Maßstab of the sheet as printed, e.g. 1:100, else null")]
    pub(crate) scale: Option<String>,
    #[schemars(description = "the Planinhalt of the sheet as printed, else null")]
    pub(crate) title: Option<String>,
}

impl TitleBlock {
    pub(crate) fn names_the_sheet(&self) -> bool {
        self.document_number.is_some()
    }

    pub(crate) fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    pub(crate) fn or(self, other: Self) -> Self {
        Self {
            document_number: self.document_number.or(other.document_number),
            revision: self.revision.or(other.revision),
            revision_date: self.revision_date.or(other.revision_date),
            scale: self.scale.or(other.scale),
            title: self.title.or(other.title),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub(crate) struct Frame {
    pub(crate) left: f32,
    pub(crate) top: f32,
    pub(crate) right: f32,
    pub(crate) bottom: f32,
}

impl Frame {
    pub(crate) fn holds(&self, bounds: Rect, page: &Page) -> bool {
        let (x, y) = ((bounds.x0 + bounds.x1) / 2.0 / page.width.max(1.0), (bounds.y0 + bounds.y1) / 2.0 / page.height.max(1.0));
        (self.left..=self.right).contains(&x) && (self.top..=self.bottom).contains(&y)
    }
}

#[derive(Debug, Clone, PartialEq, Default)]
pub(crate) struct Printed {
    pub(crate) title_block: TitleBlock,
    pub(crate) frame: Option<Frame>,
}

#[derive(Debug, Clone)]
struct Figure {
    text: String,
    bounds: Rect,
}

static NUMBER_LABEL: Lazy<Regex> = lazy_regex!(r"(?i)(?:plan|zeichnungs?|zeichn|blatt|drawing|dwg|sheet)\.?\s*[-_]?\s*(?:nr|nummer|no|number|#)\b\.?\s*:?");
static INDEX_LABEL: Lazy<Regex> = lazy_regex!(r"(?i)(?:^|[^\w-])(?:plan[-\s]?)?(?:index|idx|rev(?:ision)?)\b\.?\s*:?");
static SCALE_LABEL: Lazy<Regex> = lazy_regex!(r"(?i)(?:^|[^\w-])(?:ma(?:ß|ss)stab|scale|m)\b\.?\s*:?");
static DATE_LABEL: Lazy<Regex> = lazy_regex!(r"(?i)(?:^|[^\w-])(?:plan)?(?:datum|stand|date)\b\.?\s*:?");
static TITLE_LABEL: Lazy<Regex> = lazy_regex!(r"(?i)(?:^|[^\w-])(?:planinhalt|plantitel|planbezeichnung|drawing title)\b\.?\s*:?");
static SCALE: Lazy<Regex> = lazy_regex!(r"\b1\s*:\s*\d{1,5}(?:[.,]\d+)?\b");
static NUMBER_VALUE: Lazy<Regex> = lazy_regex!(r"^[A-Za-z0-9ÄÖÜäöü][A-Za-z0-9ÄÖÜäöü._/\-]*$");
static INDEX_VALUE: Lazy<Regex> = lazy_regex!(r"^(?:[A-Za-z]|\d{1,3})$");
static DATE: Lazy<Regex> = lazy_regex!(r"\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})\b");
static VIEW_TITLE: Lazy<Regex> = lazy_regex!(r"(?i)grundriss|schnitt|ansicht|plan\b|detail|elevation|section");
static NOT_TO_SCALE: Lazy<Regex> = lazy_regex!(r"(?i)nicht\s+ma(?:ß|ss)st(?:ä|ae)blich|not\s+to\s+scale|ohne\s+ma(?:ß|ss)stab|\bo\.\s*M\.");
static FLOOR_PLAN: Lazy<Regex> = lazy_regex!(r"(?i)grundriss|floor\s*plan|\wplan\b");
static STOREY_LABEL: Lazy<Regex> = lazy_regex!(r"(?i)(?:^|[^\w-])(?:gescho(?:ss|ß)|ebene|etage|stockwerk)\b\.?\s*:?");
static STOREY_TITLE: Lazy<Regex> = lazy_regex!(
    r"(?i)^(?:\d\s*\.\s*)?(?:erdgescho(?:ss|ß)|kellergescho(?:ss|ß)|untergescho(?:ss|ß)|obergescho(?:ss|ß)|dachgescho(?:ss|ß)|tiefparterre|hochparterre|parterre|souterrain)$"
);
static UPPER_STOREY: Lazy<Regex> = lazy_regex!(r"(?i)(?:^|[^\w.])(\d)\s*\.?\s*(?:OG|Obergescho(?:ss|ß))\b");
static NAMED_STOREY: Lazy<Regex> = lazy_regex!(
    r"(?i)(?:^|[^\w.])(EG|Erdgescho(?:ss|ß)|KG|Kellergescho(?:ss|ß)|UG|Untergescho(?:ss|ß)|OG|Obergescho(?:ss|ß)|DG|Dachgescho(?:ss|ß)|Tiefparterre|Hochparterre|Parterre|Souterrain|ground\s+floor|basement)\b"
);

fn fits(pattern: &Regex, text: &str) -> bool {
    pattern.is_match(text)
}

pub(crate) fn printed(page: &Page) -> Printed {
    let figures = figures(page);
    let mut used = Vec::new();
    let mut value = |label: &Regex, accept: &dyn Fn(&str) -> Option<String>| {
        let (text, bounds) = labelled(&figures, label, accept)?;
        used.push(bounds);
        Some(text)
    };
    let number = value(&NUMBER_LABEL, &sheet_number_in);
    let revision = value(&INDEX_LABEL, &|text| first_word(text).filter(|word| fits(&INDEX_VALUE, word)));
    let labelled_scale = value(&SCALE_LABEL, &scale_in);
    let date = value(&DATE_LABEL, &date_in);
    let title = value(&TITLE_LABEL, &|text| Some(clean(text)).filter(|text| text.chars().count() > 2 && text.chars().count() <= LONGEST_VALUE_CHARS));
    let scale = labelled_scale.or_else(|| only_scale(&figures));
    let title_block = TitleBlock { document_number: number, revision, revision_date: date, scale, title };
    let frame = used.into_iter().reduce(Rect::union).filter(|_| title_block.names_the_sheet()).map(|bounds| Frame {
        left: (bounds.x0 / page.width.max(1.0)).clamp(0.0, 1.0),
        top: (bounds.y0 / page.height.max(1.0)).clamp(0.0, 1.0),
        right: (bounds.x1 / page.width.max(1.0)).clamp(0.0, 1.0),
        bottom: (bounds.y1 / page.height.max(1.0)).clamp(0.0, 1.0),
    });
    Printed { title_block, frame }
}

pub(crate) fn names_a_drawing(page: &Page) -> bool {
    let titles: Vec<&str> = printed_lines(page).into_iter().map(str::trim).filter(|line| is_title(line)).collect();
    let titled = titles.iter().any(|line| fits(&VIEW_TITLE, line));
    let scaled = titles.iter().any(|line| fits(&SCALE, line) || fits(&NOT_TO_SCALE, line));
    (titled && scaled) || labelled(&figures(page), &NUMBER_LABEL, &sheet_number_in).is_some()
}

pub(crate) fn storey_named(page: &Page) -> Option<Storey> {
    let figures = figures(page);
    let field = labelled(&figures, &STOREY_LABEL, &|text| only(storeys_in(text)).map(|_| text.to_owned())).and_then(|(text, _)| only(storeys_in(&text)));
    let titled = |pattern: &Regex| only(figures.iter().filter(|figure| fits(pattern, &figure.text)).flat_map(|figure| storeys_in(&figure.text)).collect());
    field.or_else(|| titled(&FLOOR_PLAN)).or_else(|| titled(&STOREY_TITLE))
}

fn storeys_in(text: &str) -> Vec<Storey> {
    let (numbered, worded) = (&*UPPER_STOREY, &*NAMED_STOREY);
    let upper = numbered.captures_iter(text).filter_map(|found| Storey::upper(found.get(1)?.as_str().parse().ok()?));
    let rest = numbered.replace_all(text, " ");
    let words = worded.captures_iter(&rest).filter_map(|found| Storey::abbreviated(found.get(1)?.as_str()));
    let mut named: Vec<Storey> = Vec::new();
    for storey in upper.chain(words) {
        if !named.contains(&storey) {
            named.push(storey);
        }
    }
    named
}

fn only(storeys: Vec<Storey>) -> Option<Storey> {
    let first = *storeys.first()?;
    storeys.iter().all(|storey| *storey == first).then_some(first)
}

fn is_title(line: &str) -> bool {
    !line.is_empty() && line.split_whitespace().count() <= TITLE_WORDS && !line.ends_with(['.', ',', ';'])
}

fn printed_lines(page: &Page) -> Vec<&str> {
    let mut lines = Vec::new();
    for block in &page.blocks {
        match block {
            Block::Text(text) => lines.extend(text.lines.iter().map(|line| line.text.as_str())),
            Block::Table(table) => lines.extend(table.rows.iter().flatten().flatten().map(String::as_str)),
        }
    }
    lines
}

fn figures(page: &Page) -> Vec<Figure> {
    let mut out = Vec::new();
    for block in &page.blocks {
        match block {
            Block::Text(text) => out.extend(text.lines.iter().map(|line| Figure { text: clean(&line.text), bounds: line.bounds })),
            Block::Table(table) => {
                let rows = table.rows.len().max(1) as f32;
                for (row_at, row) in table.rows.iter().enumerate() {
                    let columns = row.len().max(1) as f32;
                    for (column_at, cell) in row.iter().enumerate() {
                        let Some(text) = cell.as_deref().map(clean).filter(|text| !text.is_empty()) else { continue };
                        let (width, height) = (table.bounds.width() / columns, table.bounds.height() / rows);
                        let (x0, y0) = (table.bounds.x0 + width * column_at as f32, table.bounds.y0 + height * row_at as f32);
                        out.push(Figure { text, bounds: Rect { x0, y0, x1: x0 + width, y1: y0 + height } });
                    }
                }
            }
        }
    }
    out
}

fn labelled(figures: &[Figure], label: &Regex, accept: &dyn Fn(&str) -> Option<String>) -> Option<(String, Rect)> {
    figures.iter().filter(|figure| figure.text.chars().count() <= LONGEST_VALUE_CHARS).find_map(|figure| {
        let found = label.find(&figure.text)?;
        let behind = figure.text.get(found.end()..).unwrap_or_default();
        if let Some(value) = accept(behind) {
            return Some((value, figure.bounds));
        }
        if !clean(behind).is_empty() {
            return None;
        }
        let size = figure.bounds.height().max(1.0);
        let beside = figures.iter().filter(|other| {
            let level = ((other.bounds.y0 + other.bounds.y1) - (figure.bounds.y0 + figure.bounds.y1)).abs() / 2.0 <= SAME_LINE_HEIGHTS * size;
            let gap = other.bounds.x0 - figure.bounds.x1;
            level && (-0.5 * size..=RIGHT_REACH_HEIGHTS * size).contains(&gap)
        });
        let under = figures.iter().filter(|other| {
            let drop = other.bounds.y0 - figure.bounds.y1;
            let overlaps = other.bounds.x0 <= figure.bounds.x1 + size && other.bounds.x1 >= figure.bounds.x0 - size;
            overlaps && (-0.3 * size..=BELOW_REACH_HEIGHTS * size).contains(&drop)
        });
        let nearest = |near: &mut dyn Iterator<Item = &Figure>, distance: &dyn Fn(&Figure) -> f32| {
            near.filter(|other| other.bounds != figure.bounds)
                .min_by(|a, b| distance(a).total_cmp(&distance(b)))
                .and_then(|other| Some((accept(&other.text)?, other.bounds)))
        };
        let (value, bounds) = nearest(&mut { beside }, &|other| other.bounds.x0 - figure.bounds.x1)
            .or_else(|| nearest(&mut { under }, &|other| other.bounds.y0 - figure.bounds.y1))?;
        Some((value, figure.bounds.union(bounds)))
    })
}

fn clean(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ").trim_matches([' ', ':', ';', ',']).to_owned()
}

fn sheet_number_in(text: &str) -> Option<String> {
    first_word(text).filter(|word| fits(&NUMBER_VALUE, word) && word.chars().any(|c| c.is_ascii_digit()))
}

fn first_word(text: &str) -> Option<String> {
    clean(text).split(' ').next().filter(|word| !word.is_empty()).map(str::to_owned)
}

fn scale_in(text: &str) -> Option<String> {
    SCALE.find(text).map(|found| found.as_str().split_whitespace().collect())
}

fn only_scale(figures: &[Figure]) -> Option<String> {
    let mut seen: Vec<String> = figures.iter().filter_map(|figure| scale_in(&figure.text)).collect();
    seen.sort();
    seen.dedup();
    match seen.as_slice() {
        [only] => Some(only.clone()),
        _ => None,
    }
}

fn date_in(text: &str) -> Option<String> {
    let found = DATE.captures(text)?;
    let part = |at: usize| found.get(at).and_then(|digits| digits.as_str().parse::<u32>().ok());
    let (day, month, year) = (part(1)?, part(2)?, part(3)?);
    let year = if year < 100 { 2000 + year } else { year };
    ((1..=31).contains(&day) && (1..=12).contains(&month) && (1900..=2100).contains(&year)).then(|| format!("{year:04}-{month:02}-{day:02}"))
}

#[cfg(test)]
mod understand_title_block {
    use super::*;
    use crate::read::understanding::{RAISE_THE_VERSION, look, pinned};
    use reader::{Ink, Line, Table, TextBlock};

    fn line(text: &str, x0: f32, y0: f32) -> Line {
        Line {
            text: text.to_owned(),
            bounds: Rect { x0, y0, x1: x0 + 6.0 * text.chars().count() as f32, y1: y0 + 10.0 },
            size: 10.0,
            bold: false,
            tints: Vec::new(),
        }
    }

    fn sheet(blocks: Vec<Block>) -> Page {
        Page { number: 1, width: 1000.0, height: 700.0, blocks, ink: Ink::default() }
    }

    fn text(lines: Vec<Line>) -> Block {
        Block::Text(TextBlock { bounds: Rect { x0: 0.0, y0: 0.0, x1: 1000.0, y1: 700.0 }, turn: 0, lines })
    }

    #[test]
    fn values_are_read_behind_beside_and_below_their_labels() {
        let page = sheet(vec![text(vec![
            line("Grundriss Erdgeschoss", 100.0, 40.0),
            line("Plan-Nr.: A-101", 800.0, 600.0),
            line("Index", 800.0, 620.0),
            line("C", 840.0, 620.0),
            line("Maßstab", 800.0, 640.0),
            line("1 : 100", 800.0, 652.0),
            line("Datum: 03.07.2024", 800.0, 670.0),
        ])]);
        let read = printed(&page);
        let expected = TitleBlock {
            document_number: Some("A-101".to_owned()),
            revision: Some("C".to_owned()),
            revision_date: Some("2024-07-03".to_owned()),
            scale: Some("1:100".to_owned()),
            title: None,
        };
        assert_eq!(read.title_block, expected);
        assert!(read.frame.is_some_and(|frame| frame.left >= 0.79 && frame.top >= 0.85 && frame.bottom <= 0.98), "{:?}", read.frame);
    }

    #[test]
    fn a_table_cell_is_read_like_a_line() {
        let rows =
            vec![vec![Some("Zeichnungsnummer".to_owned()), Some("2024-17/03".to_owned())], vec![Some("Planinhalt".to_owned()), Some("Schnitt A-A".to_owned())]];
        let page = sheet(vec![Block::Table(Table { bounds: Rect { x0: 700.0, y0: 600.0, x1: 1000.0, y1: 640.0 }, rows, tints: Vec::new() })]);
        let read = printed(&page).title_block;
        assert_eq!(read.document_number.as_deref(), Some("2024-17/03"));
        assert_eq!(read.title.as_deref(), Some("Schnitt A-A"));
    }

    #[test]
    fn a_page_of_running_text_has_no_title_block() {
        let page = sheet(vec![text(vec![line("Die Planung umfasst drei Geschosse im Maßstab der Umgebung.", 50.0, 50.0)])]);
        assert!(printed(&page).title_block.is_empty());
        assert_eq!(printed(&page).frame, None);
    }

    fn lines(shown: &[&str]) -> Page {
        sheet(vec![text(shown.iter().enumerate().map(|(at, words)| line(words, 50.0, 40.0 + 20.0 * at as f32)).collect())])
    }

    #[test]
    fn one_storey_named_by_a_geschoss_field_a_plan_title_or_a_storey_title_is_taken_and_two_are_not() {
        let storey = |shown: &[&str]| storey_named(&lines(shown));
        assert_eq!(storey(&["Grundriss Erdgeschoss M 1:100"]), Some(Storey::Ground));
        assert_eq!(storey(&["Grundriss 2. OG"]), Some(Storey::Upper2));
        assert_eq!(storey(&["Grundriss Kellergeschoss"]), Some(Storey::Basement));
        assert_eq!(storey(&["Grundriss EG und 1.OG"]), None);
        assert_eq!(storey(&["Schnitt A-A durch das Erdgeschoss"]), None);
        assert_eq!(storey(&["Planinhalt: Elektroplan Erdgeschoss", "Plan-Nr.: E-EG-301", "Geschoss: EG"]), Some(Storey::Ground));
        assert_eq!(storey(&["Durchbruchsplan Erdgeschoss", "Plannummer: TWP-EG-201", "Erdgeschoss"]), Some(Storey::Ground));
        assert_eq!(storey(&["Floor plan ground floor", "Index B", "1:100"]), Some(Storey::Ground));
        assert_eq!(storey(&["AK aussenkant DG durchgehend", "1. Untergeschoss"]), Some(Storey::LowerGround));
        assert_eq!(storey(&["TIEFPARTERRE"]), Some(Storey::LowerGround));
        assert_eq!(storey(&["HOCHPARTERRE"]), Some(Storey::Ground));
        assert_eq!(storey(&["OBERGESCHOSS"]), Some(Storey::Upper1));
        assert_eq!(storey(&["Grundriss EG", "OG"]), Some(Storey::Ground));
        assert_eq!(storey(&["EG", "OG"]), None);
    }

    #[test]
    fn a_page_names_a_drawing_by_its_sheet_number_or_by_a_view_title_beside_a_scale() {
        let named = |shown: &[&str]| names_a_drawing(&lines(shown));
        assert!(named(&["Planinhalt: Grundriss Erdgeschoss", "Plan-Nr.: A-EG-101", "Index: B"]));
        assert!(named(&["Durchbruchsplan Erdgeschoss", "Plannummer: TWP-EG-201", "M 1:100"]));
        assert!(named(&["Note: all dimensions in m, check on site", "Floor plan ground floor", "Index B", "1:100"]));
        assert!(named(&["DG Dachpavillon", "Schemaschnitt quer zur Straße, nicht maßstäblich"]));
        assert!(!named(&["Testprojekt - Grundriss EG, Index A", "Testdokument fuer die Projekt-E-Mail, 2026-11-05."]));
        assert!(!named(&["III. Abschnitt", "ein Lageplan im Maßstab 1:1000 (zweifach),"]));
        assert!(!named(&["Vorbemessung Decke ueber EG", "Tragwerksplanung, Wohnhaus Lindengasse, Stand 05.11.2026"]));
        assert!(!named(&["Die Grundrisse und Schnitte werden im Maßstab 1:100 eingereicht."]));
    }

    #[test]
    fn the_rules_that_name_a_plan_s_storey_are_pinned_with_the_version_a_read_again_compares() {
        let rules = [&*STOREY_LABEL, &*FLOOR_PLAN, &*STOREY_TITLE, &*UPPER_STOREY, &*NAMED_STOREY].map(Regex::as_str);
        assert_eq!(pinned(look::VERSION, &rules), (1, "961bedf36506f8d03f23e239211f3a5789d10290a773ae7d6c807a15c3e52c82".to_owned()), "{RAISE_THE_VERSION}");
    }
}
