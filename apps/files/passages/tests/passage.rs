use passages::{Drawn, Label, Passage, Source, cut_named, drawings};
use reader::{Block, Ink, Line, Page, Rect, Table, TextBlock};
use serde_json::json;
use std::error::Error;

type Fallible = Result<(), Box<dyn Error>>;

const BODY: f32 = 10.0;
const LINE_HEIGHT: f32 = 14.0;

fn page(number: u32, blocks: Vec<Block>) -> Page {
    Page { number, width: 595.0, height: 842.0, blocks, ink: Ink::default() }
}

fn text(top: f32, lines: &[(&str, bool)]) -> Block {
    let lines: Vec<Line> = lines
        .iter()
        .enumerate()
        .map(|(at, (text, bold))| {
            let y0 = top + at as f32 * LINE_HEIGHT;
            Line { text: (*text).to_owned(), bounds: Rect { x0: 50.0, y0, x1: 500.0, y1: y0 + BODY }, size: BODY, bold: *bold }
        })
        .collect();
    let bounds = Rect { x0: 50.0, y0: top, x1: 500.0, y1: top + lines.len() as f32 * LINE_HEIGHT };
    Block::Text(TextBlock { bounds, turn: 0, lines })
}

fn table(top: f32, rows: &[&[&str]]) -> Block {
    let rows = rows.iter().map(|row| row.iter().map(|cell| Some((*cell).to_owned())).collect()).collect();
    Block::Table(Table { bounds: Rect { x0: 50.0, y0: top, x1: 500.0, y1: top + 100.0 }, rows })
}

fn place(passage: &Passage) -> Result<serde_json::Value, serde_json::Error> {
    serde_json::to_value(&passage.place)
}

fn report() -> Vec<Page> {
    vec![
        page(
            1,
            vec![text(
                60.0,
                &[
                    ("1 Allgemeines", true),
                    ("Das Gebäude liegt an der Musterstraße.", false),
                    ("Es wird als Wohnhaus genutzt.", false),
                    ("1.1 Gebäudebeschreibung", true),
                    ("Das Gebäude hat vier Ge-", false),
                    ("schosse und einen Keller.", false),
                    ("Das Dach ist ein Flachdach.", false),
                ],
            )],
        ),
        page(
            2,
            vec![text(
                60.0,
                &[
                    ("2 Brandschutz", true),
                    ("Die Decken sind feuerbeständig.", false),
                    ("Die Treppenräume sind notwendige Treppenräume.", false),
                    ("Die Türen schließen selbsttätig.", false),
                ],
            )],
        ),
    ]
}

fn guideline() -> Vec<Page> {
    let clauses = ["1 Anwendungsbereich", "2 Begriffe", "2.1 Gebäudeklassen", "3 Brandabschnitte", "4 Fluchtwege", "5 Löschwasser"];
    let lines: Vec<(String, bool)> = std::iter::once(("Richtlinie über den Brandschutz".to_owned(), false))
        .chain(
            clauses
                .iter()
                .flat_map(|clause| [((*clause).to_owned(), false), ("Hier steht der Wortlaut der Bestimmung in einem ganzen Satz.".to_owned(), false)]),
        )
        .collect();
    let borrowed: Vec<(&str, bool)> = lines.iter().map(|(text, bold)| (text.as_str(), *bold)).collect();
    vec![page(1, vec![text(60.0, &borrowed)])]
}

#[test]
fn a_page_without_structure_is_one_plain_passage() -> Fallible {
    let pages = vec![page(3, vec![text(60.0, &[("Lageplan", false), ("Maßstab 1:500", false)]), text(300.0, &[("Nordpfeil", false)])])];
    let passages = cut_named(&pages, Source::Office, Label { file_name: "Lageplan.pdf", doc_class: None });
    let [only] = passages.as_slice() else { return Err("expected one passage".into()) };
    assert_eq!(only.text, "Lageplan\nMaßstab 1:500\n\nNordpfeil");
    assert_eq!(only.page, 3);
    assert_eq!(place(only)?, json!({"page_label": "3", "content_type": "text"}));
    assert_eq!(
        only.embedded("Lageplan.pdf", None),
        "file_name: Lageplan.pdf\npage_label: 3\ncontent_type: text\ndoc_class: None\n\nLageplan\nMaßstab 1:500\n\nNordpfeil"
    );
    Ok(())
}

#[test]
fn a_section_passage_opens_with_its_heading_path() -> Fallible {
    let passages = cut_named(&report(), Source::Office, Label::default());
    let texts: Vec<&str> = passages.iter().map(|passage| passage.text.as_str()).collect();
    assert_eq!(
        texts,
        [
            "1 Allgemeines\n\nDas Gebäude liegt an der Musterstraße.\nEs wird als Wohnhaus genutzt.",
            "1 Allgemeines › 1.1 Gebäudebeschreibung\n\nDas Gebäude hat vier Geschosse und einen Keller.\nDas Dach ist ein Flachdach.",
            "2 Brandschutz\n\nDie Decken sind feuerbeständig.\nDie Treppenräume sind notwendige Treppenräume.\nDie Türen schließen selbsttätig.",
        ]
    );
    let second = passages.get(1).ok_or("second passage")?;
    assert_eq!(
        place(second)?,
        json!({"page_label": "1", "page_end": "1", "content_type": "text", "chunking": "section", "clause_id": "1.1", "clause_path": "1 Allgemeines › 1.1 Gebäudebeschreibung",
            "clause_title": "Gebäudebeschreibung", "clause_depth": 2, "section_order": 1, "section_part": 1})
    );
    assert!(second.embedded("Bericht.pdf", Some("report")).starts_with("file_name: Bericht.pdf\nclause_id: 1.1\nclause_title: Gebäudebeschreibung\nclause_path: 1 Allgemeines › 1.1 Gebäudebeschreibung\npage_label: 1\ncontent_type: text\ndoc_class: report\n\n1 Allgemeines"));
    Ok(())
}

fn statute(wrapped: &[&str], filler: usize) -> Vec<Page> {
    let lines: Vec<(&str, bool)> = wrapped
        .iter()
        .flat_map(|line| {
            std::iter::once((*line, false)).chain(std::iter::repeat_n(("Der Wortlaut des Paragrafen läuft über viele Zeilen weiter.", false), filler))
        })
        .collect();
    lines.chunks(50).zip(1u32..).map(|(lines, number)| page(number, vec![text(60.0, lines)])).collect()
}

#[test]
fn wrapped_lines_that_open_with_a_number_are_no_clauses() {
    let lower = ["1 und 2 sind anzuwenden.", "2 bis 4 gelten entsprechend.", "3 zu unterziehen.", "4 ist nicht anzuwenden.", "5 bleibt unberührt."];
    let chunkings = |pages: &[Page]| -> Vec<Option<String>> {
        cut_named(pages, Source::Law, Label { file_name: "Gesetz.pdf", doc_class: None })
            .iter()
            .map(|passage| place(passage).ok().and_then(|place| place.get("chunking").and_then(|value| value.as_str()).map(str::to_owned)))
            .collect()
    };
    assert!(!chunkings(&statute(&lower, 1)).contains(&Some("clause".to_owned())));
    let far_apart = ["1 Nummer 8a gilt.", "2 Satz 5 gilt.", "3 Buchstabe c gilt.", "4 Satz 1 gilt.", "5 Satz 4 gilt."];
    assert!(!chunkings(&statute(&far_apart, 120)).contains(&Some("clause".to_owned())));
    assert!(chunkings(&statute(&far_apart, 1)).contains(&Some("clause".to_owned())));
}

#[test]
fn law_text_is_cut_by_numbered_clause_under_the_file_name() -> Fallible {
    let passages = cut_named(&guideline(), Source::Law, Label { file_name: "Richtlinie.pdf", doc_class: None });
    let front = passages.first().ok_or("front matter")?;
    assert_eq!(front.text, "Richtlinie über den Brandschutz");
    assert_eq!(place(front)?, json!({"page_label": "1", "content_type": "text", "chunking": "page"}));
    let nested = passages.iter().find(|passage| passage.text.contains("2.1 Gebäudeklassen\n")).ok_or("nested clause")?;
    assert_eq!(nested.text, "Richtlinie.pdf\n2 Begriffe\n\n2.1 Gebäudeklassen\nHier steht der Wortlaut der Bestimmung in einem ganzen Satz.");
    assert_eq!(
        place(nested)?,
        json!({"page_label": "1", "page_end": "1", "content_type": "text", "chunking": "clause", "clause_id": "2.1", "clause_path": "2 Begriffe › 2.1 Gebäudeklassen",
            "clause_title": "Gebäudeklassen", "clause_depth": 2})
    );
    assert_eq!(passages.len(), 7);
    Ok(())
}

#[test]
fn a_table_without_caption_is_its_own_marked_passage() -> Fallible {
    let pages = vec![page(2, vec![text(60.0, &[("Türliste", false)]), table(200.0, &[&["Tür", "Breite"], &["T1", "90 | 100"], &["T2", "100"]])])];
    let passages = cut_named(&pages, Source::Office, Label::default());
    let found = passages.get(1).ok_or("table passage")?;
    assert_eq!(found.text, "[TABLE from page 2]\n\n| Tür | Breite |\n|---|---|\n| T1 | 90 \\| 100 |\n| T2 | 100 |");
    assert_eq!(place(found)?, json!({"page_label": "2", "content_type": "table", "table_index": 0, "table_part": 1}));
    assert_eq!(passages.first().map(|passage| passage.text.as_str()), Some("Türliste"));
    Ok(())
}

#[test]
fn a_long_table_repeats_its_header_in_numbered_parts() -> Fallible {
    let wide = "x".repeat(300);
    let body: Vec<Vec<&str>> = (0..12).map(|_| vec!["Raum", wide.as_str()]).collect();
    let rows: Vec<&[&str]> = std::iter::once(&["Name", "Beschreibung"][..]).chain(body.iter().map(Vec::as_slice)).collect();
    let passages = cut_named(&[page(1, vec![table(100.0, &rows)])], Source::Office, Label::default());
    assert_eq!(passages.len(), 3);
    for (at, passage) in passages.iter().enumerate() {
        assert!(passage.text.starts_with(&format!("[TABLE from page 1] (Teil {} von 3)\n\n| Name | Beschreibung |\n|---|---|\n| Raum |", at + 1)));
        assert!(passage.text.chars().count() <= 1700);
    }
    Ok(())
}

#[test]
fn a_captioned_table_carries_its_caption_and_continues_on_the_next_page() -> Fallible {
    let mut pages = report();
    pages.push(page(
        3,
        vec![
            text(60.0, &[("3 Abstände", true), ("Die Abstände sind einzuhalten.", false), ("Tabelle 2: Mindestabstände", false)]),
            table(120.0, &[&["Wand", "Abstand"], &["F90", "5 m"]]),
        ],
    ));
    pages.push(page(4, vec![table(60.0, &[&["Wand", "Abstand"], &["F30", "10 m"]]), text(300.0, &[("Weitere Angaben folgen im Anhang.", false)])]));
    let passages = cut_named(&pages, Source::Office, Label::default());
    let found = passages.iter().find(|passage| passage.text.starts_with("Tabelle 2")).ok_or("captioned table")?;
    assert_eq!(found.text, "Tabelle 2: Mindestabstände\n\n| Wand | Abstand |\n|---|---|\n| F90 | 5 m |\n| F30 | 10 m |");
    assert_eq!(
        place(found)?,
        json!({"page_label": "3", "page_end": "4", "content_type": "table", "chunking": "table", "clause_id": "Tabelle 2", "clause_path": "Tabelle 2: Mindestabstände",
            "clause_title": "Mindestabstände", "table_part": 1})
    );
    Ok(())
}

#[test]
fn an_overlong_page_is_split_with_a_repeated_head() -> Fallible {
    let sentences: Vec<String> = (0..400).map(|at| format!("Satz {at} beschreibt die Anforderung an das Bauteil Nummer {at}.")).collect();
    let lines: Vec<(&str, bool)> = sentences.iter().map(|sentence| (sentence.as_str(), false)).collect();
    let passages = cut_named(&[page(1, vec![text(20.0, &lines)])], Source::Office, Label::default());
    assert!(passages.len() > 1);
    for pair in passages.windows(2) {
        let [before, after] = pair else { continue };
        let head: String = after.text.lines().next().unwrap_or_default().to_owned();
        assert!(before.text.contains(&head));
        assert!(!before.text.ends_with(&after.text));
    }
    let last = passages.last().ok_or("last passage")?;
    assert!(last.text.ends_with("Nummer 399."));
    assert!(passages.iter().all(|passage| passage.text.len() < 8000));
    Ok(())
}

#[test]
fn a_drawing_region_is_a_passage_the_readers_can_place() -> Fallible {
    let drawn = |page: u32, text: &str, kind: &str| Drawn {
        page,
        text: text.to_owned(),
        kind: kind.to_owned(),
        scale: Some("1:100".to_owned()),
        data: r#"{"segment":{}}"#.to_owned(),
    };
    let passages = drawings(
        vec![drawn(2, "Grundriss EG mit Foyer.", "floor_plan"), drawn(2, "Schnitt A-A.", "section"), drawn(5, "Ansicht Nord.", "elevation")],
        Label { file_name: "Plan.pdf", doc_class: Some("plan") },
    );
    let second = passages.get(1).ok_or("second region")?;
    assert_eq!(second.text, "[DRAWING from page 2]\n\nSchnitt A-A.");
    assert_eq!(second.page, 2);
    assert_eq!(
        place(second)?,
        json!({"page_label": "2", "content_type": "drawing", "drawing_type": "section", "drawing_scale": "1:100", "drawing_data": "{\"segment\":{}}", "segment_index": 1, "segment_count": 2})
    );
    assert_eq!(
        second.embedded("Plan.pdf", Some("plan")),
        "file_name: Plan.pdf\npage_label: 2\ncontent_type: drawing\ndoc_class: plan\n\n[DRAWING from page 2]\n\nSchnitt A-A."
    );
    assert_eq!(place(passages.get(2).ok_or("third region")?)?.get("segment_count"), Some(&json!(1)));
    Ok(())
}
