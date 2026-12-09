use crate::api::wire::Screening;
use crate::domain::{Document, Failure, Outcome};
use crate::read::screen::{self, Checked, Rules};
use crate::read::understanding::PageRead;
use serde_json::Value;
use tracing::{info, warn};

#[derive(Debug)]
pub(super) enum Check {
    Unchecked,
    Released,
    Rules(Box<Rules>),
}

pub(super) fn check(document: &Document) -> Result<Check, Outcome> {
    match &document.reading.0.screening {
        Screening::Off => Ok(Check::Unchecked),
        Screening::Released { sha256 } if screen::releases(sha256, &document.sha256) => Ok(Check::Released),
        Screening::Released { .. } => Err(Outcome::Failed(Failure::Refused)),
        Screening::Policy(policy) => match Rules::of(policy) {
            Ok(Some(rules)) => Ok(Check::Rules(Box::new(rules))),
            Ok(None) => Ok(Check::Unchecked),
            Err(error) => {
                warn!(document = %document.id.0, %error, "the screening policy cannot be used, so the file is not read");
                Err(Outcome::Failed(Failure::Refused))
            }
        },
    }
}

pub(super) fn held(
    document: &Document,
    rules: &Rules,
    stream: &[screen::PageText],
    beside: &[screen::PageText],
    checked: Checked,
    after_model: bool,
) -> Result<(), Outcome> {
    let reasons = rules.screen(stream, beside);
    if reasons.is_empty() {
        return Ok(());
    }
    info!(document = %document.id.0, reasons = reasons.len(), after_model, "the file holds what the office screens for and is held");
    Err(Outcome::Held(screen::verdict(&hex::encode(&document.sha256.0), reasons, checked, after_model).into()))
}

fn strings(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::String(text) => out.push(text.clone()),
        Value::Array(items) => items.iter().for_each(|item| strings(item, out)),
        Value::Object(fields) => fields.values().for_each(|field| strings(field, out)),
        Value::Null | Value::Bool(_) | Value::Number(_) => {}
    }
}

pub(super) fn produced(pages: &[PageRead]) -> (Vec<screen::PageText>, Vec<screen::PageText>) {
    let transcribed = pages.iter().filter_map(|page| Some(screen::PageText { page: page.page, text: page.transcript.clone()? }));
    let described = pages.iter().filter_map(|page| {
        let mut said = Vec::new();
        strings(&serde_json::to_value(page.depiction.as_ref()?).ok()?, &mut said);
        Some(screen::PageText { page: page.page, text: said.join("\n") })
    });
    (transcribed.collect(), described.collect())
}
