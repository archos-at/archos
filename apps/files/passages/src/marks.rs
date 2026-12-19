use super::Pages;
use lazy_regex::{Lazy, Regex, lazy_regex};
use reader::{Colour, Page, Tint};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::ops::{Range, RangeInclusive};

static CONTENT_LEGEND: Lazy<Regex> = lazy_regex!(r"(?i)\bblau\s*=\s*inhaltliche\s+Änderung(?:\s+gegenüber\s+(?P<against>[^\n]*\S))?");
static EDITORIAL_LEGEND: Lazy<Regex> = lazy_regex!(r"(?i)\bgrün\s*=\s*editorielle\s+Änderung");
static WEB_ADDRESS: Lazy<Regex> = lazy_regex!(r"^(?:https?://|www\.)\S+$");
const BLUE: RangeInclusive<f32> = 190.0..=260.0;
const GREEN: RangeInclusive<f32> = 80.0..=160.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Content,
    Editorial,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Mark {
    pub start: usize,
    pub end: usize,
    pub kind: Kind,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Changes {
    pub against: Option<String>,
    pub marks: Vec<Mark>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Legend {
    content: Colour,
    editorial: Colour,
    against: Option<String>,
    stated_on: u32,
    unpainted: BTreeSet<u32>,
}

impl Legend {
    pub(super) fn of(pages: &[Page]) -> Option<Self> {
        let (stated_on, stated) =
            pages.iter().map(|page| (page.number, page.text())).find(|(_, text)| CONTENT_LEGEND.is_match(text) && EDITORIAL_LEGEND.is_match(text))?;
        let against = CONTENT_LEGEND.captures(&stated).and_then(|found| found.name("against")).map(|against| against.as_str().to_owned());
        let mut written: BTreeMap<Colour, usize> = BTreeMap::new();
        for tint in pages.iter().flat_map(|page| page.blocks.iter()).flat_map(painted) {
            *written.entry(tint.colour).or_default() += tint.end.saturating_sub(tint.start);
        }
        let most = |hues: &RangeInclusive<f32>| {
            written.iter().filter(|(colour, _)| hues.contains(&colour.hue())).max_by_key(|(_, count)| **count).map(|(colour, _)| *colour)
        };
        let unpainted = pages.iter().filter(|page| page.ink.glyphs == 0).map(|page| page.number).collect();
        Some(Self { content: most(&BLUE)?, editorial: most(&GREEN)?, against, stated_on, unpainted })
    }

    pub(super) fn unpainted_on_its_page(&self, pages: &[Page]) -> Vec<Page> {
        let mut quiet = pages.to_vec();
        for block in quiet.iter_mut().filter(|page| page.number == self.stated_on).flat_map(|page| page.blocks.iter_mut()) {
            match block {
                reader::Block::Text(text) => text.lines.iter_mut().for_each(|line| line.tints.clear()),
                reader::Block::Table(table) => table.tints.clear(),
            }
        }
        quiet
    }

    pub(super) fn reads(&self, pages: Pages) -> bool {
        !(pages.first..=pages.last).any(|page| self.unpainted.contains(&page))
    }

    pub(super) fn changes(&self, text: &str, tints: &[Tint]) -> Changes {
        let mut marks: Vec<Mark> = Vec::new();
        for tint in tints {
            let Some(kind) = self.kind(tint.colour).filter(|_| !text.get(tint.start..tint.end).is_some_and(|run| WEB_ADDRESS.is_match(run.trim()))) else {
                continue;
            };
            let (start, end) = (chars_before(text, tint.start), chars_before(text, tint.end));
            match marks.last_mut() {
                Some(last) if last.kind == kind && only_space(text, last.end..start) => last.end = end,
                _ if start < end => marks.push(Mark { start, end, kind }),
                _ => {}
            }
        }
        Changes { against: self.against.clone(), marks }
    }

    fn kind(&self, colour: Colour) -> Option<Kind> {
        if self.content == colour {
            Some(Kind::Content)
        } else if self.editorial == colour {
            Some(Kind::Editorial)
        } else {
            None
        }
    }
}

fn painted(block: &reader::Block) -> Vec<Tint> {
    match block {
        reader::Block::Text(text) => text.lines.iter().flat_map(|line| line.tints.iter().copied()).collect(),
        reader::Block::Table(table) => table.tints.iter().flatten().flatten().copied().collect(),
    }
}

fn chars_before(text: &str, byte: usize) -> usize {
    text.char_indices().take_while(|(at, _)| *at < byte).count()
}

fn only_space(text: &str, chars: Range<usize>) -> bool {
    text.chars().skip(chars.start).take(chars.end.saturating_sub(chars.start)).all(char::is_whitespace)
}
