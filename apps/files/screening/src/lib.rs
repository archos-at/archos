mod cards;
#[cfg(test)]
mod cases;
mod chars;
mod numbers;
mod pages;
mod reading;
mod terms;

use chars::has_word;
use serde::{Deserialize, Serialize};
use std::cell::OnceCell;
use utoipa::ToSchema;

pub use pages::{Checked, PageText, Reason, Verdict, verdict};

const MAX_TERMS: usize = 200;
const MAX_TERM_CHARS: usize = 80;
const MIN_TERM_CHARS: usize = 2;
const DETECTORS: [Detector; 5] = [Detector::Iban, Detector::AtSvnr, Detector::CreditCard, Detector::DeSvnr, Detector::DeTaxId];
const NUMBER_KINDS: [Found; 4] = [Found::AtSvnr, Found::CreditCard, Found::DeSvnr, Found::DeTaxId];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Detector {
    Iban,
    AtSvnr,
    CreditCard,
    DeSvnr,
    DeTaxId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Found {
    Term,
    Iban,
    AtSvnr,
    CreditCard,
    DeSvnr,
    DeTaxId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Policy {
    pub content_terms: Vec<String>,
    pub detectors: Vec<Detector>,
}

fn placeholder(kind: Found) -> &'static str {
    match kind {
        Found::Iban => "[IBAN entfernt]",
        Found::AtSvnr => "[SV-Nummer entfernt]",
        Found::CreditCard => "[Kartennummer entfernt]",
        Found::DeSvnr => "[RV-Nummer entfernt]",
        Found::DeTaxId => "[Steuer-ID entfernt]",
        Found::Term => "[Begriff entfernt]",
    }
}

const KINDS: [Found; 6] = [Found::Iban, Found::AtSvnr, Found::CreditCard, Found::DeSvnr, Found::DeTaxId, Found::Term];

#[derive(Debug, Clone, PartialEq, Eq)]
struct Span {
    pub kind: Found,
    pub start: usize,
    pub end: usize,
    pub term: Option<usize>,
    pub sample: Option<String>,
}

#[derive(Debug)]
struct Seen<'a> {
    text: &'a [char],
    folded: OnceCell<Vec<char>>,
}

impl Seen<'_> {
    fn says(&self, labels: &[&str]) -> bool {
        has_word(self.folded.get_or_init(|| reading::fold(self.text)), labels)
    }
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum Unusable {
    #[error("a screening policy holds at most {MAX_TERMS} content terms")]
    TooManyTerms,
    #[error("a content term of a screening policy is empty")]
    EmptyTerm,
    #[error("a content term of a screening policy is longer than {MAX_TERM_CHARS} characters")]
    LongTerm,
    #[error("no content term of the screening policy is long enough to be searched for")]
    NothingToFind,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rules {
    terms: Vec<String>,
    detectors: Vec<Detector>,
    patterns: Vec<Vec<Vec<char>>>,
}

#[cfg(test)]
#[derive(Debug, Clone, PartialEq, Eq)]
struct Finding {
    pub kind: Found,
    pub term: Option<String>,
    pub count: u32,
    pub sample: Option<String>,
}

#[cfg(test)]
#[derive(Debug, Clone, PartialEq, Eq)]
struct Masked {
    pub text: String,
    pub findings: Vec<Finding>,
}

fn spaced(term: &str) -> String {
    let signs: Vec<char> = term.chars().collect();
    reading::split_words(&signs).iter().map(|word| word.iter().collect::<String>()).collect::<Vec<_>>().join(" ")
}

impl Rules {
    fn build(terms: &[String], detectors: &[Detector]) -> Option<Self> {
        let mut kept: Vec<(Vec<char>, String)> = Vec::new();
        for stripped in terms.iter().map(|term| spaced(term)) {
            let signs: Vec<char> = stripped.chars().collect();
            let folded = reading::fold(&signs);
            if (MIN_TERM_CHARS..=MAX_TERM_CHARS).contains(&signs.len()) && !kept.iter().any(|(known, _)| *known == folded) {
                kept.push((folded, stripped));
            }
        }
        kept.truncate(MAX_TERMS);
        let detectors: Vec<Detector> = DETECTORS.into_iter().filter(|known| detectors.contains(known)).collect();
        let patterns = kept.iter().map(|(folded, _)| reading::split_words(folded)).collect();
        let terms: Vec<String> = kept.into_iter().map(|(_, term)| term).collect();
        (!terms.is_empty() || !detectors.is_empty()).then_some(Self { terms, detectors, patterns })
    }

    pub fn of(policy: &Policy) -> Result<Option<Self>, Unusable> {
        if policy.content_terms.len() > MAX_TERMS {
            return Err(Unusable::TooManyTerms);
        }
        for length in policy.content_terms.iter().map(|term| spaced(term).chars().count()) {
            match length {
                0 => return Err(Unusable::EmptyTerm),
                length if length > MAX_TERM_CHARS => return Err(Unusable::LongTerm),
                _ => {}
            }
        }
        let rules = Self::build(&policy.content_terms, &policy.detectors);
        if rules.is_none() && !policy.content_terms.is_empty() { Err(Unusable::NothingToFind) } else { Ok(rules) }
    }

    fn found(&self, text: &[char]) -> Vec<Span> {
        if text.is_empty() {
            return Vec::new();
        }
        let protected = placeholders_in(text);
        let reading = reading::read(text);
        let seen = Seen { text: &reading.text, folded: OnceCell::new() };
        let mut spans = terms::spans(seen.text, &self.patterns);
        for detector in &self.detectors {
            spans.extend(match detector {
                Detector::Iban => numbers::iban_spans(&seen, &reading.soft),
                Detector::AtSvnr => numbers::at_svnr_spans(&seen, &reading.soft),
                Detector::CreditCard => cards::spans(&seen, &reading.soft),
                Detector::DeSvnr => numbers::de_svnr_spans(&seen, &reading.soft),
                Detector::DeTaxId => numbers::de_tax_id_spans(&seen, &reading.soft),
            });
        }
        let in_original = |mut span: Span| {
            (span.start, span.end) = reading.original(span.start, span.end);
            span
        };
        let overlaps = |span: &Span| protected.iter().any(|(start, end)| span.start < *end && *start < span.end);
        outside_ibans(spans).into_iter().map(in_original).filter(|span| !overlaps(span)).collect()
    }

    fn spans(&self, text: &str) -> Vec<Span> {
        self.found(&text.chars().collect::<Vec<_>>())
    }
}

#[cfg(test)]
impl Rules {
    fn matched(&self, text: &str) -> Vec<(Span, String)> {
        let signs: Vec<char> = text.chars().collect();
        let cut = |span: &Span| signs.get(span.start..span.end).unwrap_or_default().iter().collect::<String>();
        self.found(&signs).into_iter().map(|span| (span.clone(), cut(&span))).collect()
    }

    fn term(&self, span: &Span) -> Option<&str> {
        span.term.and_then(|at| self.terms.get(at)).map(String::as_str)
    }

    fn mask(&self, text: &str) -> Masked {
        let mut current: Vec<char> = text.chars().collect();
        let mut found: Vec<Span> = Vec::new();
        loop {
            let spans = self.found(&current);
            if spans.is_empty() {
                break;
            }
            current = replaced(&current, &spans);
            found.extend(spans);
        }
        Masked { text: current.into_iter().collect(), findings: self.findings(&found) }
    }

    fn order(&self) -> impl Iterator<Item = (Found, Option<usize>)> + '_ {
        let terms = (0..self.terms.len()).map(|at| (Found::Term, Some(at)));
        terms.chain(self.detectors.iter().map(|detector| (found_by(*detector), None)))
    }

    fn findings(&self, spans: &[Span]) -> Vec<Finding> {
        let of = |(kind, term): (Found, Option<usize>)| {
            let matched: Vec<&Span> = spans.iter().filter(|span| span.kind == kind && span.term == term).collect();
            let first = matched.first()?;
            Some(Finding {
                kind,
                term: self.term(first).map(str::to_owned),
                count: u32::try_from(matched.len()).unwrap_or(u32::MAX),
                sample: first.sample.clone(),
            })
        };
        self.order().filter_map(of).collect()
    }
}

fn found_by(detector: Detector) -> Found {
    match detector {
        Detector::Iban => Found::Iban,
        Detector::AtSvnr => Found::AtSvnr,
        Detector::CreditCard => Found::CreditCard,
        Detector::DeSvnr => Found::DeSvnr,
        Detector::DeTaxId => Found::DeTaxId,
    }
}

fn placeholders_in(text: &[char]) -> Vec<(usize, usize)> {
    let known: Vec<Vec<char>> = KINDS.into_iter().map(|kind| placeholder(kind).chars().collect()).collect();
    let mut found = Vec::new();
    let mut at = 0;
    while at < text.len() {
        match known.iter().find(|placeholder| chars::starts_with(text, placeholder, at)) {
            Some(placeholder) => {
                found.push((at, at + placeholder.len()));
                at += placeholder.len();
            }
            None => at += 1,
        }
    }
    found
}

fn outside_ibans(spans: Vec<Span>) -> Vec<Span> {
    let mut ibans: Vec<(usize, usize)> = spans.iter().filter(|span| span.kind == Found::Iban).map(|span| (span.start, span.end)).collect();
    ibans.sort_by_key(|(start, _)| *start);
    let inside = |span: &Span| {
        let after = ibans.partition_point(|(start, _)| *start <= span.start);
        after.checked_sub(1).and_then(|at| ibans.get(at)).is_some_and(|(_, end)| span.end <= *end)
    };
    spans.iter().filter(|span| !NUMBER_KINDS.contains(&span.kind) || !inside(span)).cloned().collect()
}

#[cfg(test)]
fn merged(spans: &[Span]) -> Vec<Span> {
    let mut ordered: Vec<Span> = spans.to_vec();
    ordered.sort_by(|a, b| a.start.cmp(&b.start).then(b.end.cmp(&a.end)));
    let mut out: Vec<Span> = Vec::with_capacity(ordered.len());
    for span in ordered {
        match out.last_mut().filter(|last| span.start < last.end) {
            Some(last) => last.end = last.end.max(span.end),
            None => out.push(span),
        }
    }
    out
}

#[cfg(test)]
fn replaced(text: &[char], spans: &[Span]) -> Vec<char> {
    let mut out = Vec::with_capacity(text.len());
    let mut cursor = 0;
    for span in merged(spans) {
        out.extend(text.get(cursor..span.start).unwrap_or_default());
        out.extend(placeholder(span.kind).chars());
        cursor = span.end;
    }
    out.extend(text.get(cursor..).unwrap_or_default());
    out
}

pub fn releases(released: &str, sha256: impl AsRef<[u8]>) -> bool {
    released.eq_ignore_ascii_case(&hex::encode(sha256))
}

#[cfg(test)]
fn fold(text: &str) -> String {
    reading::fold(&text.chars().collect::<Vec<_>>()).into_iter().collect()
}
