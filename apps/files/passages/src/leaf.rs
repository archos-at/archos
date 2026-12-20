use super::table::{self, Fragment};
use lazy_regex::{Lazy, Regex, lazy_regex};
use reader::{Block, Page, Table, Tint, Tinted};
use std::collections::{HashMap, HashSet};
use std::ops::Range;

const CAPTION_REACH: f32 = 72.0;
const CONTINUATION_TOP: f32 = 140.0;
const MAX_HEADING_LINES: usize = 6;
const MIN_KNOWN_WORD: usize = 3;

static WATERMARK: Lazy<Regex> = lazy_regex!(
    r"(?i)^(?:(?:vectorworks\s+)?educational\s+version\s*$|produced\s+by\s+an\s+autodesk\s+(?:student|educational)\s+(?:version|product)|created\s+(?:in|with)\s+an?\s+.*(?:trial|evaluation|educational).*version\s*$|(?:unregistered|evaluation|trial|demo)\s+version\s*$)"
);

static CAPTION: Lazy<Regex> = lazy_regex!(r"^Tabelle\s+(?P<id>[0-9]+[a-z]?)\s*:\s*(?P<title>.*)$");

#[derive(Debug, Clone, Copy)]
pub(super) struct Line<'a> {
    pub(super) page: u32,
    pub(super) block: usize,
    pub(super) text: &'a str,
    pub(super) size: Option<u32>,
    pub(super) bold: bool,
    pub(super) word_goes_on: bool,
    pub(super) tints: &'a [Tint],
    pub(super) trimmed: usize,
}

impl Line<'_> {
    pub(super) fn same_style(&self, other: &Self) -> bool {
        self.style() == other.style()
    }

    pub(super) fn same_block(&self, other: &Self) -> bool {
        (self.page, self.block) == (other.page, other.block)
    }

    fn style(&self) -> Style {
        Style { size: self.size, bold: self.bold }
    }

    pub(super) fn stands_out_from(&self, body: Style) -> bool {
        self.size > body.size || (self.bold && !body.bold)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) struct Style {
    size: Option<u32>,
    bold: bool,
}

pub(super) fn body_style(lines: &[Line<'_>]) -> Style {
    let mut written: HashMap<Style, usize> = HashMap::new();
    for line in lines {
        *written.entry(line.style()).or_default() += chars(line.text);
    }
    let most = written.into_iter().max_by_key(|(style, written)| (*written, style.size, !style.bold));
    most.map_or(Style { size: None, bold: false }, |(style, _)| style)
}

#[derive(Debug)]
pub(super) struct LooseTable<'a> {
    pub(super) page: u32,
    pub(super) index: u32,
    pub(super) blocks_above: usize,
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

    pub(super) fn tinted_text(&self, margins: &HashSet<(u32, usize)>) -> Tinted {
        let mut text = Tinted::default();
        for (at, line) in self.lines.iter().enumerate() {
            let opens_a_block = at > 0 && self.lines.get(at - 1).is_some_and(|before| !before.same_block(line));
            text.push_str(if at == 0 {
                ""
            } else if opens_a_block {
                "\n\n"
            } else {
                "\n"
            });
            let painted = !margins.contains(&(self.number, at));
            let tints = if painted { reader::tints_within(line.tints, &(line.trimmed..line.trimmed + line.text.len()), 0) } else { Vec::new() };
            text.push(&Tinted { text: line.text.to_owned(), tints });
        }
        text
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
    let mut tables: Vec<(usize, &'a Table)> = Vec::new();
    for block in &page.blocks {
        match block {
            Block::Text(text) => {
                let kept: Vec<&reader::Line> =
                    text.lines.iter().filter(|line| !line.text.trim().is_empty() && !matches(&WATERMARK, line.text.trim())).collect();
                blocks.extend((!kept.is_empty()).then_some(kept));
            }
            Block::Table(table) => tables.push((blocks.len(), table)),
        }
    }
    let text = blocks.iter().map(|block| block.iter().map(|line| line.text.trim()).collect::<Vec<_>>().join("\n")).collect::<Vec<_>>().join("\n\n");
    let placed: Vec<&reader::Line> = blocks.iter().flatten().copied().collect();
    let mut captioned: Vec<Fragment> = Vec::new();
    let mut loose = Vec::new();
    for (index, (blocks_above, found)) in tables.into_iter().enumerate() {
        match fragment(found, page.number, &placed, continued.filter(|_| captioned.is_empty())) {
            Some(fragment) => captioned.push(fragment),
            None if found.rows.len() >= 2 && found.rows.first().is_some_and(|row| !row.is_empty()) => {
                loose.push(LooseTable { page: page.number, index: u32::try_from(index).unwrap_or(u32::MAX), blocks_above, table: found });
            }
            None => {}
        }
    }
    let line = |block: usize, line: &&'a reader::Line| Line {
        page: page.number,
        block,
        text: line.text.trim(),
        size: tenths(line.size),
        bold: line.bold,
        word_goes_on: false,
        tints: &line.tints,
        trimmed: line.text.len() - line.text.trim_start().len(),
    };
    let lines = blocks.iter().enumerate().flat_map(|(block, lines)| lines.iter().map(move |one| line(block, one))).collect();
    Leaf { number: page.number, text, lines, captioned, loose }
}

fn tenths(size: f32) -> Option<u32> {
    let rounded = (f64::from(size) * 10.0 + 0.5).floor();
    (rounded >= 1.0 && rounded <= f64::from(u32::MAX)).then_some(rounded as u32)
}

fn fragment(found: &Table, page: u32, lines: &[&reader::Line], continued: Option<&Fragment>) -> Option<Fragment> {
    let rows = table::filled_rows(found, "/");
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
    pub(super) tints: Vec<Tint>,
}

impl Flow {
    pub(super) fn of(lines: &[Line<'_>]) -> Self {
        let mut flow = Self::default();
        let mut word_goes_on = false;
        for line in lines {
            let start = append(&mut flow.text, line.text, word_goes_on, "\n");
            flow.starts.push((start, line.page));
            flow.carry(line, start);
            word_goes_on = line.word_goes_on;
        }
        flow
    }

    fn carry(&mut self, line: &Line<'_>, start: usize) {
        if let Some(last) = self.tints.last_mut() {
            last.end = last.end.min(start);
        }
        let inside = |at: usize| start + at.saturating_sub(line.trimmed).min(line.text.len());
        for tint in line.tints {
            reader::extend_tints(&mut self.tints, &self.text, inside(tint.start)..inside(tint.end), Some(tint.colour));
        }
    }

    pub(super) fn page_from(&self, at: usize) -> Option<u32> {
        let written = self.text.get(at..).map_or(at, |rest| at + rest.len() - rest.trim_start().len());
        let after = self.starts.partition_point(|(start, _)| *start <= written);
        self.starts.get(after.checked_sub(1)?).map(|(_, page)| *page)
    }

    pub(super) fn under(&self, lead: &str, span: Range<usize>, opening: u32) -> Under {
        let body = self.text.get(span.clone()).unwrap_or_default();
        let (text, shift) = if lead.is_empty() { (body.to_owned(), 0) } else { (format!("{lead}\n\n{body}").trim_end().to_owned(), lead.len() + 2) };
        let inside = self.starts.iter().filter(|(start, _)| span.contains(start)).map(|(start, page)| (start - span.start + shift, *page));
        let tints = reader::tints_within(&self.tints, &span, shift);
        Under { text, starts: std::iter::once((0, opening)).chain(inside).collect(), tints }
    }

    pub(super) fn whole(self) -> Under {
        Under { text: self.text, starts: self.starts, tints: self.tints }
    }
}

#[derive(Debug)]
pub(super) struct Under {
    pub(super) text: String,
    pub(super) starts: Vec<(usize, u32)>,
    pub(super) tints: Vec<Tint>,
}

fn append(text: &mut String, line: &str, word_goes_on: bool, separator: &str) -> usize {
    if word_goes_on {
        text.pop();
    } else if !text.is_empty() {
        text.push_str(separator);
    }
    let start = text.len();
    text.push_str(line);
    start
}

pub(super) fn wrapped_title(first: &str, lines: &[Line<'_>]) -> String {
    let mut title = first.trim().to_owned();
    let mut word_goes_on = lines.first().is_some_and(|line| line.word_goes_on);
    for line in lines.iter().skip(1) {
        let compound = title.strip_suffix('-').is_some_and(|stem| stem.ends_with(char::is_alphabetic)) && line.text.starts_with(char::is_uppercase);
        append(&mut title, line.text, word_goes_on, if compound { "" } else { " " });
        word_goes_on = line.word_goes_on;
    }
    title
}

pub(super) fn wrapped_span(lines: &[Line<'_>], opens: impl Fn(&str) -> bool) -> usize {
    let Some((head, rest)) = lines.split_first() else { return 0 };
    let run = 1 + rest.iter().take_while(|line| line.same_block(head) && line.same_style(head) && !opens(line.text)).count();
    let ends_like_a_title = lines.get(run - 1).is_some_and(|last| !last.text.ends_with(['.', ',', ';', ':']));
    if run <= MAX_HEADING_LINES && ends_like_a_title { run } else { 1 }
}

pub(super) fn mark_broken_words(lines: &mut [Line<'_>]) {
    let words = Words::of(lines);
    let goes_on: Vec<bool> = lines.windows(2).map(|pair| if let [line, next] = pair { words.goes_on(line.text, next.text) } else { false }).collect();
    for (line, goes_on) in lines.iter_mut().zip(goes_on) {
        line.word_goes_on = goes_on;
    }
}

#[derive(Debug)]
struct Words<'a> {
    inside_lines: HashMap<&'a str, usize>,
    after_a_hyphen: HashSet<&'a str>,
}

impl<'a> Words<'a> {
    fn of(lines: &[Line<'a>]) -> Self {
        let mut words = Self { inside_lines: HashMap::new(), after_a_hyphen: HashSet::new() };
        for line in lines {
            for (before, word) in line.text.split_whitespace().zip(line.text.split_whitespace().skip(1)) {
                *words.inside_lines.entry(bare(word)).or_default() += 1;
                if ends_in_a_hyphen(before) {
                    words.after_a_hyphen.insert(bare(word));
                }
            }
        }
        words
    }

    fn goes_on(&self, line: &str, next: &str) -> bool {
        ends_in_a_hyphen(line) && next.starts_with(char::is_lowercase) && !self.keeps_its_hyphen(line, next)
    }

    fn keeps_its_hyphen(&self, line: &str, next: &str) -> bool {
        let mut ending = line.split_whitespace().rev();
        let stem = ending.next().unwrap_or_default().trim_end_matches('-');
        let listed = ending.next().is_some_and(|before| before.ends_with("-,"));
        let word = bare(next.split_whitespace().next().unwrap_or_default());
        let known = |word: &str| self.inside_lines.get(word).copied().unwrap_or(0);
        (listed || self.after_a_hyphen.contains(word)) && known(word) >= MIN_KNOWN_WORD && known(bare(&format!("{stem}{word}"))) == 0
    }
}

fn bare(word: &str) -> &str {
    word.trim_matches(|edge: char| !edge.is_alphanumeric())
}

fn ends_in_a_hyphen(text: &str) -> bool {
    text.strip_suffix('-').is_some_and(|rest| rest.ends_with(|last: char| last.is_alphanumeric() || last == '_'))
}

pub(super) fn chars(text: &str) -> usize {
    text.chars().count()
}
