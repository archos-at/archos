use super::leaf::{Leaf, Line, chars, joined, matches};
use super::{Draft, Heading, PATH_SEPARATOR, Pages, Place, table};
use regex::Regex;
use std::collections::HashMap;
use std::sync::LazyLock;

const MIN_CLAUSES: usize = 5;
const MIN_COVERAGE: f64 = 0.60;
const MAX_USUAL_CLAUSE: usize = 6000;
const MIN_CONTENTS_ENTRIES: usize = 3;
const MAX_ID_PART_DIGITS: usize = 2;
const MAX_ID_GAP: i64 = 2;
const MAX_FIRST_ID: u32 = 1;
const MAX_CANDIDATES: usize = 2000;
const TITLE_KEY_CHARS: usize = 12;
const SUBJECT_REACH: usize = 4;
const MONTH: &str = "(?:Jänner|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)";

fn edition_footer(lead: &str) -> Option<Regex> {
    Regex::new(&format!(r"^{lead}Ausgabe\s+{MONTH}\s+[0-9]{{4}}\b(?:\s+Rev\.\s*[0-9.]+)?(?:\s+Seite\s+[0-9]+\s+von\s+[0-9]+)?\s*$")).ok()
}

static GUIDELINE_NAME: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(?i)^(?:aenderungen_|erlaeuterungen_|(?:(?:erlaeuterungen|aenderungen)-zu-)?oib-(?:rl|richtlinie)_|oib-rl-[0-9])").ok());
static PUBLISHER: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"^Österreichisches Institut für Bautechnik\b").ok());
static FOOTER: LazyLock<Option<Regex>> = LazyLock::new(|| edition_footer(r".{0,90}?\b"));
static FOOTER_LABEL: LazyLock<Option<Regex>> = LazyLock::new(|| edition_footer(r"(?P<label>\S.{0,88}?)\s+"));
static SUBJECT_EDITION: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(&format!(r"^Ausgabe:\s*{MONTH}\s*[0-9]{{4}}\s*$")).ok());
static SUBJECT_STOP: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"^(?:-|O\s?ia\b|Erläuternde\b|Bemerkungen\b)").ok());
static DOT_LEADER: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"\.{4,}").ok());
static CONTENTS_ENTRY: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"\.{4,}\s*[0-9]+\s*$").ok());
static CLAUSE: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"^([0-9]+(?:\.[0-9]+){0,3})\s+(\S.*)$").ok());
static END_OF_BODY: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"^Impressum\s*$").ok());

#[derive(Debug, Clone)]
struct Opening<'a> {
    at: usize,
    number: Vec<u32>,
    id: &'a str,
    title: &'a str,
}

#[derive(Debug)]
struct Segment<'a> {
    id: &'a str,
    title: &'a str,
    depth: usize,
    lines: Vec<Line<'a>>,
}

pub(super) fn is_guideline(file_name: &str) -> bool {
    matches(&GUIDELINE_NAME, file_name)
}

pub(super) fn cut(leaves: &[&Leaf<'_>], file_name: &str) -> Option<Vec<Draft>> {
    let (contents, body): (Vec<&Leaf<'_>>, Vec<&Leaf<'_>>) = leaves.iter().partition(|leaf| is_contents(leaf));
    let furniture = |line: &&Line<'_>| matches(&PUBLISHER, line.text) || matches(&FOOTER, line.text);
    let lines: Vec<Line<'_>> = body.iter().flat_map(|leaf| &leaf.lines).filter(|line| !furniture(line)).copied().collect();
    let listed = listed(&contents);
    let (preamble, mut segments, mut postamble) = segments(&lines, &listed);
    cut_back_matter(&mut segments, &mut postamble, &back_matter(&contents));
    let all: usize = lines.iter().map(|line| chars(line.text)).sum();
    let after: usize = postamble.iter().map(|line| chars(line.text)).sum();
    let claused: usize = segments.iter().flat_map(|segment| &segment.lines).map(|line| chars(line.text)).sum();
    let mut sizes: Vec<usize> = segments.iter().map(|segment| segment.lines.iter().map(|line| chars(line.text)).sum()).collect();
    sizes.sort_unstable();
    let usual = sizes.get(sizes.len() / 2).copied().unwrap_or(0);
    if segments.len() < MIN_CLAUSES || all == after || (claused as f64 / (all - after) as f64) < MIN_COVERAGE || usual > MAX_USUAL_CLAUSE {
        return None;
    }
    let title = document_title(leaves, file_name);
    let mut drafts = Vec::new();
    for group in preamble.iter().chain(&postamble).collect::<Vec<_>>().chunk_by(|a, b| a.page == b.page) {
        let page = group.first().map_or(0, |line| line.page);
        drafts.push(Draft { text: joined(group.iter().map(|line| line.text)), place: Place::OutsideClauses { page } });
    }
    for (nth, segment) in segments.iter().enumerate() {
        let ancestors = ancestors(&segments, nth);
        let lead = [title.as_str(), ancestors.join(PATH_SEPARATOR).as_str()].into_iter().filter(|line| !line.is_empty()).collect::<Vec<_>>().join("\n");
        let own = format!("{} {}", segment.id, segment.title);
        let path = ancestors.iter().map(String::as_str).chain([own.as_str()]).collect::<Vec<_>>().join(PATH_SEPARATOR);
        let pages = Pages { first: segment.lines.first().map_or(0, |line| line.page), last: segment.lines.last().map_or(0, |line| line.page) };
        let heading = Heading { id: segment.id.to_owned(), title: segment.title.to_owned(), path, depth: u32::try_from(segment.depth).unwrap_or(u32::MAX) };
        drafts.push(Draft { text: format!("{lead}\n\n{}", joined(segment.lines.iter().map(|line| line.text))), place: Place::Clause { pages, heading } });
    }
    drafts.extend(table::captioned(leaves, Some(&title)));
    Some(drafts)
}

fn is_contents(leaf: &Leaf<'_>) -> bool {
    leaf.lines.iter().filter(|line| matches(&CONTENTS_ENTRY, line.text)).count() >= MIN_CONTENTS_ENTRIES
}

fn numbered(text: &str) -> Option<(Vec<u32>, &str, &str)> {
    let found = CLAUSE.as_ref()?.captures(text)?;
    let (id, title) = (found.get(1)?.as_str(), found.get(2)?.as_str());
    let plain = |part: &str| part.len() <= MAX_ID_PART_DIGITS && (part.len() == 1 || !part.starts_with('0'));
    let number = id.split('.').map(|part| if plain(part) { part.parse().ok() } else { None }).collect::<Option<Vec<u32>>>()?;
    Some((number, id, title))
}

fn title_key(title: &str) -> String {
    let lead = DOT_LEADER.as_ref().and_then(|dots| dots.split(title).next()).unwrap_or(title);
    lead.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase().chars().take(TITLE_KEY_CHARS).collect()
}

fn contents_entries<'a>(leaf: &'a Leaf<'a>) -> impl Iterator<Item = &'a str> {
    leaf.lines.iter().map(|line| line.text).filter(|text| matches(&CONTENTS_ENTRY, text))
}

fn listed<'a>(contents: &[&'a Leaf<'a>]) -> HashMap<&'a str, String> {
    let mut listed = HashMap::new();
    for (_, id, title) in contents.iter().flat_map(|leaf| contents_entries(leaf)).filter_map(numbered) {
        listed.entry(id).or_insert_with(|| title_key(title));
    }
    if listed.len() >= MIN_CLAUSES { listed } else { HashMap::new() }
}

fn back_matter(contents: &[&Leaf<'_>]) -> Vec<String> {
    let mut trailing = Vec::new();
    for leaf in contents {
        let mut entries = Vec::new();
        let mut numbered_seen = false;
        for entry in contents_entries(leaf) {
            if numbered(entry).is_some() {
                numbered_seen = true;
                entries.clear();
            } else {
                entries.push(title_key(entry));
            }
        }
        if numbered_seen {
            trailing = entries;
        }
    }
    trailing.retain(|key| !key.is_empty());
    trailing
}

fn follows(candidate: &[u32], previous: Option<&[u32]>) -> bool {
    let Some(previous) = previous else { return candidate.len() == 1 && candidate.first().is_some_and(|first| *first <= MAX_FIRST_ID) };
    if candidate.len() > previous.len() {
        return candidate.starts_with(previous) && candidate.iter().skip(previous.len()).all(|part| *part == 1);
    }
    let level = candidate.len() - 1;
    let step = candidate.get(level).zip(previous.get(level)).map(|(own, before)| i64::from(*own) - i64::from(*before));
    candidate.get(..level) == previous.get(..level) && step.is_some_and(|step| (1..=MAX_ID_GAP).contains(&step))
}

fn openings<'a>(body: &[Line<'a>], listed: &HashMap<&str, String>) -> Vec<Opening<'a>> {
    let contradicts = |id: &str, title: &str| {
        listed.get(id).is_some_and(|expected| {
            let actual = title_key(title);
            !expected.starts_with(&actual) && !actual.starts_with(expected.as_str())
        })
    };
    let candidates: Vec<Opening<'a>> = body
        .iter()
        .enumerate()
        .filter(|(_, line)| !matches(&DOT_LEADER, line.text))
        .filter_map(|(at, line)| numbered(line.text).map(|(number, id, title)| Opening { at, number, id, title }))
        .filter(|opening| opening.title.starts_with(char::is_uppercase))
        .filter(|opening| !contradicts(opening.id, opening.title))
        .collect();
    if candidates.len() > MAX_CANDIDATES {
        return Vec::new();
    }
    let mut scores: Vec<(u32, u32)> = Vec::with_capacity(candidates.len());
    let mut links: Vec<Option<usize>> = Vec::with_capacity(candidates.len());
    for candidate in &candidates {
        let anchor = u32::from(listed.contains_key(candidate.id));
        let mut score = if follows(&candidate.number, None) { (anchor, 1) } else { (0, 0) };
        let mut link = None;
        for (earlier, (before, reached)) in candidates.iter().zip(&scores).enumerate() {
            let extended = (reached.0 + anchor, reached.1 + 1);
            if *reached != (0, 0) && extended > score && follows(&candidate.number, Some(&before.number)) {
                (score, link) = (extended, Some(earlier));
            }
        }
        scores.push(score);
        links.push(link);
    }
    let best = scores.iter().enumerate().rev().max_by_key(|(_, score)| **score).filter(|(_, score)| **score != (0, 0)).map(|(at, _)| at);
    let mut chain: Vec<Opening<'a>> =
        std::iter::successors(best, |at| links.get(*at).copied().flatten()).filter_map(|at| candidates.get(at).cloned()).collect();
    chain.reverse();
    chain
}

fn segments<'a>(lines: &[Line<'a>], listed: &HashMap<&str, String>) -> (Vec<Line<'a>>, Vec<Segment<'a>>, Vec<Line<'a>>) {
    let body_end = lines.iter().position(|line| matches(&END_OF_BODY, line.text)).unwrap_or(lines.len());
    let (body, after) = lines.split_at(body_end);
    let mut openings = openings(body, listed).into_iter().peekable();
    let mut preamble = Vec::new();
    let mut segments: Vec<Segment<'a>> = Vec::new();
    for (at, line) in body.iter().enumerate() {
        if let Some(opening) = openings.next_if(|opening| opening.at == at) {
            segments.push(Segment { id: opening.id, title: opening.title.trim(), depth: opening.number.len(), lines: Vec::new() });
        }
        match segments.last_mut() {
            Some(segment) => segment.lines.push(*line),
            None => preamble.push(*line),
        }
    }
    (preamble, segments, after.to_vec())
}

fn cut_back_matter<'a>(segments: &mut [Segment<'a>], postamble: &mut Vec<Line<'a>>, keys: &[String]) {
    let Some(last) = segments.last_mut().filter(|_| !keys.is_empty()) else { return };
    let opens = |at: usize, line: &Line<'_>| {
        let key = title_key(line.text);
        let opens_page = last.lines.get(at - 1).is_some_and(|before| before.page != line.page);
        let names = |entry: &String| key == *entry || key.starts_with(&format!("{entry} "));
        !matches(&DOT_LEADER, line.text) && (keys.contains(&key) || (opens_page && keys.iter().any(names)))
    };
    if let Some(at) = last.lines.iter().enumerate().skip(1).find(|(at, line)| opens(*at, line)).map(|(at, _)| at) {
        postamble.splice(0..0, last.lines.split_off(at));
    }
}

fn ancestors(segments: &[Segment<'_>], nth: usize) -> Vec<String> {
    let mut path = Vec::new();
    let mut depth = segments.get(nth).map_or(0, |segment| segment.depth);
    for candidate in segments.iter().take(nth).rev() {
        if candidate.depth < depth {
            path.push(format!("{} {}", candidate.id, candidate.title));
            depth = candidate.depth;
            if depth == 1 {
                break;
            }
        }
    }
    path.reverse();
    path
}

fn document_title(leaves: &[&Leaf<'_>], file_name: &str) -> String {
    let lines: Vec<&str> = leaves.iter().flat_map(|leaf| &leaf.lines).map(|line| line.text).collect();
    let mut labels: Vec<(&str, usize)> = Vec::new();
    for label in lines.iter().filter_map(|line| FOOTER_LABEL.as_ref()?.captures(line)?.name("label")).map(|label| label.as_str().trim()) {
        match labels.iter_mut().find(|(known, _)| *known == label) {
            Some((_, count)) => *count += 1,
            None => labels.push((label, 1)),
        }
    }
    let label = labels.iter().rev().max_by_key(|(_, count)| *count).map_or("", |(label, _)| label);
    let subject = lines.iter().position(|line| matches(&SUBJECT_EDITION, line)).map_or_else(String::new, |edition| {
        let above = lines.get(edition.saturating_sub(SUBJECT_REACH)..edition).unwrap_or_default();
        let stop = above.iter().rposition(|line| matches(&SUBJECT_STOP, line));
        stop.map_or_else(String::new, |stop| above.iter().skip(stop + 1).map(|line| line.trim()).collect::<Vec<_>>().join(" ").trim().to_owned())
    });
    match (label.is_empty(), subject.is_empty()) {
        (false, false) => format!("{label} — {subject}"),
        (false, true) => label.to_owned(),
        (true, false) => subject,
        (true, true) => file_name.to_owned(),
    }
}
