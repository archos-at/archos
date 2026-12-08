use crate::understanding::look::Storey;
use reader::{Block, Page, Rect};
use regex::Regex;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;
use utoipa::ToSchema;

const SAME_LINE_HEIGHTS: f32 = 0.6;
const RIGHT_REACH_HEIGHTS: f32 = 14.0;
const BELOW_REACH_HEIGHTS: f32 = 3.0;
const LONGEST_VALUE_CHARS: usize = 120;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct TitleBlock {
    #[schemars(description = "Plannummer or Zeichnungsnummer exactly as printed, else null")]
    pub document_number: Option<String>,
    #[schemars(description = "the Index of this state as printed, a letter or a number without the word Index, else null")]
    pub revision: Option<String>,
    #[schemars(description = "the date printed with that Index or the Plandatum, as YYYY-MM-DD, else null")]
    pub revision_date: Option<String>,
    #[schemars(description = "the Maßstab of the sheet as printed, e.g. 1:100, else null")]
    pub scale: Option<String>,
    #[schemars(description = "the Planinhalt of the sheet as printed, else null")]
    pub title: Option<String>,
}

impl TitleBlock {
    pub fn names_the_sheet(&self) -> bool {
        self.document_number.is_some()
    }

    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    pub fn or(self, other: Self) -> Self {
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
pub struct Frame {
    pub left: f32,
    pub top: f32,
    pub right: f32,
    pub bottom: f32,
}

impl Frame {
    pub fn holds(&self, bounds: Rect, page: &Page) -> bool {
        let (x, y) = ((bounds.x0 + bounds.x1) / 2.0 / page.width.max(1.0), (bounds.y0 + bounds.y1) / 2.0 / page.height.max(1.0));
        (self.left..=self.right).contains(&x) && (self.top..=self.bottom).contains(&y)
    }
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Printed {
    pub title_block: TitleBlock,
    pub frame: Option<Frame>,
}

#[derive(Debug, Clone)]
struct Figure {
    text: String,
    bounds: Rect,
}

type Pattern = LazyLock<Option<Regex>>;

static NUMBER_LABEL: Pattern =
    LazyLock::new(|| Regex::new(r"(?i)(?:plan|zeichnungs?|zeichn|blatt|drawing|dwg|sheet)\.?\s*[-_]?\s*(?:nr|nummer|no|number|#)\b\.?\s*:?").ok());
static INDEX_LABEL: Pattern = LazyLock::new(|| Regex::new(r"(?i)(?:^|[^\w-])(?:plan[-\s]?)?(?:index|idx|rev(?:ision)?)\b\.?\s*:?").ok());
static SCALE_LABEL: Pattern = LazyLock::new(|| Regex::new(r"(?i)(?:^|[^\w-])(?:ma(?:ß|ss)stab|scale|m)\b\.?\s*:?").ok());
static DATE_LABEL: Pattern = LazyLock::new(|| Regex::new(r"(?i)(?:^|[^\w-])(?:plan)?(?:datum|stand|date)\b\.?\s*:?").ok());
static TITLE_LABEL: Pattern = LazyLock::new(|| Regex::new(r"(?i)(?:^|[^\w-])(?:planinhalt|plantitel|planbezeichnung|drawing title)\b\.?\s*:?").ok());
static SCALE: Pattern = LazyLock::new(|| Regex::new(r"\b1\s*:\s*\d{1,5}(?:[.,]\d+)?\b").ok());
static NUMBER_VALUE: Pattern = LazyLock::new(|| Regex::new(r"^[A-Za-z0-9ÄÖÜäöü][A-Za-z0-9ÄÖÜäöü._/\-]*$").ok());
static INDEX_VALUE: Pattern = LazyLock::new(|| Regex::new(r"^(?:[A-Za-z]|\d{1,3})$").ok());
static DATE: Pattern = LazyLock::new(|| Regex::new(r"\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})\b").ok());
static FLOOR_PLAN: Pattern = LazyLock::new(|| Regex::new(r"(?i)grundriss|floor\s*plan").ok());
static UPPER_STOREY: Pattern = LazyLock::new(|| Regex::new(r"(?i)(?:^|[^\w.])(\d)\s*\.?\s*(?:OG|Obergescho(?:ss|ß))\b").ok());
static NAMED_STOREY: Pattern =
    LazyLock::new(|| Regex::new(r"(?i)(?:^|[^\w.])(EG|Erdgescho(?:ss|ß)|KG|Kellergescho(?:ss|ß)|UG|Untergescho(?:ss|ß)|DG|Dachgescho(?:ss|ß))\b").ok());

fn fits(pattern: &Pattern, text: &str) -> bool {
    pattern.as_ref().is_some_and(|pattern| pattern.is_match(text))
}

pub fn printed(page: &Page) -> Printed {
    let figures = figures(page);
    let mut used = Vec::new();
    let mut value = |label: &Pattern, accept: &dyn Fn(&str) -> Option<String>| {
        let (text, bounds) = labelled(&figures, label.as_ref()?, accept)?;
        used.push(bounds);
        Some(text)
    };
    let number = value(&NUMBER_LABEL, &|text| first_word(text).filter(|word| fits(&NUMBER_VALUE, word) && word.chars().any(|c| c.is_ascii_digit())));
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

pub fn storey_named(page_text: &str) -> Option<Storey> {
    let (numbered, worded) = (UPPER_STOREY.as_ref()?, NAMED_STOREY.as_ref()?);
    let mut named: Vec<Storey> = Vec::new();
    for line in page_text.lines().filter(|line| fits(&FLOOR_PLAN, line)) {
        let upper = numbered.captures_iter(line).filter_map(|found| Storey::upper(found.get(1)?.as_str().parse().ok()?));
        let rest = numbered.replace_all(line, " ");
        let words = worded.captures_iter(&rest).filter_map(|found| Storey::abbreviated(found.get(1)?.as_str()));
        for storey in upper.chain(words) {
            if !named.contains(&storey) {
                named.push(storey);
            }
        }
    }
    match named.as_slice() {
        [only] => Some(*only),
        _ => None,
    }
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

fn first_word(text: &str) -> Option<String> {
    clean(text).split(' ').next().filter(|word| !word.is_empty()).map(str::to_owned)
}

fn scale_in(text: &str) -> Option<String> {
    SCALE.as_ref()?.find(text).map(|found| found.as_str().split_whitespace().collect())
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
    let found = DATE.as_ref()?.captures(text)?;
    let part = |at: usize| found.get(at).and_then(|digits| digits.as_str().parse::<u32>().ok());
    let (day, month, year) = (part(1)?, part(2)?, part(3)?);
    let year = if year < 100 { 2000 + year } else { year };
    ((1..=31).contains(&day) && (1..=12).contains(&month) && (1900..=2100).contains(&year)).then(|| format!("{year:04}-{month:02}-{day:02}"))
}

#[cfg(test)]
mod understand_title_block {
    use super::*;
    use reader::{Ink, Line, Table, TextBlock};

    fn line(text: &str, x0: f32, y0: f32) -> Line {
        Line { text: text.to_owned(), bounds: Rect { x0, y0, x1: x0 + 6.0 * text.chars().count() as f32, y1: y0 + 10.0 }, size: 10.0, bold: false }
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
        let page = sheet(vec![Block::Table(Table { bounds: Rect { x0: 700.0, y0: 600.0, x1: 1000.0, y1: 640.0 }, rows })]);
        let read = printed(&page).title_block;
        assert_eq!(read.document_number.as_deref(), Some("2024-17/03"));
        assert_eq!(read.title.as_deref(), Some("Schnitt A-A"));
    }

    #[test]
    fn every_pattern_is_a_pattern() {
        let all = [
            &NUMBER_LABEL,
            &INDEX_LABEL,
            &SCALE_LABEL,
            &DATE_LABEL,
            &TITLE_LABEL,
            &SCALE,
            &NUMBER_VALUE,
            &INDEX_VALUE,
            &DATE,
            &FLOOR_PLAN,
            &UPPER_STOREY,
            &NAMED_STOREY,
        ];
        assert!(all.iter().all(|pattern| pattern.is_some()));
    }

    #[test]
    fn a_page_of_running_text_has_no_title_block() {
        let page = sheet(vec![text(vec![line("Die Planung umfasst drei Geschosse im Maßstab der Umgebung.", 50.0, 50.0)])]);
        assert!(printed(&page).title_block.is_empty());
        assert_eq!(printed(&page).frame, None);
    }

    #[test]
    fn one_storey_named_by_the_floor_plan_title_is_taken_and_two_are_not() {
        assert_eq!(storey_named("Grundriss Erdgeschoss M 1:100"), Some(Storey::Ground));
        assert_eq!(storey_named("Grundriss 2. OG"), Some(Storey::Upper2));
        assert_eq!(storey_named("Grundriss Kellergeschoss"), Some(Storey::Basement));
        assert_eq!(storey_named("Grundriss EG und 1.OG"), None);
        assert_eq!(storey_named("Schnitt A-A durch das Erdgeschoss"), None);
    }
}
