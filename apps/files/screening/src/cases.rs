use super::chars::{WHITESPACE, digit_value, is_letter, is_mark, is_word_char};
use super::numbers::IBAN_REGISTRY;
use super::{Detector, Found, KINDS, Rules, fold, placeholder};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

#[derive(Debug, Deserialize)]
struct Case {
    name: String,
    terms: Vec<String>,
    detectors: Vec<Detector>,
    text: String,
    matches: Vec<Value>,
    masked: String,
    findings: Vec<Value>,
}

#[derive(Debug, Deserialize)]
struct Tables {
    whitespace: Vec<u32>,
    decimal_zeros: Vec<u32>,
    assigned_ranges: Vec<(u32, u32)>,
    classes_sha256: String,
    fold_sha256: String,
}

#[derive(Debug, Deserialize)]
struct Shared {
    placeholders: BTreeMap<String, String>,
    cases: Vec<Case>,
    unicode: Tables,
    iban_registry: BTreeMap<String, String>,
}

type Outcome<T = ()> = Result<T, Box<dyn std::error::Error>>;

fn shared() -> Outcome<Shared> {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../tests/fixtures/content_screen_cases.json");
    Ok(serde_json::from_str(&std::fs::read_to_string(path)?)?)
}

fn kind(found: Found) -> String {
    serde_json::to_value(found).ok().and_then(|value| value.as_str().map(str::to_owned)).unwrap_or_default()
}

fn assigned(tables: &Tables) -> impl Iterator<Item = char> + '_ {
    tables.assigned_ranges.iter().flat_map(|(start, end)| (*start..=*end).filter_map(char::from_u32))
}

fn hashed(text: &str) -> String {
    hex::encode(Sha256::digest(text.as_bytes()))
}

#[test]
fn every_shared_case_matches_and_masks_as_python_and_typescript_do() -> Outcome {
    let cases = shared()?.cases;
    assert_eq!(cases.len(), 109);
    let mut wrong = Vec::new();
    for case in cases {
        let rules = Rules::build(&case.terms, &case.detectors);
        let matches: Vec<Value> = rules.as_ref().map_or_else(Vec::new, |rules| {
            let seen = rules.matched(&case.text).into_iter().map(|(span, text)| match rules.term(&span) {
                Some(term) => json!({"kind": kind(span.kind), "term": term, "text": text}),
                None => json!({"kind": kind(span.kind), "text": text}),
            });
            seen.collect()
        });
        let (masked, findings, again) = match &rules {
            Some(rules) => {
                let masked = rules.mask(&case.text);
                let findings = masked.findings.iter().map(|finding| {
                    let mut out = Map::new();
                    out.insert("kind".to_owned(), json!(kind(finding.kind)));
                    if let Some(term) = &finding.term {
                        out.insert("term".to_owned(), json!(term));
                    }
                    out.insert("count".to_owned(), json!(finding.count));
                    if let Some(sample) = &finding.sample {
                        out.insert("sample".to_owned(), json!(sample));
                    }
                    Value::Object(out)
                });
                let again = rules.mask(&masked.text);
                (masked.text.clone(), findings.collect(), again.text == masked.text && again.findings.is_empty())
            }
            None => (case.text.clone(), Vec::new(), true),
        };
        if matches != case.matches || masked != case.masked || findings != case.findings || !again {
            wrong.push(format!("{}: matches {matches:?}, masked {masked:?}, findings {findings:?}, fixpoint {again}", case.name));
        }
    }
    assert!(wrong.is_empty(), "{} cases differ:\n{}", wrong.len(), wrong.join("\n"));
    Ok(())
}

#[test]
fn the_placeholders_and_the_iban_registry_are_the_shared_ones() -> Outcome {
    let shared = shared()?;
    let placeholders: BTreeMap<String, String> = KINDS.into_iter().map(|found| (kind(found), placeholder(found).to_owned())).collect();
    assert_eq!(placeholders, shared.placeholders);
    let registry: BTreeMap<String, String> = IBAN_REGISTRY.iter().map(|(country, bban)| ((*country).to_owned(), (*bban).to_owned())).collect();
    assert_eq!(registry, shared.iban_registry);
    Ok(())
}

#[test]
fn whitespace_and_digits_are_read_as_python_reads_them() -> Outcome {
    let tables = shared()?.unicode;
    assert_eq!(WHITESPACE.iter().map(|sign| u32::from(*sign)).collect::<Vec<_>>(), tables.whitespace);
    let expected: BTreeMap<u32, u8> = tables.decimal_zeros.iter().flat_map(|zero| (0..10u8).map(move |value| (zero + u32::from(value), value))).collect();
    let read: BTreeMap<u32, u8> = assigned(&tables).filter_map(|sign| digit_value(sign).map(|value| (u32::from(sign), value))).collect();
    assert_eq!(read, expected);
    Ok(())
}

#[test]
fn every_assigned_code_point_is_classed_and_folded_as_python_does() -> Outcome {
    let tables = shared()?.unicode;
    let class = |sign: char| match sign {
        sign if is_letter(sign) => 'L',
        sign if is_word_char(sign) => 'N',
        sign if is_mark(sign) => 'M',
        _ => '-',
    };
    assert_eq!(hashed(&assigned(&tables).map(class).collect::<String>()), tables.classes_sha256);
    let folded: Vec<String> = assigned(&tables).map(|sign| fold(&sign.to_string())).collect();
    assert_eq!(hashed(&folded.join("\n")), tables.fold_sha256);
    Ok(())
}
