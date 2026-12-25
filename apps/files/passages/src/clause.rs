use super::leaf::{Flow, Leaf, Line, Style, body_style, chars, mark_broken_words, wrapped_span, wrapped_title};
use super::table::{self, Home, Stretch};
use super::{Cut, Draft, Heading, PATH_SEPARATOR, Pages, Place};
use lazy_regex::{Lazy, Regex, lazy_regex};
use std::collections::{HashMap, HashSet};
use std::ops::Range;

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
const MAX_RANGE_MEMBERS: u32 = 60;
const MARGIN_LINES: usize = 3;
pub(super) const MIN_FURNITURE_PAGES: usize = 4;
pub(super) const REPEATED_ON: usize = 3;
const BULLETS: [char; 6] = ['•', '·', '▪', '■', '-', '–'];
static GUIDELINE_NAME: Lazy<Regex> =
    lazy_regex!(r"(?i)^(?:aenderungen_|erlaeuterungen_|(?:(?:erlaeuterungen|aenderungen)-zu-)?oib-(?:rl|richtlinie)_|oib-rl-[0-9])");
static PUBLISHER: Lazy<Regex> = lazy_regex!(r"^Österreichisches Institut für Bautechnik\b");
static FOOTER: Lazy<Regex> = lazy_regex!(
    r"^.{0,90}?\bAusgabe\s+(?:Jänner|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s+[0-9]{4}\b(?:\s+Rev\.\s*[0-9.]+)?(?:\s+Seite\s+[0-9]+\s+von\s+[0-9]+)?\s*$"
);
static FOOTER_LABEL: Lazy<Regex> = lazy_regex!(
    r"^(?P<label>\S.{0,88}?)\s+Ausgabe\s+(?:Jänner|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s+[0-9]{4}\b(?:\s+Rev\.\s*[0-9.]+)?(?:\s+Seite\s+[0-9]+\s+von\s+[0-9]+)?\s*$"
);
static SUBJECT_EDITION: Lazy<Regex> =
    lazy_regex!(r"^Ausgabe:\s*(?:Jänner|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s*[0-9]{4}\s*$");
static SUBJECT_STOP: Lazy<Regex> = lazy_regex!(r"^(?:-|O\s?ia\b|Erläuternde\b|Bemerkungen\b)");
static DOT_LEADER: Lazy<Regex> = lazy_regex!(r"\.{4,}");
static CONTENTS_ENTRY: Lazy<Regex> = lazy_regex!(r"\.{4,}\s*[0-9]+\s*$");
static CONTENTS_TITLE: Lazy<Regex> = lazy_regex!(r"(?i)^(?:inhalt|inhaltsverzeichnis|inhaltsübersicht|contents|table of contents)\s*:?$");
static CLAUSE: Lazy<Regex> = lazy_regex!(r"^([0-9]+(?:\.[0-9]+){0,3})\s+(\S.*)$");
static EXPLAINED: Lazy<Regex> = lazy_regex!(
    r"^Zu\s+(?:den\s+)?Punkt(?:en)?\s+(?P<id>[0-9]+(?:\.[0-9]+){0,3})(?P<more>(?:\s*(?:,|bis|und|sowie|-|–)\s*[0-9]+(?:\.[0-9]+){0,3})*)\s*(?::\s*(?P<title>.*))?$"
);
static NAMED_ID: Lazy<Regex> = lazy_regex!(r"(?P<link>,|bis|und|sowie|-|–)?\s*(?P<id>[0-9]+(?:\.[0-9]+){0,3})");
static DIGITS: Lazy<Regex> = lazy_regex!(r"[0-9]+");
static PAGE_NUMBER: Lazy<Regex> = lazy_regex!(r"^[-–—|\s]*(?i:seite|page|s\.)?\s*[0-9]+(?:\s*(?:von|of|/)\s*[0-9]+)?[-–—|\s]*$");
static PAGE_COUNTER: Lazy<Regex> = lazy_regex!(
    r"(?x)
    (?: ^ | [-–—|·]\s* ) (?i:seite|page|blatt|s\.) \s*[0-9]+ (?: \s*(?:von|of|/)\s*[0-9]+ )? \b
    | \b (?i:seite|page|blatt|s\.) \s*[0-9]+ (?: \s*(?:von|of|/)\s*[0-9]+ )? (?: \s*[-–—|·] | $ )"
);
static PAGE_OF_PAGES: Lazy<Regex> = lazy_regex!(r"^(?i:seite|page)\s+[0-9]+\s*(?:von|of|/)\s*[0-9]+$");
static END_OF_BODY: Lazy<Regex> = lazy_regex!(r"^Impressum\s*$");

#[derive(Debug, Clone)]
struct Opening<'a> {
    at: usize,
    number: Vec<u32>,
    id: &'a str,
    ids: Vec<String>,
    title: &'a str,
}

#[derive(Debug)]
struct Segment<'a> {
    id: &'a str,
    ids: Vec<String>,
    title: String,
    number: Vec<u32>,
    lines: Vec<Line<'a>>,
}

impl Segment<'_> {
    fn label(&self) -> String {
        format!("{} {}", self.id, self.title).trim_end().to_owned()
    }
}

pub(super) fn is_guideline(file_name: &str) -> bool {
    GUIDELINE_NAME.is_match(file_name)
}

pub(super) fn cut(leaves: &[&Leaf<'_>], file_name: &str) -> Option<Cut> {
    let lists: HashMap<u32, Range<usize>> = leaves.iter().filter_map(|leaf| Some((leaf.number, contents_list(leaf)?))).collect();
    let contents: Vec<&Leaf<'_>> = leaves.iter().copied().filter(|leaf| lists.contains_key(&leaf.number)).collect();
    let is_text = |leaf: &Leaf<'_>, at: usize, line: &Line<'_>| {
        let listed = lists.get(&leaf.number).is_some_and(|list| list.contains(&at));
        !listed && ![&PUBLISHER, &FOOTER, &PAGE_OF_PAGES].into_iter().any(|pattern| pattern.is_match(line.text))
    };
    let says_more = |leaf: &Leaf<'_>| leaf.lines.iter().enumerate().any(|(at, line)| is_text(leaf, at, line) && line.text.contains(char::is_alphabetic));
    let body: Vec<&Leaf<'_>> = leaves.iter().copied().filter(|leaf| !lists.contains_key(&leaf.number) || says_more(leaf)).collect();
    let repeated = repeated_margins(&body, MIN_FURNITURE_PAGES);
    let mut lines: Vec<Line<'_>> = body
        .iter()
        .flat_map(|leaf| {
            leaf.lines.iter().enumerate().filter(|(at, line)| !repeated.contains(&(leaf.number, *at)) && is_text(leaf, *at, line)).map(|(_, line)| line)
        })
        .copied()
        .collect();
    mark_broken_words(&mut lines);
    let listed = listed(&contents);
    let (preamble, mut segments, mut postamble) = segments(&lines, &listed);
    cut_back_matter(&mut segments, &mut postamble, &back_matter(&contents));
    let strays = cut_strays(&mut segments);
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
    let mut stretches = Vec::new();
    for run in std::iter::once(&preamble).chain(&strays).chain([&postamble]) {
        stretches.extend(run.first().map(|line| Stretch { from: (line.page, line.block), lead: String::new(), home: None }));
        for group in run.chunk_by(|a, b| a.page == b.page) {
            let page = group.first().map_or(0, |line| line.page);
            drafts.push(Draft::flowed(Flow::of(group), Place::OutsideClauses { page }));
        }
    }
    for (nth, segment) in segments.iter().enumerate() {
        let ancestors = ancestors(&segments, nth);
        let lead = [title.as_str(), ancestors.join(PATH_SEPARATOR).as_str()].into_iter().filter(|line| !line.is_empty()).collect::<Vec<_>>().join("\n");
        let own = segment.label();
        let path = ancestors.iter().map(String::as_str).chain([own.as_str()]).collect::<Vec<_>>().join(PATH_SEPARATOR);
        let pages = Pages { first: segment.lines.first().map_or(0, |line| line.page), last: segment.lines.last().map_or(0, |line| line.page) };
        let depth = u32::try_from(segment.number.len()).unwrap_or(u32::MAX);
        let heading = Heading { id: segment.id.to_owned(), ids: segment.ids.clone(), title: segment.title.clone(), path, depth };
        stretches.extend(segment.lines.first().map(|line| Stretch {
            from: (line.page, line.block),
            lead: [title.as_str(), heading.path.as_str()].into_iter().filter(|line| !line.is_empty()).collect::<Vec<_>>().join("\n"),
            home: Some(Home { heading: heading.clone(), section: None }),
        }));
        let flow = Flow::of(&segment.lines);
        drafts.push(Draft::flowing(&lead, &flow, 0..flow.text.len(), Place::Clause { pages, heading }));
    }
    drafts.extend(table::captioned(leaves, Some(&title)));
    Some(Cut { drafts, stretches })
}

fn margin_key(text: &str) -> String {
    let key = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if PAGE_NUMBER.is_match(&key) { DIGITS.replace_all(&key, "#").into_owned() } else { PAGE_COUNTER.replace_all(&key, "#").into_owned() }
}

pub(super) fn repeated_margins(body: &[&Leaf<'_>], fewest_pages: usize) -> HashSet<(u32, usize)> {
    let mut pages_of: HashMap<String, usize> = HashMap::new();
    let margins = |leaf: &Leaf<'_>| -> Vec<(usize, String)> {
        let last = leaf.lines.len().saturating_sub(1);
        (0..leaf.lines.len())
            .filter(|at| *at < MARGIN_LINES || last - *at < MARGIN_LINES)
            .map(|at| (at, margin_key(leaf.lines.get(at).map_or("", |line| line.text))))
            .collect()
    };
    for leaf in body {
        let keys: HashSet<String> = margins(leaf).into_iter().map(|(_, key)| key).collect();
        for key in keys {
            *pages_of.entry(key).or_default() += 1;
        }
    }
    if body.len() < fewest_pages {
        return HashSet::new();
    }
    let usual = |key: &String| !key.is_empty() && pages_of.get(key).is_some_and(|pages| *pages >= REPEATED_ON && pages * 2 > body.len());
    body.iter().flat_map(|leaf| margins(leaf).into_iter().filter(|(_, key)| usual(key)).map(|(at, _)| (leaf.number, at))).collect()
}

fn contents_list(leaf: &Leaf<'_>) -> Option<Range<usize>> {
    let entries: Vec<usize> = leaf.lines.iter().enumerate().filter(|(_, line)| CONTENTS_ENTRY.is_match(line.text)).map(|(at, _)| at).collect();
    let (first, last) = (*entries.first()?, *entries.last()?);
    let titled = leaf.lines.get(..first)?.iter().rposition(|line| CONTENTS_TITLE.is_match(line.text));
    (entries.len() >= MIN_CONTENTS_ENTRIES).then(|| titled.unwrap_or(0)..last + 1)
}

fn number_of(id: &str) -> Option<Vec<u32>> {
    let plain = |part: &str| part.len() <= MAX_ID_PART_DIGITS && (part.len() == 1 || !part.starts_with('0'));
    id.split('.').map(|part| if plain(part) { part.parse().ok() } else { None }).collect()
}

fn numbered(text: &str) -> Option<(Vec<u32>, &str, &str)> {
    let found = CLAUSE.captures(text)?;
    let (id, title) = (found.get(1)?.as_str(), found.get(2)?.as_str());
    Some((number_of(id)?, id, title))
}

fn explained(text: &str) -> Option<(Vec<u32>, &str, &str)> {
    let found = EXPLAINED.captures(text)?;
    let id = found.name("id")?.as_str();
    Some((number_of(id)?, id, found.name("title").map_or("", |title| title.as_str().trim())))
}

fn named_ids(text: &str) -> Vec<String> {
    let Some(found) = EXPLAINED.captures(text) else { return Vec::new() };
    let whole = format!("{}{}", found.name("id").map_or("", |id| id.as_str()), found.name("more").map_or("", |more| more.as_str()));
    let mut ids: Vec<String> = Vec::new();
    for named in NAMED_ID.captures_iter(&whole) {
        let Some(id) = named.name("id").map(|id| id.as_str()) else { continue };
        let range = named.name("link").is_some_and(|link| matches!(link.as_str(), "bis" | "-" | "–"));
        if range && let Some(from) = ids.last().cloned() {
            ids.extend(members_between(&from, id));
        }
        if !ids.iter().any(|known| known == id) {
            ids.push(id.to_owned());
        }
    }
    ids
}

fn members_between(from: &str, to: &str) -> Vec<String> {
    let (Some(first), Some(last)) = (number_of(from), number_of(to)) else { return Vec::new() };
    let depth = first.len();
    let (Some((start, parent)), Some((end, same))) = (first.split_last(), last.split_last()) else { return Vec::new() };
    if last.len() != depth || parent != same || end <= start || end - start > MAX_RANGE_MEMBERS {
        return Vec::new();
    }
    let prefix: String = parent.iter().map(|part| format!("{part}.")).collect();
    (start + 1..*end).map(|member| format!("{prefix}{member}")).collect()
}

fn opens_a_clause(text: &str) -> Option<(Vec<u32>, bool)> {
    if let Some((number, _, _)) = explained(text) {
        return Some((number, true));
    }
    let (number, _, title) = numbered(text).filter(|_| !DOT_LEADER.is_match(text))?;
    title.starts_with(char::is_uppercase).then_some((number, false))
}

fn title_key(title: &str) -> String {
    let lead = DOT_LEADER.split(title).next().unwrap_or(title);
    lead.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase().chars().take(TITLE_KEY_CHARS).collect()
}

fn contents_entries<'a>(leaf: &'a Leaf<'a>) -> Vec<&'a str> {
    let mut entries = Vec::new();
    let mut wrapped = None;
    for text in leaf.lines.iter().map(|line| line.text) {
        let opens = numbered(text).is_some_and(|(_, _, title)| title.starts_with(char::is_uppercase));
        if CONTENTS_ENTRY.is_match(text) {
            entries.push(wrapped.take().filter(|_| !opens).unwrap_or(text));
        } else if opens {
            wrapped = Some(text);
        }
    }
    entries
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
        .filter(|(_, line)| !DOT_LEADER.is_match(line.text))
        .filter_map(|(at, line)| numbered(line.text).map(|(number, id, title)| Opening { at, number, id, ids: vec![id.to_owned()], title }))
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

fn explanations<'a>(body: &[Line<'a>]) -> Vec<Opening<'a>> {
    body.iter()
        .enumerate()
        .filter_map(|(at, line)| explained(line.text).map(|(number, id, title)| Opening { at, number, id, ids: named_ids(line.text), title }))
        .collect()
}

fn heading_lines<'b, 'a>(body: &'b [Line<'a>], opening: &Opening<'_>, style: Style) -> &'b [Line<'a>] {
    let (before, from) = body.split_at_checked(opening.at).unwrap_or_default();
    let (run, rest) = from.split_at_checked(wrapped_span(from, |text| opens_a_clause(text).is_some())).unwrap_or_default();
    let (Some(first), next) = (run.first(), rest.first()) else { return run };
    let opens_a_child = |(number, _): (Vec<u32>, bool)| number.len() > opening.number.len() && number.starts_with(&opening.number);
    let leads = next.is_some_and(|next| match opens_a_clause(next.text) {
        Some(found) => opens_a_child(found),
        None => next.page == first.page && !next.same_block(first) && before.last().is_none_or(|line| !line.same_block(first)),
    });
    let lists = run.windows(2).any(|pair| matches!(pair, [line, next] if line.text.ends_with([':', ';']) || next.text.starts_with(BULLETS)));
    if first.stands_out_from(style) || (leads && !lists) { run } else { run.get(..1).unwrap_or_default() }
}

fn segments<'a>(lines: &[Line<'a>], listed: &HashMap<&str, String>) -> (Vec<Line<'a>>, Vec<Segment<'a>>, Vec<Line<'a>>) {
    let body_end = lines.iter().position(|line| END_OF_BODY.is_match(line.text)).unwrap_or(lines.len());
    let (body, after) = lines.split_at(body_end);
    let explaining = explanations(body);
    let found = if explaining.len() >= MIN_CLAUSES { explaining } else { openings(body, listed) };
    let style = body_style(body);
    let mut openings = found.into_iter().peekable();
    let mut preamble = Vec::new();
    let mut segments: Vec<Segment<'a>> = Vec::new();
    for (at, line) in body.iter().enumerate() {
        if let Some(opening) = openings.next_if(|opening| opening.at == at) {
            let title = wrapped_title(opening.title, heading_lines(body, &opening, style));
            segments.push(Segment { id: opening.id, ids: opening.ids, title, number: opening.number, lines: Vec::new() });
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
        !DOT_LEADER.is_match(line.text) && (keys.contains(&key) || (opens_page && keys.iter().any(names)))
    };
    if let Some(at) = last.lines.iter().enumerate().skip(1).find(|(at, line)| opens(*at, line)).map(|(at, _)| at) {
        postamble.splice(0..0, last.lines.split_off(at));
    }
}

fn cut_strays<'a>(segments: &mut [Segment<'a>]) -> Vec<Vec<Line<'a>>> {
    let nexts: Vec<Option<Vec<u32>>> = segments.iter().skip(1).map(|next| Some(next.number.clone())).chain([None]).collect();
    let mut strays = Vec::new();
    for (segment, next) in segments.iter_mut().zip(nexts) {
        let own = segment.number.as_slice();
        let foreign = |line: &Line<'_>| {
            opens_a_clause(line.text).is_some_and(|(number, explicit)| {
                let skipped = number.as_slice() > own && next.as_ref().is_none_or(|next| number < *next);
                !number.starts_with(own) && (explicit || skipped)
            })
        };
        let found = segment.lines.iter().skip(1).position(foreign);
        if let Some(at) = found {
            strays.push(segment.lines.split_off(at + 1));
        }
    }
    strays
}

fn ancestors(segments: &[Segment<'_>], nth: usize) -> Vec<String> {
    let Some(own) = segments.get(nth) else { return Vec::new() };
    let mut path = Vec::new();
    let mut depth = own.number.len();
    for candidate in segments.iter().take(nth).rev() {
        if candidate.number.len() < depth && own.number.starts_with(&candidate.number) {
            path.push(candidate.label());
            depth = candidate.number.len();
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
    for label in lines.iter().filter_map(|line| FOOTER_LABEL.captures(line)?.name("label")).map(|label| label.as_str().trim()) {
        match labels.iter_mut().find(|(known, _)| *known == label) {
            Some((_, count)) => *count += 1,
            None => labels.push((label, 1)),
        }
    }
    let label = labels.iter().rev().max_by_key(|(_, count)| *count).map_or("", |(label, _)| label);
    let subject = lines.iter().position(|line| SUBJECT_EDITION.is_match(line)).map_or_else(String::new, |edition| {
        let above = lines.get(edition.saturating_sub(SUBJECT_REACH)..edition).unwrap_or_default();
        let stop = above.iter().rposition(|line| SUBJECT_STOP.is_match(line));
        stop.map_or_else(String::new, |stop| above.iter().skip(stop + 1).map(|line| line.trim()).collect::<Vec<_>>().join(" ").trim().to_owned())
    });
    match (label.is_empty(), subject.is_empty()) {
        (false, false) => format!("{label} — {subject}"),
        (false, true) => label.to_owned(),
        (true, false) => subject,
        (true, true) => file_name.to_owned(),
    }
}
