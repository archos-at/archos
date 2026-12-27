use crate::read::understanding::document::DocumentType;
use caseless::default_case_fold_str;
use fancy_regex::{Captures, Regex};
use passages::Passage;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;
use utoipa::ToSchema;

const MOST: usize = 60;
const PART: &str = r"\d{1,5}(?:[-‑]\d{1,4})*(?:\s?[A-Z](?![A-Za-z]))?";
const PLAN_TOKEN: &str = r"(?:\d{1,3}\s?/\s?)?[A-Z]{1,4}[-_ .]?\d{1,4}(?:[-_./]\d{1,4})?[a-z]?";
const DOCUMENT_CUE: &str = r"(?:gem\.|gemäß|lt\.|laut|siehe|s\.|vgl\.|nach|im|in\s+der|in\s+dem|des|der|dem|beiliegende[nrs]?|beigelegte[nrs]?|Beilage|Anlage|Anhang|aktuelle[nrs]?|vorliegende[nrs]?)";
const DOCUMENT_WORDS: [(&str, &str); 11] = [
    (r"Brandschutz(?:konzept|gutachten|nachweis)", "fire_safety_concept"),
    (r"(?:statische[nrs]?\s+(?:Berechnung|Nachweis|Vorbemessung)|Statik)", "structural_analysis"),
    (r"Energieausweis", "energy_certificate"),
    (r"(?:Bauphysik|bauphysikalische[nrs]?\s+(?:Gutachten|Nachweis)|Wärmeschutznachweis|Schallschutznachweis)", "building_physics"),
    (r"(?:Boden|Baugrund)gutachten|geotechnische[nrs]?\s+(?:Gutachten|Bericht)", "soil_report"),
    (r"Baubeschreibung", "building_description"),
    (r"Lageplan", "site_plan"),
    (r"(?:Bebauungsplan|Flächenwidmungs(?:-\s?und\s+Bebauungs)?plan)", "zoning_plan"),
    (r"Leistungsverzeichnis", "specification"),
    (r"(?:Bau)?[Bb]escheid", "permit"),
    (r"(?:Besprechungs|Bau)?[Pp]rotokoll", "meeting_minutes"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, strum::IntoStaticStr)]
#[serde(rename_all = "snake_case")]
#[strum(serialize_all = "snake_case")]
pub(crate) enum ReferenceKind {
    Norm,
    Law,
    Plan,
    Document,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Reference {
    pub(crate) kind: ReferenceKind,
    pub(crate) key: String,
    pub(crate) label: String,
    pub(crate) pages: Vec<u32>,
}

impl Reference {
    pub(crate) fn indexed(&self) -> String {
        let kind: &str = self.kind.into();
        format!("{kind}:{}", self.key)
    }
}

struct Hit {
    at: usize,
    kind: ReferenceKind,
    key: String,
    label: String,
}

struct Patterns {
    norms: Regex,
    laws: Regex,
    plans_designated: Regex,
    plans_cued: Regex,
    documents: Regex,
    document_keys: Vec<(Regex, &'static str)>,
    onorm: Regex,
    oib: Regex,
    plan_slash: Regex,
    plan_space: Regex,
}

static PATTERNS: LazyLock<Option<Patterns>> = LazyLock::new(|| {
    let norms = format!(
        r"\b(?P<designation>(?:ÖNORM|ONORM|OENORM|DIN)(?:\s+(?:EN|ISO|IEC|SPEC|CEN/TS))*\s+(?:[A-Z]\s?)?{PART}|(?:EN|ISO)(?:\s+(?:ISO|IEC))*\s+{PART}|OIB[-\s]?(?:Richtlinie|RL)\s*\d(?:\.\d)?|VDI\s+\d{{4}}(?:\s+Blatt\s+\d{{1,2}})?|TRVB\s+(?:[A-Z]\s?)?\d{{2,3}}(?:\s?[A-Z](?![a-z]))?)"
    );
    let laws = r"§§?\s*(?P<number>\d{1,4}[a-z]?)(?:\s*(?:Abs\.?|Absatz)\s*\d{1,3}[a-z]?)?(?:\s*(?:Z\.?|Ziff\.?|Nr\.?|lit\.?|Satz)\s*[\w.]{1,4})*\s+(?P<law>(?:[A-ZÄÖÜ][A-Za-zÄÖÜäöü]*)?(?:BauO|BO|BauG|BauGB|BauNVO|LBO|BauKG|BTV|TBO|ROG|WBTV|VO|G)(?:\s+(?:NRW|für\s+Wien|Bln|BW))?)\b";
    let designated =
        format!(r"\b(?:Plan(?:-?\s?Nr\.?)?|Blatt(?:-?Nr\.?)?|Zeichnung(?:s-?Nr\.?)?|Detail)\s*:?\s*(?:Nr\.?\s*)?(?P<token>{PLAN_TOKEN})\b(?![:\d])");
    let cued = r"\b(?:siehe|s\.|vgl\.|gem\.|gemäß|lt\.|laut)\s+(?P<token>(?:\d{1,3}/)?[A-Z]{1,4}-\d{1,4}(?:[-./]\d{1,4})?[a-z]?)\b";
    let words = DOCUMENT_WORDS.iter().map(|(pattern, _)| format!("(?:{pattern})")).collect::<Vec<_>>().join("|");
    let documents = format!(r"\b{DOCUMENT_CUE}\s+(?:[\w.\-]+\s+)?(?P<word>{words})\b");
    let document_keys = DOCUMENT_WORDS.iter().map(|(pattern, key)| Regex::new(&format!("^(?:{pattern})$")).map(|found| (found, *key)));
    Some(Patterns {
        norms: Regex::new(&norms).ok()?,
        laws: Regex::new(laws).ok()?,
        plans_designated: Regex::new(&designated).ok()?,
        plans_cued: Regex::new(cued).ok()?,
        documents: Regex::new(&documents).ok()?,
        document_keys: document_keys.collect::<Result<_, _>>().ok()?,
        onorm: Regex::new(r"^(?:ONORM|OENORM)\b").ok()?,
        oib: Regex::new(r"^OIB[-\s]?(?:Richtlinie|RL)\s*").ok()?,
        plan_slash: Regex::new(r"\s*/\s*").ok()?,
        plan_space: Regex::new(r"[\s_]+").ok()?,
    })
});

fn spaced(text: &str) -> String {
    text.replace('‑', "-").split_whitespace().collect::<Vec<_>>().join(" ")
}

fn norm_key(patterns: &Patterns, designation: &str) -> String {
    let spaced = spaced(designation);
    let spaced = patterns.onorm.replace(&spaced, "ÖNORM");
    let spaced = patterns.oib.replace(&spaced, "OIB-RL ");
    default_case_fold_str(&spaced)
}

fn plan_key(patterns: &Patterns, token: &str) -> String {
    let token = patterns.plan_slash.replace_all(token.trim(), "/");
    default_case_fold_str(&patterns.plan_space.replace_all(&token, "-"))
}

fn document_type(patterns: &Patterns, word: &str) -> Option<&'static str> {
    let folded = spaced(word);
    patterns.document_keys.iter().find(|(pattern, _)| pattern.is_match(&folded).unwrap_or(false)).map(|(_, key)| *key)
}

fn each<'r, 't>(pattern: &'r Regex, text: &'t str) -> impl Iterator<Item = Captures<'t, str>> + use<'r, 't> {
    pattern.captures_iter(text).map_while(Result::ok)
}

fn found(patterns: &Patterns, text: &str) -> Vec<Hit> {
    let mut hits: Vec<Hit> = Vec::new();
    for hit in each(&patterns.norms, text) {
        if let Some(designation) = hit.name("designation") {
            let label = spaced(designation.as_str());
            hits.push(Hit { at: designation.start(), kind: ReferenceKind::Norm, key: norm_key(patterns, &label), label });
        }
    }
    for hit in each(&patterns.laws, text) {
        if let (Some(whole), Some(number), Some(law)) = (hit.get(0), hit.name("number"), hit.name("law")) {
            let label = format!("§ {} {}", number.as_str(), spaced(law.as_str()));
            hits.push(Hit { at: whole.start(), kind: ReferenceKind::Law, key: default_case_fold_str(&label), label });
        }
    }
    let mut plan_spans: Vec<(usize, usize)> = Vec::new();
    for pattern in [&patterns.plans_designated, &patterns.plans_cued] {
        for hit in each(pattern, text) {
            let Some(token) = hit.name("token") else { continue };
            if plan_spans.iter().any(|(start, end)| *start <= token.start() && token.start() < *end) {
                continue;
            }
            let trimmed = token.as_str().trim();
            if !trimmed.chars().any(char::is_numeric) || !trimmed.chars().any(char::is_alphabetic) {
                continue;
            }
            plan_spans.push((token.start(), token.end()));
            hits.push(Hit { at: token.start(), kind: ReferenceKind::Plan, key: plan_key(patterns, trimmed), label: spaced(trimmed) });
        }
    }
    for hit in each(&patterns.documents, text) {
        if let Some(word) = hit.name("word")
            && let Some(key) = document_type(patterns, word.as_str())
        {
            hits.push(Hit { at: word.start(), kind: ReferenceKind::Document, key: key.to_owned(), label: spaced(word.as_str()) });
        }
    }
    hits.sort_by_key(|hit| hit.at);
    hits
}

fn names(key: &str, document_type: DocumentType) -> bool {
    serde_json::to_value(document_type).is_ok_and(|named| named == *key)
}

pub(crate) fn references(passages: &[Passage], own_type: Option<DocumentType>) -> Vec<Reference> {
    let Some(patterns) = PATTERNS.as_ref() else { return Vec::new() };
    let mut seen: Vec<Reference> = Vec::new();
    for passage in passages {
        for Hit { kind, key, label, .. } in found(patterns, &passage.text) {
            if kind == ReferenceKind::Document && own_type.is_some_and(|own| names(&key, own)) {
                continue;
            }
            if let Some(known) = seen.iter_mut().find(|known| known.kind == kind && known.key == key) {
                if !known.pages.contains(&passage.page) {
                    known.pages.push(passage.page);
                }
            } else if seen.len() < MOST {
                seen.push(Reference { kind, key, label, pages: vec![passage.page] });
            }
        }
    }
    for reference in &mut seen {
        reference.pages.sort_unstable();
    }
    seen
}

#[cfg(test)]
mod reference_rules {
    use super::*;
    use passages::Place;

    fn passage(page: u32, text: &str) -> Passage {
        Passage { text: text.to_owned(), page, place: Place::Page { page }, changes: None }
    }

    fn found_in(text: &str, own_type: Option<DocumentType>) -> Vec<String> {
        references(&[passage(1, text)], own_type).iter().map(Reference::indexed).collect()
    }

    #[test]
    fn the_patterns_compile() {
        assert!(PATTERNS.is_some());
    }

    #[test]
    fn references_are_the_ones_python_finds() {
        let text = "Gemäß ÖNORM B 1800 und OIB-Richtlinie 2 sowie § 81 Abs. 2 BauO für Wien, siehe Plan A-101 \
                    und lt. Brandschutzkonzept. Das Detail: EP-03 zeigt nach ONORM EN 1991-1-1.";
        assert_eq!(
            found_in(text, None),
            [
                "norm:önorm b 1800",
                "norm:oib-rl 2",
                "law:§ 81 bauo für wien",
                "plan:a-101",
                "document:fire_safety_concept",
                "plan:ep-03",
                "norm:önorm en 1991-1-1",
            ]
        );
    }

    #[test]
    fn a_documents_own_type_is_not_a_reference() {
        assert_eq!(found_in("siehe Brandschutzkonzept", Some(DocumentType::FireSafetyConcept)), Vec::<String>::new());
        assert_eq!(found_in("siehe Brandschutzkonzept", Some(DocumentType::Permit)), ["document:fire_safety_concept"]);
    }

    #[test]
    fn a_letter_after_a_norm_number_belongs_to_it_only_alone() {
        assert_eq!(found_in("DIN 4102 B und DIN 4102 Brandschutz", None), ["norm:din 4102 b", "norm:din 4102"]);
        assert_eq!(found_in("Plan A-12:3 und Plan B-4", None), ["plan:b-4"]);
    }

    #[test]
    fn a_reference_keeps_the_words_it_first_stands_in_and_every_page_it_stands_on_once() {
        let read = [passage(4, "gemäß OIB-Richtlinie  2 und OIB-RL 2"), passage(2, "laut OIB-RL 2, siehe Baubeschreibung"), passage(4, "OIB-RL 2")];
        let found = references(&read, None);
        let told: Vec<_> = found.iter().map(|reference| (reference.key.as_str(), reference.label.as_str(), reference.pages.as_slice())).collect();
        assert_eq!(told, [("oib-rl 2", "OIB-Richtlinie 2", &[2, 4][..]), ("building_description", "Baubeschreibung", &[2][..])]);
    }
}
