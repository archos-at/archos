use super::leaf::{Flow, Leaf, Line, body_style, chars, mark_broken_words, matches, wrapped_span, wrapped_title};
use super::split::Budget;
use super::table::{self, Home, Stretch};
use super::{Cut, Draft, Heading, PATH_SEPARATOR, Pages, Place};
use lazy_regex::{Lazy, Regex, lazy_regex};
use std::collections::{HashMap, HashSet};

const PART: Budget = Budget { capacity: 640, overlap: 96 };
const MIN_HEADINGS: usize = 3;
const MIN_COVERAGE: f64 = 0.5;
const MAX_HEADING_LINE_SHARE: f64 = 0.3;
const MAX_HEADING_CHARS: usize = 120;
const MAX_HEADING_WORDS: usize = 14;
const MAX_WRAPPED_LINES: usize = 3;
const MAX_BOLD_HEADING_CHARS: usize = 90;
const MAX_PLAIN_TITLE_WORDS: usize = 8;
const LARGER: f64 = 1.15;
const SMALLER: f64 = 0.95;
const FURNITURE_PAGE_SHARE: f64 = 0.5;
const FURNITURE_MIN_PAGES: usize = 3;
const CHAPTER_WORDS: [&str; 6] = ["Kapitel", "Abschnitt", "Teil", "Anhang", "Anlage", "Beilage"];
const FINITE_VERBS: [&str; 25] = [
    "ist", "sind", "war", "waren", "wird", "werden", "wurde", "wurden", "hat", "haben", "hatte", "muss", "müssen", "darf", "dürfen", "kann", "können", "soll",
    "sollen", "gilt", "gelten", "bleibt", "bleiben", "erfolgt", "erfolgen",
];

static NUMBERED: Lazy<Regex> = lazy_regex!(r"^(?P<num>[0-9]{1,2}(?:\.[0-9]{1,2}){0,4})\.?\s+(?P<title>\S.*)$");
static WORD_NUMBERED: Lazy<Regex> = lazy_regex!(
    r"^(?P<num>§\s*[0-9]+[a-z]?|(?:Artikel\s+|Art\.\s*)[0-9]+[a-z]?|(?:Anhang|Anlage|Beilage)\s+[A-Z0-9]{1,3}|(?:Kapitel|Abschnitt|Teil)\s+[0-9IVX]{1,4})\.?(?:\s*[:\-–]\s*|\s+|$)(?P<title>.*)$"
);
static DOT_LEADER: Lazy<Regex> = lazy_regex!(r"\.{4,}");
static LETTER: Lazy<Regex> = lazy_regex!(r"[A-Za-zÄÖÜäöüß]");
static TRAILING_PAGE_NUMBER: Lazy<Regex> = lazy_regex!(r"[A-Za-zÄÖÜäöüß]\S*\s+[0-9]{1,3}$");
static LOCATOR_GAP: Lazy<Regex> = lazy_regex!(r"^(§|Art\.)\s*([0-9])");
static DIGITS: Lazy<Regex> = lazy_regex!(r"\d+");

#[derive(Debug)]
struct Found {
    at: usize,
    number: String,
    title: String,
    span: usize,
}

#[derive(Debug)]
struct Head {
    number: String,
    title: String,
    level: u32,
    span: usize,
}

impl Head {
    fn label(&self) -> String {
        format!("{} {}", self.number, self.title).trim().to_owned()
    }
}

#[derive(Debug)]
struct Section<'a> {
    head: Option<(Head, Heading)>,
    lines: &'a [Line<'a>],
}

pub(super) fn cut(leaves: &[&Leaf<'_>]) -> Option<Cut> {
    let lines = body_lines(leaves);
    let sections = sections(&lines, headings(&lines));
    if !usable(&lines, &sections) {
        return None;
    }
    let mut drafts = Vec::new();
    let mut stretches = Vec::new();
    for (order, section) in (0..).zip(&sections) {
        drafts.extend(section_drafts(section, order));
        stretches.extend(section.lines.first().map(|line| section_stretch(line, section, order)));
    }
    drafts.extend(table::captioned(leaves, None));
    Some(Cut { drafts, stretches })
}

fn furniture_key(line: &str) -> String {
    let lowered = line.trim().to_lowercase();
    DIGITS.replace_all(&lowered, "#").into_owned()
}

fn body_lines<'a>(leaves: &[&'a Leaf<'a>]) -> Vec<Line<'a>> {
    let mut seen: HashMap<String, usize> = HashMap::new();
    if leaves.len() >= FURNITURE_MIN_PAGES {
        for leaf in leaves {
            let edge = leaf.lines.iter().take(2).chain(leaf.lines.iter().rev().take(2));
            for key in edge.map(|line| furniture_key(line.text)).collect::<HashSet<_>>() {
                *seen.entry(key).or_default() += 1;
            }
        }
    }
    let threshold = (FURNITURE_PAGE_SHARE * leaves.len() as f64).max(FURNITURE_MIN_PAGES as f64);
    let furniture: HashSet<&str> = seen.iter().filter(|(key, count)| **count as f64 >= threshold && !key.is_empty()).map(|(key, _)| key.as_str()).collect();
    let mut lines: Vec<Line<'a>> =
        leaves.iter().flat_map(|leaf| &leaf.lines).filter(|line| !furniture.contains(furniture_key(line.text).as_str())).copied().collect();
    mark_broken_words(&mut lines);
    lines
}

fn body_size(lines: &[Line<'_>]) -> Option<u32> {
    let mut weights: Vec<(u32, usize)> = Vec::new();
    for line in lines {
        if let Some(size) = line.size {
            match weights.iter_mut().find(|(known, _)| *known == size) {
                Some((_, weight)) => *weight += chars(line.text),
                None => weights.push((size, chars(line.text))),
            }
        }
    }
    weights.iter().rev().max_by_key(|(_, weight)| *weight).map(|(size, _)| *size)
}

fn shape_ok(text: &str) -> bool {
    if chars(text) > MAX_HEADING_CHARS || text.split_whitespace().count() > MAX_HEADING_WORDS || matches(&DOT_LEADER, text) {
        return false;
    }
    if !matches(&LETTER, text) && !matches(&WORD_NUMBERED, text) {
        return false;
    }
    if matches(&NUMBERED, text) && matches(&TRAILING_PAGE_NUMBER, text) {
        return false;
    }
    !text.ends_with(['.', ',', ';'])
}

pub(super) fn normalise_locator(number: &str) -> String {
    let spaced = LOCATOR_GAP.replace(number.trim(), "${1} ${2}").into_owned();
    spaced.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn numbered(text: &str) -> Option<(String, String, bool)> {
    let group = |found: &regex::Captures<'_>, name: &str| found.name(name).map_or("", |group| group.as_str()).to_owned();
    if let Some(found) = WORD_NUMBERED.captures(text) {
        return Some((normalise_locator(&group(&found, "num")), group(&found, "title").trim().to_owned(), true));
    }
    let found = NUMBERED.captures(text)?;
    let (number, title) = (group(&found, "num"), group(&found, "title"));
    title.chars().next().is_some_and(char::is_uppercase).then(|| (number.clone(), title.trim().to_owned(), number.contains('.')))
}

fn title_like(title: &str) -> bool {
    let words: Vec<&str> = title.split_whitespace().collect();
    let Some(last) = words.last() else { return true };
    if words.len() > MAX_PLAIN_TITLE_WORDS {
        return false;
    }
    if words.iter().any(|word| FINITE_VERBS.contains(&word.to_lowercase().trim_matches([',', '.', ';', ':']))) {
        return false;
    }
    !(title.ends_with([',', '-']) || last.chars().next().is_some_and(char::is_lowercase))
}

fn classify(line: &Line<'_>, body: Option<u32>, following: Option<&Line<'_>>) -> Option<(String, String)> {
    if !shape_ok(line.text) {
        return None;
    }
    let ratio = body.zip(line.size).map(|(body, size)| (f64::from(size) / 10.0, f64::from(body) / 10.0));
    if ratio.is_some_and(|(size, body)| size < body * SMALLER) {
        return None;
    }
    let larger = ratio.is_some_and(|(size, body)| size >= body * LARGER);
    let Some((number, title, strong)) = numbered(line.text) else {
        return (larger || (line.bold && chars(line.text) <= MAX_BOLD_HEADING_CHARS)).then(|| (String::new(), line.text.to_owned()));
    };
    let styled = larger || line.bold;
    let runs_on =
        following.is_some_and(|next| next.text.chars().next().is_some_and(char::is_lowercase) && (!styled || (next.size, next.bold) != (line.size, line.bold)));
    if runs_on {
        return None;
    }
    (styled || ((strong || ratio.is_none()) && title_like(&title))).then_some((number, title))
}

fn numeric(number: &str) -> Vec<u32> {
    if !number.starts_with(|first: char| first.is_ascii_digit()) {
        return Vec::new();
    }
    number.split('.').map(|part| part.parse().unwrap_or(u32::MAX)).collect()
}

fn wrap_ok(joined: &str, span: usize) -> bool {
    span <= MAX_WRAPPED_LINES && chars(joined) <= 2 * MAX_HEADING_CHARS && joined.split_whitespace().count() <= 2 * MAX_HEADING_WORDS
}

fn found_headings(lines: &[Line<'_>]) -> Vec<Found> {
    let body = body_size(lines);
    let style = body_style(lines);
    let mut found: Vec<Found> = Vec::new();
    let mut numbering: Vec<u32> = Vec::new();
    let mut overlong: Option<&Line<'_>> = None;
    for (at, line) in lines.iter().enumerate() {
        if found.last().is_some_and(|last| at < last.at + last.span) {
            continue;
        }
        let candidate = classify(line, body, lines.get(at + 1)).filter(|(number, _)| {
            let own = numeric(number);
            own.is_empty() || numbering.is_empty() || own > numbering
        });
        let Some((number, title)) = candidate else {
            overlong = None;
            continue;
        };
        if overlong.is_some_and(|before| number.is_empty() && before.same_style(line)) {
            overlong = Some(line);
            continue;
        }
        overlong = None;
        let own = numeric(&number);
        if !own.is_empty() {
            numbering = own;
        }
        let before = at.checked_sub(1).and_then(|before| lines.get(before));
        let wraps = number.is_empty() && before.is_some_and(|before| before.same_style(line));
        if let Some(last) = found.last_mut().filter(|last| wraps && at == last.at + last.span && last.number.is_empty()) {
            let joined = wrapped_title(&last.title, &[lines.get(at - 1), Some(line)].into_iter().flatten().copied().collect::<Vec<_>>());
            if wrap_ok(&joined, last.span + 1) {
                last.title = joined;
                last.span += 1;
            } else {
                found.pop();
                overlong = Some(line);
            }
            continue;
        }
        let following = lines.get(at + 1).map_or("", |next| next.text);
        if !number.is_empty() && title.is_empty() && !following.is_empty() && shape_ok(following) {
            found.push(Found { at, number, title: following.to_owned(), span: 2 });
        } else if number.is_empty() {
            found.push(Found { at, number, title, span: 1 });
        } else {
            let span = if line.stands_out_from(style) { wrapped_span(lines.get(at..).unwrap_or_default(), |text| numbered(text).is_some()) } else { 1 };
            found.push(Found { at, number, title: wrapped_title(&title, lines.get(at..at + span).unwrap_or_default()), span });
        }
    }
    found
}

fn headings(lines: &[Line<'_>]) -> Vec<(usize, Head)> {
    let found = found_headings(lines);
    let size_at = |at: usize| lines.get(at).and_then(|line| line.size).unwrap_or(0);
    let titled = found.split_first().is_some_and(|(first, rest)| first.number.is_empty() && rest.iter().all(|other| size_at(other.at) < size_at(first.at)));
    let ranked = usize::from(titled);
    let mut sizes: Vec<u32> = found.iter().skip(ranked).map(|heading| size_at(heading.at)).collect();
    sizes.sort_unstable_by(|a, b| b.cmp(a));
    sizes.dedup();
    let chaptered = found.iter().any(|heading| CHAPTER_WORDS.iter().any(|word| heading.number.starts_with(word)));
    let level = |heading: &Found| {
        if heading.number.starts_with(|first: char| first.is_ascii_digit()) {
            heading.number.matches('.').count() + 1
        } else if heading.number.is_empty() {
            sizes.iter().position(|size| *size == size_at(heading.at)).map_or(sizes.len() + 1, |rank| rank + 1)
        } else if chaptered && !CHAPTER_WORDS.iter().any(|word| heading.number.starts_with(word)) {
            2
        } else {
            1
        }
    };
    let levels: Vec<u32> =
        found.iter().enumerate().map(|(nth, heading)| if titled && nth == 0 { 0 } else { u32::try_from(level(heading)).unwrap_or(u32::MAX) }).collect();
    found
        .into_iter()
        .zip(levels)
        .enumerate()
        .map(|(nth, (heading, level))| {
            let number = if titled && nth == 0 { String::new() } else { heading.number };
            (heading.at, Head { number, title: heading.title, level, span: heading.span })
        })
        .collect()
}

fn sections<'a>(lines: &'a [Line<'a>], headings: Vec<(usize, Head)>) -> Vec<Section<'a>> {
    let starts: Vec<usize> = headings.iter().map(|(at, _)| *at).collect();
    let first = starts.first().copied().unwrap_or(lines.len());
    let mut sections = vec![Section { head: None, lines: lines.get(..first).unwrap_or_default() }];
    let mut stack: Vec<(u32, String, String)> = Vec::new();
    let mut taken: HashSet<String> = HashSet::new();
    for (nth, (at, head)) in headings.into_iter().enumerate() {
        while stack.last().is_some_and(|(level, _, _)| *level >= head.level) {
            stack.pop();
        }
        stack.push((head.level, head.label(), head.title.clone()));
        let nearest: Vec<&str> = stack.iter().rev().take(2).rev().map(|(_, _, title)| title.as_str()).collect();
        let base = if head.number.is_empty() { nearest.join(PATH_SEPARATOR) } else { head.number.clone() };
        let mut locator = base.clone();
        let mut counter = 1;
        while !taken.insert(locator.clone()) {
            counter += 1;
            locator = format!("{base} ({counter})");
        }
        let path = stack.iter().map(|(_, label, _)| label.as_str()).collect::<Vec<_>>().join(PATH_SEPARATOR);
        let heading = Heading { id: locator, ids: Vec::new(), title: head.title.clone(), path, depth: head.level };
        let end = starts.get(nth + 1).copied().unwrap_or(lines.len());
        sections.push(Section { head: Some((head, heading)), lines: lines.get(at..end).unwrap_or_default() });
    }
    sections.retain(|section| !section.lines.is_empty());
    sections
}

fn usable(lines: &[Line<'_>], sections: &[Section<'_>]) -> bool {
    let headed: Vec<&Section<'_>> = sections.iter().filter(|section| section.head.is_some()).collect();
    let total: usize = lines.iter().map(|line| chars(line.text)).sum();
    let covered: usize = headed.iter().flat_map(|section| section.lines).map(|line| chars(line.text)).sum();
    headed.len() >= MIN_HEADINGS
        && total > 0
        && covered as f64 / total as f64 >= MIN_COVERAGE
        && headed.len() as f64 / lines.len() as f64 <= MAX_HEADING_LINE_SHARE
}

fn section_stretch(first: &Line<'_>, section: &Section<'_>, order: u32) -> Stretch {
    let home = section.head.as_ref().map(|(_, heading)| Home { heading: heading.clone(), section: Some(order) });
    Stretch { from: (first.page, first.block), lead: home.as_ref().map_or_else(String::new, |home| home.heading.path.clone()), home }
}

fn section_drafts(section: &Section<'_>, order: u32) -> Vec<Draft> {
    let heading = section.head.as_ref().map(|(_, heading)| heading);
    let body = Flow::of(section.lines.get(section.head.as_ref().map_or(0, |(head, _)| head.span)..).unwrap_or_default());
    let opening = section.lines.first().map_or(0, |line| line.page);
    let closing = section.lines.last().map_or(opening, |line| line.page);
    let place = |pages: Pages, part: usize| Place::Section { pages, order, part: u32::try_from(part + 1).unwrap_or(u32::MAX), heading: heading.cloned() };
    let lead = heading.map_or("", |heading| heading.path.as_str());
    let spans = PART.spans(&body.text);
    if spans.is_empty() {
        return vec![Draft::new(lead.to_owned(), place(Pages { first: opening, last: closing }, 0))];
    }
    let mut drafts = Vec::with_capacity(spans.len());
    let mut seen = 0;
    for (nth, span) in spans.into_iter().enumerate() {
        let first = if nth == 0 { opening } else { body.page_from(span.start.max(seen)).unwrap_or(opening) };
        let last = body.page_from(span.end.saturating_sub(1)).unwrap_or(first);
        seen = span.end;
        drafts.push(Draft::flowing(lead, &body, span, place(Pages { first, last }, nth)));
    }
    drafts
}
