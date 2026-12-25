use super::leaf::{Leaf, matches};
use lazy_regex::{Lazy, Regex, lazy_regex};
use std::collections::{BTreeMap, HashMap, HashSet};

const REPEATED_ON: usize = 3;
const COUNT: &str = "#";
const NAMED: &str = "##";

static NAMED_COUNT: Lazy<Regex> = lazy_regex!(
    r"(?ix)
    \b (?:seite|page|blatt|s\.|p\.) \s*:?\s* [0-9]+ (?: \s*(?:von|of|/)\s*[0-9]+\b | \s*[-–—|·] | $ )
    | (?: ^ | [-–—|·]\s* ) (?:seite|page|blatt|s\.|p\.) \s*:?\s* [0-9]+\b"
);
static LONE_COUNT: Lazy<Regex> = lazy_regex!(r"^[^\pL\pN]*(?P<count>(?P<number>[0-9]{1,4})(?:\s*(?:von|of|/)\s*[0-9]+)?)[^\pL\pN]*$");
static LEADING_COUNT: Lazy<Regex> = lazy_regex!(r"^[^\pL\pN]*(?P<count>(?P<number>[0-9]{1,4})(?:\s*(?:von|of|/)\s*[0-9]+)?)[\s|\])–—-]");
static TRAILING_COUNT: Lazy<Regex> = lazy_regex!(r"[\s|\[(–—-](?P<count>(?P<number>[0-9]{1,4})(?:\s*(?:von|of|/)\s*[0-9]+)?)[^\pL\pN]*$");
static DIGITS: Lazy<Regex> = lazy_regex!(r"[0-9]+");
static LETTER: Lazy<Regex> = lazy_regex!(r"\pL");

#[derive(Debug, Clone, Copy)]
pub(super) struct Reach {
    pub(super) edge_lines: usize,
    pub(super) fewest_pages: usize,
    pub(super) whole_page: bool,
}

#[derive(Debug)]
struct Counted {
    offset: i64,
    around: String,
}

#[derive(Debug, Default)]
struct PageCounts(HashMap<String, HashSet<i64>>);

pub(super) fn running_lines(leaves: &[&Leaf<'_>], reach: Reach) -> HashSet<(u32, usize)> {
    if leaves.len() < reach.fewest_pages {
        return HashSet::new();
    }
    let on_edge = |leaf: &Leaf<'_>, at: usize| at < reach.edge_lines || leaf.lines.len() - at <= reach.edge_lines;
    let all: Vec<(u32, usize, bool, String)> = leaves
        .iter()
        .flat_map(|leaf| leaf.lines.iter().enumerate().map(|(at, line)| (leaf.number, at, on_edge(leaf, at), without_named_count(line.text))))
        .collect();
    let edges = || all.iter().filter(|(_, _, edge, _)| *edge).map(|(page, _, _, text)| (*page, text.as_str()));
    let counts = PageCounts::of(edges, leaves.len());
    let struck: Vec<(u32, String)> = edges().map(|(page, text)| (page, counts.strike(page, text, true))).collect();
    let repeated = usual(struck.iter().cloned(), leaves.len());
    let mut changing = usual(struck.iter().filter(|(_, text)| matches(&LETTER, text)).map(|(page, text)| (*page, numberless(text))), leaves.len());
    changing.retain(|title| struck.iter().filter(|(_, text)| numberless(text) == *title).map(|(_, text)| text).collect::<HashSet<_>>().len() > 1);
    let mut shown: HashMap<String, String> = HashMap::new();
    let mut running = |page: u32, edge: bool, text: &str| {
        let text = counts.strike(page, text, edge);
        let title = numberless(&text);
        if reach.whole_page && changing.contains(&title) {
            return shown.insert(title, text.clone()).is_some_and(|before| before == text);
        }
        repeated.contains(&text)
    };
    all.iter().filter(|(page, _, edge, text)| (*edge || reach.whole_page) && running(*page, *edge, text)).map(|(page, at, _, _)| (*page, *at)).collect()
}

fn without_named_count(text: &str) -> String {
    NAMED_COUNT.replace_all(&text.split_whitespace().collect::<Vec<_>>().join(" "), NAMED).into_owned()
}

fn numberless(text: &str) -> String {
    DIGITS.replace_all(text, COUNT).into_owned()
}

fn usual(lines: impl Iterator<Item = (u32, String)>, pages: usize) -> HashSet<String> {
    let mut on: HashMap<String, HashSet<u32>> = HashMap::new();
    for (page, text) in lines.filter(|(_, text)| !text.is_empty()) {
        on.entry(text).or_default().insert(page);
    }
    on.into_iter().filter(|(_, on)| is_usual(on.len(), pages)).map(|(text, _)| text).collect()
}

fn is_usual(on: usize, pages: usize) -> bool {
    on >= REPEATED_ON && on * 2 >= pages
}

fn counted(pattern: &Regex, page: u32, text: &str) -> Option<Counted> {
    let found = pattern.captures(text)?;
    let (count, number) = (found.name("count")?, found.name("number")?.as_str().parse::<i64>().ok()?);
    Some(Counted { offset: number - i64::from(page), around: format!("{}{COUNT}{}", text.get(..count.start())?, text.get(count.end()..)?) })
}

impl PageCounts {
    fn of<'a, I: Iterator<Item = (u32, &'a str)>>(edges: impl Fn() -> I, pages: usize) -> Self {
        let named: HashSet<u32> = edges().filter(|(_, text)| text.contains(NAMED)).map(|(page, _)| page).collect();
        let lone = Self::rising(edges().filter_map(|(page, text)| Some((page, counted(&LONE_COUNT, page, text)?))), pages);
        if is_usual(named.len(), pages) || !lone.0.is_empty() {
            return lone;
        }
        let beside = [&LEADING_COUNT, &TRAILING_COUNT];
        Self::rising(edges().flat_map(|(page, text)| beside.into_iter().filter_map(move |pattern| Some((page, counted(pattern, page, text)?)))), pages)
    }

    fn rising(found: impl Iterator<Item = (u32, Counted)>, pages: usize) -> Self {
        let mut offsets: HashMap<String, BTreeMap<u32, HashSet<i64>>> = HashMap::new();
        for (page, Counted { offset, around }) in found {
            offsets.entry(numberless(&around)).or_default().entry(page).or_default().insert(offset);
        }
        let kept = |seen: &BTreeMap<u32, HashSet<i64>>| -> Option<HashSet<i64>> {
            let steps: Vec<HashSet<i64>> = seen.values().zip(seen.values().skip(1)).map(|(before, after)| before & after).collect();
            let steady = steps.iter().filter(|step| !step.is_empty()).count();
            (is_usual(seen.len(), pages) && steady * 2 >= steps.len()).then(|| steps.into_iter().flatten().collect())
        };
        Self(offsets.into_iter().filter_map(|(around, seen)| Some((around, kept(&seen)?))).collect())
    }

    fn strike(&self, page: u32, text: &str, edge: bool) -> String {
        let counts = |found: &Counted, short_stretch: bool| {
            self.0.get(&numberless(&found.around)).is_some_and(|offsets| short_stretch || offsets.contains(&found.offset))
        };
        let lone = counted(&LONE_COUNT, page, text).filter(|found| edge && counts(found, false));
        let beside = || [&LEADING_COUNT, &TRAILING_COUNT].into_iter().filter_map(|pattern| counted(pattern, page, text)).find(|found| counts(found, edge));
        lone.or_else(beside).map_or_else(|| text.to_owned(), |found| found.around)
    }
}
