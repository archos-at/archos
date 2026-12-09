use super::leaf::{Leaf, Line, chars, joined, matches};
use super::{Draft, Heading, PATH_SEPARATOR, Pages, Place, split, table};
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

const PART_TOKENS: usize = 640;
const OVERLAP_TOKENS: usize = 96;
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

static NUMBERED: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"^(?P<num>[0-9]{1,2}(?:\.[0-9]{1,2}){0,4})\.?\s+(?P<title>\S.*)$").ok());
static WORD_NUMBERED: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(concat!(
        r"^(?P<num>§\s*[0-9]+[a-z]?|(?:Artikel\s+|Art\.\s*)[0-9]+[a-z]?|(?:Anhang|Anlage|Beilage)\s+[A-Z0-9]{1,3}",
        r"|(?:Kapitel|Abschnitt|Teil)\s+[0-9IVX]{1,4})\.?(?:\s*[:\-–]\s*|\s+|$)(?P<title>.*)$",
    ))
    .ok()
});
static DOT_LEADER: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"\.{4,}").ok());
static LETTER: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"[A-Za-zÄÖÜäöüß]").ok());
static TRAILING_PAGE_NUMBER: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"[A-Za-zÄÖÜäöüß]\S*\s+[0-9]{1,3}$").ok());
static LOCATOR_GAP: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"^(§|Art\.)\s*([0-9])").ok());
static SENTENCE_END: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"[.!?:;]\s*$").ok());
static DIGITS: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"\d+").ok());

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

pub(super) fn cut(leaves: &[&Leaf<'_>]) -> Option<Vec<Draft>> {
    let lines = body_lines(leaves);
    let sections = sections(&lines, headings(&lines));
    if !usable(&lines, &sections) {
        return None;
    }
    let mut drafts = Vec::new();
    for (order, section) in sections.iter().enumerate() {
        drafts.extend(section_drafts(section, u32::try_from(order).unwrap_or(u32::MAX)));
    }
    drafts.extend(table::captioned(leaves, None));
    Some(drafts)
}

fn furniture_key(line: &str) -> String {
    let lowered = line.trim().to_lowercase();
    DIGITS.as_ref().map_or_else(|| lowered.clone(), |digits| digits.replace_all(&lowered, "#").into_owned())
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
    leaves.iter().flat_map(|leaf| &leaf.lines).filter(|line| !furniture.contains(furniture_key(line.text).as_str())).copied().collect()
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
    let spaced = LOCATOR_GAP.as_ref().map_or_else(|| number.trim().to_owned(), |gap| gap.replace(number.trim(), "${1} ${2}").into_owned());
    spaced.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn numbered(text: &str) -> Option<(String, String, bool)> {
    let group = |found: &regex::Captures<'_>, name: &str| found.name(name).map_or("", |group| group.as_str()).to_owned();
    if let Some(found) = WORD_NUMBERED.as_ref().and_then(|pattern| pattern.captures(text)) {
        return Some((normalise_locator(&group(&found, "num")), group(&found, "title").trim().to_owned(), true));
    }
    let found = NUMBERED.as_ref().and_then(|pattern| pattern.captures(text))?;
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

fn same_style(a: &Line<'_>, b: &Line<'_>) -> bool {
    a.size == b.size && a.bold == b.bold
}

fn wrap_ok(joined: &str, span: usize) -> bool {
    span <= MAX_WRAPPED_LINES && chars(joined) <= 2 * MAX_HEADING_CHARS && joined.split_whitespace().count() <= 2 * MAX_HEADING_WORDS
}

fn found_headings(lines: &[Line<'_>]) -> Vec<Found> {
    let body = body_size(lines);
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
        if overlong.is_some_and(|before| number.is_empty() && same_style(before, line)) {
            overlong = Some(line);
            continue;
        }
        overlong = None;
        let own = numeric(&number);
        if !own.is_empty() {
            numbering = own;
        }
        let before = at.checked_sub(1).and_then(|before| lines.get(before));
        let wraps = number.is_empty() && before.is_some_and(|before| same_style(before, line));
        if let Some(last) = found.last_mut().filter(|last| wraps && at == last.at + last.span && last.number.is_empty()) {
            let joined = format!("{} {title}", last.title);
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
        } else {
            found.push(Found { at, number, title, span: 1 });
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
        let heading = Heading { id: locator, title: head.title.clone(), path, depth: head.level };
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

#[derive(Debug, Clone, Copy)]
struct Part {
    start: usize,
    end: usize,
    carried: usize,
}

fn packed(lines: &[Line<'_>]) -> Vec<Part> {
    let costs: Vec<usize> = lines.iter().map(|line| split::tokens(line.text) + 1).collect();
    let cost = |range: std::ops::Range<usize>| costs.get(range).unwrap_or_default().iter().sum::<usize>();
    let mut parts = Vec::new();
    let (mut start, mut carried, mut used) = (0, 0, 0);
    for (at, own) in costs.iter().enumerate() {
        if at - start > carried && used + own > PART_TOKENS {
            let floor = (start + carried).max(start + (at - start) / 2);
            let ends_sentence = |line: usize| lines.get(line).is_some_and(|line| matches(&SENTENCE_END, line.text));
            let end = (floor..at).rev().find(|line| ends_sentence(*line)).map_or(at, |line| line + 1);
            parts.push(Part { start, end, carried });
            let mut tail = end;
            while tail > start + 1 && end - tail + 1 < end - start && cost(tail - 1..end) <= OVERLAP_TOKENS {
                tail -= 1;
            }
            (start, carried) = (tail, end - tail);
            used = cost(start..at);
        }
        used += own;
    }
    if lines.len() - start > carried {
        parts.push(Part { start, end: lines.len(), carried });
    }
    parts
}

fn section_drafts(section: &Section<'_>, order: u32) -> Vec<Draft> {
    let mut drafts = Vec::new();
    for (nth, part) in packed(section.lines).into_iter().enumerate() {
        let lines = section.lines.get(part.start..part.end).unwrap_or_default();
        let first = lines.get(part.carried).or(lines.first()).map_or(0, |line| line.page);
        let last = lines.last().map_or(first, |line| line.page);
        let text = match &section.head {
            None => joined(lines.iter().map(|line| line.text)),
            Some((head, heading)) => {
                let body = joined(lines.iter().enumerate().filter(|(at, _)| part.start + at >= head.span).map(|(_, line)| line.text));
                format!("{}\n\n{body}", heading.path).trim_end().to_owned()
            }
        };
        let heading = section.head.as_ref().map(|(_, heading)| heading.clone());
        let place = Place::Section { pages: Pages { first, last }, order, part: u32::try_from(nth + 1).unwrap_or(u32::MAX), heading };
        drafts.push(Draft { text, place });
    }
    drafts
}
