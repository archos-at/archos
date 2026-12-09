use super::chars::{digit_value, is_space};
use super::{Found, Rules, Span, found_by};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use utoipa::ToSchema;

const MAX_REASON_PAGES: usize = 50;
const MAX_REASONS: usize = 10;
const MAX_VERDICT_CHARS: usize = 2000;
const FURNITURE_PAGE_SHARE: f64 = 0.5;
const FURNITURE_MIN_PAGES: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Reason {
    pub kind: Found,
    pub term: Option<String>,
    pub count: u32,
    pub pages: Vec<u32>,
    pub pages_truncated: bool,
    pub sample: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Checked {
    Full,
    Partial,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Verdict {
    pub sha256: String,
    pub reasons: Vec<Reason>,
    pub checked: Checked,
    pub omitted: u32,
    pub after_transcription: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PageText {
    pub page: u32,
    pub text: String,
}

#[derive(Debug, Default)]
struct Tally {
    count: u32,
    pages: BTreeSet<u32>,
    sample: Option<String>,
}

fn furniture_key(line: &str) -> String {
    let blank = |sign: char| is_space(sign) || ('\u{1c}'..='\u{1f}').contains(&sign);
    let mut key = String::new();
    let mut in_digits = false;
    for sign in line.trim_matches(blank).to_lowercase().chars() {
        let digit = digit_value(sign).is_some();
        if !digit {
            key.push(sign);
        } else if !in_digits {
            key.push('#');
        }
        in_digits = digit;
    }
    key
}

fn running_furniture(pages: &[Vec<&str>]) -> HashSet<String> {
    if pages.len() < FURNITURE_MIN_PAGES {
        return HashSet::new();
    }
    let mut counts: HashMap<String, usize> = HashMap::new();
    for lines in pages {
        let edge = lines.iter().take(2).chain(lines.iter().skip(lines.len().saturating_sub(2)));
        for key in edge.map(|line| furniture_key(line)).collect::<HashSet<_>>() {
            *counts.entry(key).or_default() += 1;
        }
    }
    let threshold = (FURNITURE_PAGE_SHARE * pages.len() as f64).max(FURNITURE_MIN_PAGES as f64);
    counts.into_iter().filter(|(key, count)| *count as f64 >= threshold && !key.is_empty()).map(|(key, _)| key).collect()
}

impl Rules {
    fn across_pages(&self, stream: &[PageText]) -> Vec<(Span, Vec<u32>)> {
        if stream.len() < 2 {
            return Vec::new();
        }
        let page_lines: Vec<Vec<&str>> = stream.iter().map(|page| page.text.split('\n').collect()).collect();
        let furniture = running_furniture(&page_lines);
        let bodies =
            page_lines.iter().map(|lines| lines.iter().filter(|line| !furniture.contains(&furniture_key(line))).copied().collect::<Vec<_>>().join("\n"));
        let bodies: Vec<String> = bodies.collect();
        let mut starts = Vec::with_capacity(bodies.len());
        let mut offset = 0;
        for body in &bodies {
            starts.push(offset);
            offset += body.chars().count() + 1;
        }
        let page_at = |position: usize| starts.partition_point(|start| *start <= position).saturating_sub(1);
        let across = |span: Span| {
            let (first, last) = (page_at(span.start), page_at(span.end.saturating_sub(1)));
            let pages: Vec<u32> = stream.get(first..=last).unwrap_or_default().iter().map(|page| page.page).collect();
            (first != last).then_some((span, pages))
        };
        self.spans(&bodies.join("\n")).into_iter().filter_map(across).collect()
    }

    pub fn screen(&self, stream: &[PageText], beside: &[PageText]) -> Vec<Reason> {
        let mut tallies: HashMap<(Found, Option<usize>), Tally> = HashMap::new();
        let alone = stream.iter().chain(beside).flat_map(|page| self.spans(&page.text).into_iter().map(|span| (span, vec![page.page])));
        for (span, pages) in alone.chain(self.across_pages(stream)) {
            let tally = tallies.entry((span.kind, span.term)).or_default();
            tally.count += 1;
            tally.pages.extend(pages);
            tally.sample = tally.sample.take().or(span.sample);
        }
        let reason = |(kind, term): (Found, Option<usize>)| {
            let tally = tallies.get(&(kind, term))?;
            Some(Reason {
                kind,
                term: term.and_then(|at| self.terms.get(at)).cloned(),
                count: tally.count,
                pages: tally.pages.iter().copied().take(MAX_REASON_PAGES).collect(),
                pages_truncated: tally.pages.len() > MAX_REASON_PAGES,
                sample: tally.sample.clone().filter(|_| kind != Found::Term),
            })
        };
        let terms = (0..self.terms.len()).map(|at| (Found::Term, Some(at)));
        terms.chain(self.detectors.iter().map(|detector| (found_by(*detector), None))).filter_map(reason).collect()
    }
}

fn one_page_fewer(listed: &mut [Reason]) -> bool {
    let most = listed.iter().map(|reason| reason.pages.len()).max().unwrap_or(0);
    let widest = listed.iter_mut().find(|reason| reason.pages.len() == most).filter(|_| most >= 2);
    widest.is_some_and(|reason| {
        reason.pages.pop();
        reason.pages_truncated = true;
        true
    })
}

pub fn verdict(sha256: &str, reasons: Vec<Reason>, checked: Checked, after_transcription: bool) -> Verdict {
    let found = reasons.len();
    let mut verdict = Verdict { sha256: sha256.to_owned(), reasons, checked, omitted: 0, after_transcription };
    verdict.reasons.truncate(MAX_REASONS);
    loop {
        verdict.omitted = u32::try_from(found - verdict.reasons.len()).unwrap_or(u32::MAX);
        let written = serde_json::to_string(&verdict).map_or(0, |written| written.chars().count());
        if written <= MAX_VERDICT_CHARS || verdict.reasons.is_empty() {
            return verdict;
        }
        if !one_page_fewer(&mut verdict.reasons) {
            verdict.reasons.pop();
        }
    }
}
