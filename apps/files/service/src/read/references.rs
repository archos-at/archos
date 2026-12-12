use caseless::default_case_fold_str;
use fancy_regex::{Captures, Regex};
use std::sync::LazyLock;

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

fn found(patterns: &Patterns, text: &str) -> Vec<(&'static str, String)> {
    let mut hits: Vec<(usize, &'static str, String)> = Vec::new();
    for hit in each(&patterns.norms, text) {
        if let Some(designation) = hit.name("designation") {
            hits.push((designation.start(), "norm", norm_key(patterns, &spaced(designation.as_str()))));
        }
    }
    for hit in each(&patterns.laws, text) {
        if let (Some(whole), Some(number), Some(law)) = (hit.get(0), hit.name("number"), hit.name("law")) {
            hits.push((whole.start(), "law", default_case_fold_str(&format!("§ {} {}", number.as_str(), spaced(law.as_str())))));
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
            hits.push((token.start(), "plan", plan_key(patterns, trimmed)));
        }
    }
    for hit in each(&patterns.documents, text) {
        if let Some(word) = hit.name("word")
            && let Some(key) = document_type(patterns, word.as_str())
        {
            hits.push((word.start(), "document", key.to_owned()));
        }
    }
    hits.sort_by_key(|(at, _, _)| *at);
    hits.into_iter().map(|(_, kind, key)| (kind, key)).collect()
}

pub(crate) fn references<'a>(texts: impl IntoIterator<Item = &'a str>, own_type: Option<&str>) -> Vec<String> {
    let Some(patterns) = PATTERNS.as_ref() else { return Vec::new() };
    let mut seen: Vec<(&'static str, String)> = Vec::new();
    for text in texts {
        for (kind, key) in found(patterns, text) {
            if kind == "document" && Some(key.as_str()) == own_type {
                continue;
            }
            if seen.len() < MOST && !seen.iter().any(|(known_kind, known)| *known_kind == kind && *known == key) {
                seen.push((kind, key));
            }
        }
    }
    let mut values: Vec<String> = Vec::new();
    for value in seen.into_iter().map(|(kind, key)| default_case_fold_str(&format!("{kind}:{key}"))) {
        if !values.contains(&value) {
            values.push(value);
        }
    }
    values
}

#[cfg(test)]
mod reference_rules {
    use super::*;

    #[test]
    fn the_patterns_compile() {
        assert!(PATTERNS.is_some());
    }

    #[test]
    fn references_are_the_ones_python_finds() {
        let text = "Gemäß ÖNORM B 1800 und OIB-Richtlinie 2 sowie § 81 Abs. 2 BauO für Wien, siehe Plan A-101 \
                    und lt. Brandschutzkonzept. Das Detail: EP-03 zeigt nach ONORM EN 1991-1-1.";
        assert_eq!(
            references([text], None),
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
        assert_eq!(references(["siehe Brandschutzkonzept"], Some("fire_safety_concept")), Vec::<String>::new());
        assert_eq!(references(["siehe Brandschutzkonzept"], Some("permit")), ["document:fire_safety_concept"]);
    }

    #[test]
    fn a_letter_after_a_norm_number_belongs_to_it_only_alone() {
        assert_eq!(references(["DIN 4102 B und DIN 4102 Brandschutz"], None), ["norm:din 4102 b", "norm:din 4102"]);
        assert_eq!(references(["Plan A-12:3 und Plan B-4"], None), ["plan:b-4"]);
    }
}
