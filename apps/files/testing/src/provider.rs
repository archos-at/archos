use serde_json::{Value, json};

pub const COST_PER_CALL: f64 = 0.000_2;
pub const COST_PER_DECISION: f64 = 0.000_065;

pub fn chat(content: &str, finish: &str) -> Value {
    json!({
        "id": "gen-stand-in", "model": "stand-in/served",
        "choices": [{ "finish_reason": finish, "message": { "role": "assistant", "content": content } }],
        "usage": { "prompt_tokens": 900, "completion_tokens": 120, "cost": COST_PER_CALL, "prompt_tokens_details": { "cached_tokens": 300 } },
    })
}

pub fn decision(answers: &Value) -> Value {
    json!({ "id": "gen-dec-stand-in", "model": "stand-in/decides", "answers": answers, "usage": { "input_tokens": 1649, "output_tokens": 0, "cost": COST_PER_DECISION } })
}

pub fn sees_a_drawing() -> Value {
    json!({
        "kind": { "type": "choice", "choice": "drawing", "probabilities": { "drawing": 0.93, "text": 0.07 } },
        "view": { "type": "choice", "choice": "floor_plan", "probabilities": { "floor_plan": 0.88, "section": 0.12 } },
        "storey": { "type": "choice", "choice": "upper_1", "probabilities": { "upper_1": 0.91, "ground": 0.09 } },
        "look": { "type": "noul", "noul": 0.93 },
    })
}

pub fn content(asked: &Value) -> String {
    match asked.pointer("/response_format/json_schema/name").and_then(Value::as_str).unwrap_or("text") {
        "document_facts" => document_answer().to_string(),
        "depiction" => depiction_answer().to_string(),
        "permit_record" => json!({ "record": { "kind": "approval", "authority": "Bauamt", "municipality": null, "issued_on": "03.07.2024", "reference": "B-17/24",
            "requirements": [{ "kind": "condition", "content": "Der Prüfbericht ist vor Baubeginn vorzulegen.", "evidence": "Prüfbericht", "legal_basis": null, "page": 2 }] } }).to_string(),
        "fassung" => json!({ "of": "Lageplan_alt.pdf", "confidence": 0.9, "reason": "Gleicher Lageplan mit neuem Stand.", "changes": ["- Stellplätze von 12 auf 14 erhöht"] }).to_string(),
        _ => "# Baubeschreibung\n\nDas Gebäude hat drei Geschosse.".to_owned(),
    }
}

fn document_answer() -> Value {
    json!({
        "document_type": "fire_safety_concept", "tag": "Gutachten", "disciplines": ["Brandschutz"], "topics": ["Fluchtweg", "Treppenraum"],
        "title": "Brandschutzkonzept Neubau Hort", "summary": "Brandschutzkonzept für den Neubau eines Horts in Trebbin.",
        "parties": [{ "role": "client", "name": "Stadt Trebbin" }, { "role": "architect", "name": "Büro Erfunden" }],
        "dates": [{ "kind": "issued", "date": "2024-07-03", "quote": "Erstellt am 03.07.2024" }],
        "place": { "address": null, "municipality": "Trebbin", "state": null },
        "facts": [
            { "key": "building_class", "value": "3", "unit": null, "page": 1, "quote": "Das Gebäude wird der Gebäudeklasse 3 zugeordnet." },
            { "key": "parking_spaces", "value": "12", "unit": null, "page": 2, "quote": "Es werden 12 Stellplätze errichtet." },
        ],
        "document_class": null,
    })
}

fn depiction_answer() -> Value {
    json!({
        "words": "Grundriss des Erdgeschosses mit Gruppenräumen und Mensa.",
        "regions": [{ "kind": "floor_plan", "title": "Grundriss EG", "scale": "1:100", "box": { "left": 0.0, "top": 0.0, "right": 1.0, "bottom": 1.0 },
            "quantities": [{ "object": "Mensa", "property": "Fläche", "value": "86,4", "unit": "m²", "read_from": "text" }], "annotations": ["erfunden"] }],
        "title_block": null,
    })
}
