use super::table::{self, Fragment};
use lazy_regex::{Lazy, Regex, lazy_regex};
use reader::{Block, Page, Table};
use std::ops::Range;

const CAPTION_REACH: f32 = 72.0;
const CONTINUATION_TOP: f32 = 140.0;

static WATERMARK: Lazy<Regex> = lazy_regex!(
    r"(?i)^(?:(?:vectorworks\s+)?educational\s+version\s*$|produced\s+by\s+an\s+autodesk\s+(?:student|educational)\s+(?:version|product)|created\s+(?:in|with)\s+an?\s+.*(?:trial|evaluation|educational).*version\s*$|(?:unregistered|evaluation|trial|demo)\s+version\s*$)"
);

static CAPTION: Lazy<Regex> = lazy_regex!(r"^Tabelle\s+(?P<id>[0-9]+[a-z]?)\s*:\s*(?P<title>.*)$");

#[derive(Debug, Clone, Copy)]
pub(super) struct Line<'a> {
    pub(super) page: u32,
    pub(super) text: &'a str,
    pub(super) size: Option<u32>,
    pub(super) bold: bool,
}

#[derive(Debug)]
pub(super) struct LooseTable<'a> {
    pub(super) page: u32,
    pub(super) index: u32,
    pub(super) table: &'a Table,
}

#[derive(Debug)]
pub(super) struct Leaf<'a> {
    pub(super) number: u32,
    pub(super) text: String,
    pub(super) lines: Vec<Line<'a>>,
    pub(super) captioned: Vec<Fragment>,
    pub(super) loose: Vec<LooseTable<'a>>,
}

impl Leaf<'_> {
    pub(super) fn is_written(&self) -> bool {
        !self.lines.is_empty() || !self.captioned.is_empty()
    }
}

pub(super) fn matches(pattern: &Regex, text: &str) -> bool {
    pattern.is_match(text)
}

pub(super) fn leaves(pages: &[Page]) -> Vec<Leaf<'_>> {
    let mut leaves: Vec<Leaf<'_>> = Vec::with_capacity(pages.len());
    for page in pages {
        let continued = leaves.last().filter(|before| before.number.checked_add(1) == Some(page.number)).and_then(|before| before.captioned.last());
        let leaf = leaf(page, continued);
        leaves.push(leaf);
    }
    leaves
}

fn leaf<'a>(page: &'a Page, continued: Option<&Fragment>) -> Leaf<'a> {
    let mut blocks: Vec<Vec<&'a reader::Line>> = Vec::new();
    for block in &page.blocks {
        if let Block::Text(text) = block {
            let kept: Vec<&reader::Line> = text.lines.iter().filter(|line| !line.text.trim().is_empty() && !matches(&WATERMARK, line.text.trim())).collect();
            if !kept.is_empty() {
                blocks.push(kept);
            }
        }
    }
    let text = blocks.iter().map(|block| block.iter().map(|line| line.text.trim()).collect::<Vec<_>>().join("\n")).collect::<Vec<_>>().join("\n\n");
    let placed: Vec<&reader::Line> = blocks.into_iter().flatten().collect();
    let mut captioned: Vec<Fragment> = Vec::new();
    let mut loose = Vec::new();
    for (index, found) in page.blocks.iter().filter_map(|block| if let Block::Table(table) = block { Some(table) } else { None }).enumerate() {
        match fragment(found, page.number, &placed, continued.filter(|_| captioned.is_empty())) {
            Some(fragment) => captioned.push(fragment),
            None if found.rows.len() >= 2 && found.rows.first().is_some_and(|row| !row.is_empty()) => {
                loose.push(LooseTable { page: page.number, index: u32::try_from(index).unwrap_or(u32::MAX), table: found });
            }
            None => {}
        }
    }
    let lines = placed.iter().map(|line| Line { page: page.number, text: line.text.trim(), size: tenths(line.size), bold: line.bold }).collect();
    Leaf { number: page.number, text, lines, captioned, loose }
}

fn tenths(size: f32) -> Option<u32> {
    let rounded = (f64::from(size) * 10.0 + 0.5).floor();
    (rounded >= 1.0 && rounded <= f64::from(u32::MAX)).then_some(rounded as u32)
}

fn fragment(found: &Table, page: u32, lines: &[&reader::Line], continued: Option<&Fragment>) -> Option<Fragment> {
    let rows = table::filled_rows(&found.rows, "/");
    if rows.len() < 2 || rows.first().is_none_or(|row| row.len() < 2) {
        return None;
    }
    if let Some((label, title)) = caption_above(lines, found.bounds.y0) {
        return Some(Fragment { label, title, rows, page, continuation: false });
    }
    let previous = continued.filter(|_| found.bounds.y0 < CONTINUATION_TOP)?;
    Some(Fragment { label: previous.label.clone(), title: previous.title.clone(), rows, page, continuation: true })
}

fn caption_above(lines: &[&reader::Line], top: f32) -> Option<(String, String)> {
    let mut near: Vec<&reader::Line> = lines.iter().copied().filter(|line| line.bounds.y0 >= top - CAPTION_REACH && line.bounds.y1 <= top).collect();
    near.sort_by(|a, b| a.bounds.y0.total_cmp(&b.bounds.y0).then(a.bounds.x0.total_cmp(&b.bounds.x0)));
    let texts: Vec<&str> = near.iter().map(|line| line.text.trim()).collect();
    let (at, found) = texts.iter().enumerate().rev().find_map(|(at, text)| CAPTION.captures(text).map(|found| (at, found)))?;
    let title = std::iter::once(found.name("title").map_or("", |title| title.as_str())).chain(texts.iter().skip(at + 1).copied()).collect::<Vec<_>>().join(" ");
    Some((format!("Tabelle {}", found.name("id").map_or("", |id| id.as_str())), title.trim().to_owned()))
}

#[derive(Debug, Default)]
pub(super) struct Flow {
    pub(super) text: String,
    starts: Vec<(usize, u32)>,
}

impl Flow {
    pub(super) fn of(lines: &[Line<'_>]) -> Self {
        let mut flow = Self::default();
        for line in lines {
            let start = append(&mut flow.text, line.text);
            flow.starts.push((start, line.page));
        }
        flow
    }

    pub(super) fn page_from(&self, at: usize) -> Option<u32> {
        let written = self.text.get(at..).map_or(at, |rest| at + rest.len() - rest.trim_start().len());
        let after = self.starts.partition_point(|(start, _)| *start <= written);
        self.starts.get(after.checked_sub(1)?).map(|(_, page)| *page)
    }

    pub(super) fn under(&self, lead: &str, span: Range<usize>, opening: u32) -> (String, Vec<(usize, u32)>) {
        let body = self.text.get(span.clone()).unwrap_or_default();
        let (text, shift) = if lead.is_empty() { (body.to_owned(), 0) } else { (format!("{lead}\n\n{body}").trim_end().to_owned(), lead.len() + 2) };
        let inside = self.starts.iter().filter(|(start, _)| span.contains(start)).map(|(start, page)| (start - span.start + shift, *page));
        (text, std::iter::once((0, opening)).chain(inside).collect())
    }
}

pub(super) fn joined<'a>(lines: impl IntoIterator<Item = &'a str>) -> String {
    lines.into_iter().fold(String::new(), |mut text, line| {
        append(&mut text, line);
        text
    })
}

fn append(text: &mut String, line: &str) -> usize {
    let broken_word = text.strip_suffix('-').and_then(|rest| rest.chars().next_back()).is_some_and(|last| last.is_alphanumeric() || last == '_');
    if broken_word && line.starts_with(|first: char| first.is_ascii_lowercase() || matches!(first, 'ä' | 'ö' | 'ü' | 'ß')) {
        text.pop();
    } else if !text.is_empty() {
        text.push('\n');
    }
    let start = text.len();
    text.push_str(line);
    start
}

pub(super) fn chars(text: &str) -> usize {
    text.chars().count()
}
