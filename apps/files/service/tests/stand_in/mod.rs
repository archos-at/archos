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

#[allow(dead_code, reason = "the flow tests draw PDFs, the proof does not")]
pub fn pdf_of(pages: &[(&str, usize)]) -> Vec<u8> {
    let kids: Vec<String> = (0..pages.len()).map(|at| format!("{} 0 R", 4 + 2 * at)).collect();
    let mut objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        format!("<< /Type /Pages /Kids [{}] /Count {} >>", kids.join(" "), pages.len()),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_owned(),
    ];
    for (at, (text, strokes)) in pages.iter().enumerate() {
        let lines: Vec<String> = text.lines().map(|line| format!("({line}) Tj T*")).collect();
        let drawn: Vec<String> = (0..*strokes).map(|stroke| format!("{} 100 m {} 600 l S", 60 + stroke % 500, 61 + stroke % 500)).collect();
        let content = format!("BT /F1 12 Tf 14 TL 72 720 Td {} ET {}", lines.join(" "), drawn.join(" "));
        objects.push(format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {} 0 R >>", 5 + 2 * at));
        objects.push(format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()));
    }
    let mut pdf = "%PDF-1.4\n".to_owned();
    let mut offsets = Vec::new();
    for (at, object) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.push_str(&format!("{} 0 obj\n{object}\nendobj\n", at + 1));
    }
    let table_at = pdf.len();
    pdf.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1));
    for offset in offsets {
        pdf.push_str(&format!("{offset:010} 00000 n \n"));
    }
    pdf.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{table_at}\n%%EOF\n", objects.len() + 1));
    pdf.into_bytes()
}
