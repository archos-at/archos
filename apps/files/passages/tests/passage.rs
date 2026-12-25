use passages::{Drawn, Label, MAX_PASSAGE_PAGES, Passage, Source, cut_named, drawings};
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
            Line { text: (*text).to_owned(), bounds: Rect { x0: 50.0, y0, x1: 500.0, y1: y0 + BODY }, size: BODY, bold: *bold, tints: Vec::new() }
        })
        .collect();
    let bounds = Rect { x0: 50.0, y0: top, x1: 500.0, y1: top + lines.len() as f32 * LINE_HEIGHT };
    Block::Text(TextBlock { bounds, turn: 0, lines })
}

fn table(top: f32, rows: &[&[&str]]) -> Block {
    let rows = rows.iter().map(|row| row.iter().map(|cell| Some((*cell).to_owned())).collect()).collect();
    Block::Table(Table { bounds: Rect { x0: 50.0, y0: top, x1: 500.0, y1: top + 100.0 }, rows, tints: Vec::new() })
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

fn sizes(top: f32) -> Block {
    table(top, &[&["Nutzung", "Fläche"], &["Wohnen", "1.200 m²"], &["Büro", "1.600 m²"]])
}

fn loose_tables(passages: &[Passage]) -> Vec<&Passage> {
    passages.iter().filter(|passage| matches!(passage.place, passages::Place::Table { .. })).collect()
}

#[test]
fn a_table_without_caption_belongs_to_the_clause_it_stands_in() -> Fallible {
    let mut pages = guideline();
    pages.push(page(
        2,
        vec![text(60.0, &[("6 Größe", false), ("Die Werte der Tabelle sind einzuhalten.", false)]), sizes(120.0), text(300.0, &[("7 Wände", false)])],
    ));
    let passages = cut_named(&pages, Source::Law, Label { file_name: "Richtlinie.pdf", doc_class: None });
    let order: Vec<_> = passages.iter().map(clause_of).collect();
    assert_eq!(order.iter().rev().take(3).map(Option::as_deref).collect::<Vec<_>>(), [Some("7"), Some("6"), Some("6")]);
    let [found] = loose_tables(&passages)[..] else { return Err("one table".into()) };
    assert_eq!(found.text, "Richtlinie.pdf\n6 Größe\n\n| Nutzung | Fläche |\n|---|---|\n| Wohnen | 1.200 m² |\n| Büro | 1.600 m² |");
    assert_eq!(
        place(found)?,
        json!({"page_label": "2", "page_end": "2", "content_type": "table", "chunking": "table", "clause_id": "6", "clause_path": "6 Größe",
            "clause_title": "Größe", "clause_depth": 1, "table_index": 0, "table_part": 1})
    );
    Ok(())
}

#[test]
fn a_table_above_the_first_clause_belongs_to_none() -> Fallible {
    let mut pages = guideline();
    if let Some(first) = pages.first_mut() {
        first.blocks = [vec![text(20.0, &[("Richtlinie über den Brandschutz", false)]), sizes(40.0)], std::mem::take(&mut first.blocks)].concat();
    }
    let passages = cut_named(&pages, Source::Law, Label { file_name: "Richtlinie.pdf", doc_class: None });
    let [found] = loose_tables(&passages)[..] else { return Err("one table".into()) };
    assert!(found.text.starts_with("[TABLE from page 1]"), "{}", found.text);
    assert_eq!(clause_of(found), None);
    Ok(())
}

#[test]
fn a_table_without_caption_belongs_to_the_section_it_stands_in() -> Fallible {
    let mut pages = report();
    if let Some(last) = pages.last_mut() {
        last.blocks.push(sizes(300.0));
    }
    let passages = cut_named(&pages, Source::Office, Label::default());
    let [found] = loose_tables(&passages)[..] else { return Err("one table".into()) };
    assert!(found.text.starts_with("2 Brandschutz\n\n| Nutzung |"), "{}", found.text);
    assert_eq!(clause_of(found).as_deref(), Some("2"));
    Ok(())
}

#[test]
fn a_word_broken_inside_a_cell_is_joined_and_a_suspended_hyphen_is_kept() -> Fallible {
    let rows: &[&[&str]] = &[&["Bauteil", "Netto-\nGrundfläche"], &["Wände in Reihen-\nhäusern", "Rauch-\nund Wärmeabzug"], &["Decke", "1 -\n2"]];
    let passages = cut_named(&[page(1, vec![table(100.0, rows)])], Source::Office, Label::default());
    let found = passages.first().ok_or("table")?;
    assert!(
        found.text.ends_with("| Bauteil | Netto-Grundfläche |\n|---|---|\n| Wände in Reihenhäusern | Rauch- und Wärmeabzug |\n| Decke | 1 - 2 |"),
        "{}",
        found.text
    );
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

fn one_page(lines: &[String]) -> Vec<Page> {
    let borrowed: Vec<(&str, bool)> = lines.iter().map(|line| (line.as_str(), false)).collect();
    vec![page(1, vec![text(20.0, &borrowed)])]
}

#[test]
fn a_clause_longer_than_the_limit_is_cut_at_sentence_ends_and_every_part_names_the_clause() -> Fallible {
    let sentence = |at: usize| format!("Die Brandwand {at} muss aus nichtbrennbaren\nBaustoffen bestehen und reicht bis unter die Dachhaut.");
    let mut lines: Vec<String> = Vec::new();
    for clause in ["1 Anwendungsbereich", "2 Begriffe", "3 Brandabschnitte", "4 Fluchtwege", "5 Löschwasser", "6 Rauchableitung"] {
        lines.push(clause.to_owned());
        let sentences = if clause.starts_with('3') { 0..120 } else { 0..1 };
        lines.extend(sentences.flat_map(|at| sentence(at).lines().map(str::to_owned).collect::<Vec<_>>()));
    }
    let passages = cut_named(&one_page(&lines), Source::Law, Label { file_name: "Richtlinie.pdf", doc_class: None });
    let long: Vec<&Passage> = passages.iter().filter(|passage| place(passage).is_ok_and(|place| place.get("clause_id") == Some(&json!("3")))).collect();
    assert!(long.len() > 1, "the clause is cut into parts");
    let first = long.first().ok_or("first part")?;
    assert!(first.text.starts_with("Richtlinie.pdf\n\n3 Brandabschnitte\nDie Brandwand 0 muss"));
    for part in &long {
        assert!(part.text.ends_with("unter die Dachhaut."), "a part ends where a sentence ends: {:?}", part.text);
        assert!(part.embedded("Richtlinie.pdf", None).contains("clause_id: 3\nclause_path: 3 Brandabschnitte"));
    }
    for later in long.iter().skip(1) {
        assert!(later.text.starts_with("Die Brandwand "), "a later part opens with a whole sentence: {:?}", later.text);
    }
    for at in 0..120 {
        assert!(long.iter().any(|part| part.text.contains(&sentence(at))), "sentence {at} stands whole in a part");
    }
    Ok(())
}

#[test]
fn a_table_longer_than_the_limit_is_cut_between_rows_and_every_part_repeats_its_head() -> Fallible {
    let rows: Vec<Vec<String>> =
        (0..60).map(|at| vec![format!("Raum 1.{at:02}"), format!("Büro mit Fenster nach Süden und einer Fläche von {at},5 m²"), "EI 30".to_owned()]).collect();
    let borrowed: Vec<Vec<&str>> = rows.iter().map(|row| row.iter().map(String::as_str).collect()).collect();
    let table_rows: Vec<&[&str]> = std::iter::once(&["Raum", "Nutzung", "Feuerwiderstand"][..]).chain(borrowed.iter().map(Vec::as_slice)).collect();
    let mut pages = report();
    pages.push(page(
        3,
        vec![text(60.0, &[("3 Raumbuch", true), ("Die Räume sind wie folgt genutzt.", false), ("Tabelle 4: Raumbuch", false)]), table(120.0, &table_rows)],
    ));
    let passages = cut_named(&pages, Source::Office, Label::default());
    let parts: Vec<&Passage> = passages.iter().filter(|passage| passage.text.starts_with("Tabelle 4")).collect();
    assert!(parts.len() > 1, "the table is cut into parts");
    for (at, part) in parts.iter().enumerate() {
        let head = format!("Tabelle 4: Raumbuch (Teil {} von {})\n\n| Raum | Nutzung | Feuerwiderstand |\n|---|---|---|\n", at + 1, parts.len());
        assert!(part.text.starts_with(&head), "every part repeats the caption and the head: {:?}", part.text);
        assert!(part.text.lines().skip(4).all(|line| line.starts_with("| ") && line.ends_with(" |")), "no row is cut: {:?}", part.text);
    }
    for row in &rows {
        let line = format!("| {} |", row.join(" | "));
        assert_eq!(parts.iter().filter(|part| part.text.lines().any(|own| own == line)).count(), 1, "{line} stands whole in one part");
    }
    Ok(())
}

#[test]
fn german_abbreviations_are_no_sentence_ends_and_a_wrapped_sentence_stays_whole() -> Fallible {
    let lines: Vec<String> = (0..80)
        .flat_map(|at| ["Nach § 5 Abs. 2 BauO gilt gem. Tabelle 3 z.B.".to_owned(), format!("Wände und z. B. Decken des Bauteils Nummer {at} als tragend.")])
        .collect();
    let passages = cut_named(&one_page(&lines), Source::Office, Label::default());
    assert!(passages.len() > 1);
    for passage in &passages {
        assert!(passage.text.starts_with("Nach § 5 Abs. 2 BauO gilt gem. Tabelle 3 z.B.\nWände"), "a part opens with a whole sentence: {:?}", passage.text);
        assert!(passage.text.ends_with("als tragend."), "a part ends with a whole sentence: {:?}", passage.text);
    }
    let last = passages.last().ok_or("last passage")?;
    assert!(last.text.ends_with("Nummer 79 als tragend."));
    Ok(())
}

#[test]
fn lines_without_a_sentence_end_are_cut_between_lines() -> Fallible {
    let lines: Vec<String> = (0..300).map(|at| format!("Raum 1.{at:03} Büro Fläche {at},5 m² Fenster Süd")).collect();
    let passages = cut_named(&one_page(&lines), Source::Office, Label::default());
    assert!(passages.len() > 1);
    for passage in &passages {
        assert!(passage.text.starts_with("Raum 1."), "a part opens at a line: {:?}", passage.text);
        assert!(passage.text.ends_with("Fenster Süd"), "a part ends at a line: {:?}", passage.text);
    }
    let last = passages.last().ok_or("last passage")?;
    assert!(last.text.ends_with("Raum 1.299 Büro Fläche 299,5 m² Fenster Süd"));
    Ok(())
}

fn span(passage: &Passage) -> Result<(u32, u32), Box<dyn Error>> {
    let place = place(passage)?;
    let page = |field: &str| place.get(field).and_then(|value| value.as_str()).map(str::parse::<u32>).transpose();
    let first = page("page_label")?.ok_or("a passage names its page")?;
    Ok((first, page("page_end")?.unwrap_or(first)))
}

fn clause_of(passage: &Passage) -> Option<String> {
    place(passage).ok()?.get("clause_id")?.as_str().map(str::to_owned)
}

fn law(lines: &[&str]) -> Vec<Passage> {
    let borrowed: Vec<(&str, bool)> = lines.iter().map(|line| (*line, false)).collect();
    cut_named(&[page(1, vec![text(20.0, &borrowed)])], Source::Law, Label { file_name: "Richtlinie.pdf", doc_class: None })
}

#[test]
fn a_heading_the_clause_chain_skips_is_not_labelled_with_the_clause_before_it() -> Fallible {
    let passages = law(&[
        "1 Anwendungsbereich",
        "Diese Richtlinie gilt für alle Gebäude.",
        "2 Begriffe",
        "Es gelten die Begriffe der Richtlinie.",
        "3 Brandabschnitte",
        "Brandabschnitte sind zu bilden.",
        "4 Fluchtwege",
        "Fluchtwege sind freizuhalten.",
        "5 Löschwasser",
        "Löschwasser ist bereitzustellen.",
        "5.1 Allgemeines",
        "Die Versorgung ist nachzuweisen.",
        "5.1.1 Löschwasserbedarf",
        "Der Bedarf richtet sich nach der Fläche.",
        "7.8.11 Sonderbauten",
        "Für Sonderbauten gilt ein eigenes Konzept.",
        "7.8.12 Garagen",
        "Garagen brauchen eine Rauchableitung.",
    ]);
    let bedarf = passages.iter().find(|passage| passage.text.contains("nach der Fläche")).ok_or("the text of 5.1.1")?;
    assert_eq!(clause_of(bedarf).as_deref(), Some("5.1.1"));
    for skipped in ["Für Sonderbauten", "Garagen brauchen"] {
        let holding: Vec<&Passage> = passages.iter().filter(|passage| passage.text.contains(skipped)).collect();
        assert!(!holding.is_empty(), "{skipped} stays in a passage");
        for passage in holding {
            assert_eq!(clause_of(passage), None, "{skipped} is no text of another clause: {:?}", passage.place);
        }
    }
    Ok(())
}

#[test]
fn another_clauses_explanation_is_not_labelled_with_the_clause_before_it() -> Fallible {
    let passages = law(&[
        "1 Anwendungsbereich",
        "Diese Richtlinie gilt für alle Gebäude.",
        "2 Begriffe",
        "Es gelten die Begriffe der Richtlinie.",
        "3 Brandabschnitte",
        "Brandabschnitte sind zu bilden.",
        "4 Fluchtwege",
        "Fluchtwege sind freizuhalten.",
        "5 Löschwasser",
        "Löschwasser ist bereitzustellen.",
        "5.1 Allgemeines",
        "Die Versorgung ist nachzuweisen.",
        "5.1.1 Löschwasserbedarf",
        "Der Bedarf richtet sich nach der Fläche.",
        "Zu Punkt 3.1: Brandabschnittsflächen",
        "Die Flächen wurden angehoben.",
        "Zu Punkt 7.8.11 bis 7.8.14: Sonderbauten",
        "Für Sonderbauten gilt ein eigenes Konzept.",
    ]);
    for explained in ["Die Flächen wurden angehoben.", "Für Sonderbauten"] {
        let holding = passages.iter().find(|passage| passage.text.contains(explained)).ok_or(explained)?;
        assert_eq!(clause_of(holding), None, "{explained} explains another clause: {:?}", holding.place);
    }
    Ok(())
}

#[test]
fn an_explanatory_note_is_cut_by_its_zu_punkt_headings() -> Fallible {
    let lines = [
        "I. Allgemeines",
        "Die Erläuterungen begleiten die Richtlinie.",
        "Zu Punkt 2: Allgemeine Anforderungen",
        "Die Anforderungen gelten für alle Gebäudeklassen.",
        "Zu Punkt 2.1.1: Brandverhalten",
        "Die Klassen folgen der Norm.",
        "Zu Punkt 3.1",
        "Die Regelung entspricht dem bisherigen Punkt",
        "5.1.1 Die Anforderungen bleiben unverändert.",
        "Zu Punkt 5.1.1: Fluchtwege",
        "Die Fluchtweglänge bleibt bei 40 m.",
        "Zu Punkt 7.8.11 bis 7.8.14: Sonderbauten",
        "Für Sonderbauten gilt ein eigenes Konzept.",
        "Zu Punkt 11: Sondergebäude",
        "Für Sondergebäude ist ein Brandschutzkonzept auszuarbeiten.",
    ];
    let borrowed: Vec<(&str, bool)> = lines.iter().map(|line| (*line, false)).collect();
    let pages = vec![page(1, vec![text(20.0, &borrowed)])];
    let passages = cut_named(&pages, Source::Law, Label { file_name: "oib-rl-2-erlaeuterungen-2019.pdf", doc_class: None });
    let labelled = |wanted: &str| -> Result<(Option<String>, serde_json::Value), Box<dyn Error>> {
        let holding = passages.iter().find(|passage| passage.text.contains(wanted)).ok_or(wanted.to_owned())?;
        Ok((clause_of(holding), place(holding)?.get("clause_path").cloned().unwrap_or_default()))
    };
    assert_eq!(labelled("Für Sonderbauten gilt")?, (Some("7.8.11".to_owned()), json!("7.8.11 Sonderbauten")));
    assert_eq!(labelled("bleibt bei 40 m")?, (Some("5.1.1".to_owned()), json!("5.1.1 Fluchtwege")));
    assert_eq!(labelled("Die Klassen folgen")?, (Some("2.1.1".to_owned()), json!("2 Allgemeine Anforderungen › 2.1.1 Brandverhalten")));
    assert_eq!(labelled("bleiben unverändert")?, (Some("3.1".to_owned()), json!("3.1")));
    assert_eq!(labelled("begleiten die Richtlinie")?.0, None);
    Ok(())
}

#[test]
fn a_clause_over_many_pages_is_cited_by_the_pages_each_part_is_on() -> Fallible {
    let sentence = |on: u32, at: u32| format!("Auf Seite {on} steht Satz {at} über die Brandwand des Bauteils.");
    let mut pages = vec![page(
        1,
        vec![text(
            20.0,
            &[
                ("1 Anwendungsbereich", false),
                ("Diese Richtlinie gilt für alle Gebäude.", false),
                ("2 Begriffe", false),
                ("Es gelten die Begriffe der Richtlinie.", false),
                ("3 Brandabschnitte", false),
            ],
        )],
    )];
    for on in 2..=27 {
        let lines: Vec<String> = (0..6).map(|at| sentence(on, at)).collect();
        let borrowed: Vec<(&str, bool)> = lines.iter().map(|line| (line.as_str(), false)).collect();
        pages.push(page(on, vec![text(20.0, &borrowed)]));
    }
    pages.push(page(
        28,
        vec![text(
            20.0,
            &[
                ("4 Fluchtwege", false),
                ("Fluchtwege sind freizuhalten.", false),
                ("5 Löschwasser", false),
                ("Löschwasser ist bereitzustellen.", false),
                ("6 Rauchableitung", false),
                ("Rauch ist abzuleiten.", false),
            ],
        )],
    ));
    let passages = cut_named(&pages, Source::Law, Label { file_name: "Richtlinie.pdf", doc_class: None });
    let parts: Vec<&Passage> = passages.iter().filter(|passage| clause_of(passage).as_deref() == Some("3")).collect();
    assert!(parts.len() > 2, "the clause is cut into parts");
    for part in &parts {
        let (first, last) = span(part)?;
        assert_eq!(part.page, first);
        assert!(last - first < MAX_PASSAGE_PAGES, "a part spans at most {MAX_PASSAGE_PAGES} pages: {first}–{last}");
        for on in 2..=27 {
            let holds = (0..6).any(|at| part.text.contains(&sentence(on, at)));
            assert_eq!(holds, (first..=last).contains(&on), "page {on} is inside {first}–{last} exactly when the part holds its text");
        }
    }
    for on in 2..=27 {
        for at in 0..6 {
            assert!(parts.iter().any(|part| part.text.contains(&sentence(on, at))), "sentence {at} of page {on} stands in a part");
        }
    }
    Ok(())
}

#[test]
fn a_section_over_many_pages_is_cited_by_the_pages_each_part_is_on() -> Fallible {
    let sentence = |on: u32, at: u32| format!("Auf Seite {on} steht Satz {at} über die Brandwand des Bauteils.");
    let mut pages = report();
    for on in 3..=12 {
        let lines: Vec<String> = (0..7).map(|at| sentence(on, at)).collect();
        let heading = (on == 3).then_some(("3 Brandwände", true));
        let borrowed: Vec<(&str, bool)> = heading.into_iter().chain(lines.iter().map(|line| (line.as_str(), false))).collect();
        pages.push(page(on, vec![text(20.0, &borrowed)]));
    }
    let passages = cut_named(&pages, Source::Office, Label::default());
    let parts: Vec<&Passage> = passages.iter().filter(|passage| clause_of(passage).as_deref() == Some("3")).collect();
    assert!(parts.len() > 2, "the section is cut into parts");
    for part in &parts {
        let (first, last) = span(part)?;
        assert_eq!(part.page, first);
        for on in 3..=12 {
            let holds = (0..7).any(|at| part.text.contains(&sentence(on, at)));
            assert_eq!(holds, (first..=last).contains(&on), "page {on} is inside {first}–{last} exactly when the part holds its text");
        }
    }
    Ok(())
}

#[test]
fn a_table_continued_over_pages_cites_each_part_by_its_own_pages() -> Fallible {
    let row = |on: u32, at: u32| vec![format!("Raum {on}.{at:02}"), format!("Büro mit Fenster nach Süden und einer Fläche von {at},5 m²"), "EI 30".to_owned()];
    let mut pages = report();
    for on in 3..=10 {
        let rows: Vec<Vec<String>> = std::iter::once(vec!["Raum".to_owned(), "Nutzung".to_owned(), "Feuerwiderstand".to_owned()])
            .filter(|_| on == 3)
            .chain((0..8).map(|at| row(on, at)))
            .collect();
        let borrowed: Vec<Vec<&str>> = rows.iter().map(|row| row.iter().map(String::as_str).collect()).collect();
        let cells: Vec<&[&str]> = borrowed.iter().map(Vec::as_slice).collect();
        let blocks = if on == 3 {
            vec![text(60.0, &[("3 Raumbuch", true), ("Die Räume sind wie folgt genutzt.", false), ("Tabelle 4: Raumbuch", false)]), table(120.0, &cells)]
        } else {
            vec![table(60.0, &cells)]
        };
        pages.push(page(on, blocks));
    }
    let passages = cut_named(&pages, Source::Office, Label::default());
    let parts: Vec<&Passage> = passages.iter().filter(|passage| passage.text.starts_with("Tabelle 4")).collect();
    assert!(parts.len() > 1, "the table is cut into parts");
    for part in &parts {
        let (first, last) = span(part)?;
        assert!(last - first < MAX_PASSAGE_PAGES, "a part spans at most {MAX_PASSAGE_PAGES} pages: {first}–{last}");
        let held: Vec<u32> = (3..=10).filter(|on| (0..8).any(|at| part.text.contains(&format!("| Raum {on}.{at:02} |")))).collect();
        assert_eq!((held.first().copied(), held.last().copied()), (Some(first), Some(last)), "the part names the pages its rows are on");
    }
    Ok(())
}

fn ids_of(passage: &Passage) -> Vec<String> {
    let ids = place(passage).ok().and_then(|place| place.get("clause_ids").cloned());
    ids.and_then(|ids| serde_json::from_value(ids).ok()).unwrap_or_default()
}

fn found<'a>(passages: &'a [Passage], wanted: &str) -> Result<&'a Passage, String> {
    passages.iter().find(|passage| passage.text.contains(wanted)).ok_or_else(|| format!("a passage holds {wanted}"))
}

#[test]
fn a_heading_naming_several_clauses_is_found_under_every_one() -> Fallible {
    let passages = law(&[
        "Zu Punkt 2: Allgemeine Anforderungen",
        "Text zu zwei.",
        "Zu den Punkten 7.8.7 bis 7.8.10: Rauchableitung",
        "Text zur Rauchableitung.",
        "Zu den Punkten 7.8.12 und 7.8.13: Löschwasser",
        "Text zum Löschwasser.",
        "Zu den Punkten 8.1, 8.3 sowie 8.5: Lüftung",
        "Text zur Lüftung.",
        "Zu Punkt 9: Schluss",
        "Text zum Schluss.",
        "Zu Punkt 10: Anhang",
        "Text zum Anhang.",
    ]);
    assert_eq!(ids_of(found(&passages, "Rauchableitung.")?), ["7.8.7", "7.8.8", "7.8.9", "7.8.10"]);
    assert_eq!(clause_of(found(&passages, "Rauchableitung.")?).as_deref(), Some("7.8.7"));
    assert_eq!(ids_of(found(&passages, "zum Löschwasser")?), ["7.8.12", "7.8.13"]);
    assert_eq!(ids_of(found(&passages, "zur Lüftung")?), ["8.1", "8.3", "8.5"]);
    assert!(ids_of(found(&passages, "Text zu zwei")?).is_empty());
    assert!(found(&passages, "Text zum Löschwasser")?.embedded("x.pdf", None).contains("clause_id: 7.8.12, 7.8.13"));
    Ok(())
}

#[test]
fn running_headers_and_footers_are_no_passage_text_and_do_not_move_page_end() -> Fallible {
    let heads = ["Zu Punkt 1: Eins", "Zu Punkt 2: Zwei", "Zu Punkt 3: Drei", "Zu Punkt 4: Vier", "Zu Punkt 5: Fünf", "Zu Punkt 6: Sechs"];
    let pages: Vec<Page> = (1..=6u32)
        .zip(heads)
        .map(|(number, head)| {
            let body = format!("Der Inhalt von Seite {number} steht hier.");
            let foot = format!("Seite {number} von 6");
            let filler: Vec<String> = (1..=4).map(|at| format!("Satz {at} auf Seite {number} über die Erläuterung des Punktes.")).collect();
            let mut lines: Vec<(&str, bool)> = vec![("OIB-Richtlinie 2 - Erläuterungen", false), (head, false)];
            lines.extend(filler.iter().take(2).map(|line| (line.as_str(), false)));
            lines.push((&body, false));
            lines.extend(filler.iter().skip(2).map(|line| (line.as_str(), false)));
            lines.extend([("OIB-330.2-034/23", false), (&foot, false)]);
            page(number, vec![text(20.0, &lines)])
        })
        .collect();
    let passages = cut_named(&pages, Source::Law, Label { file_name: "oib-rl-2-erlaeuterungen-2023.pdf", doc_class: None });
    for passage in &passages {
        for furniture in ["Seite 3 von 6", "OIB-330.2-034/23", "OIB-Richtlinie 2 - Erläuterungen"] {
            assert!(!passage.text.contains(furniture), "{furniture} stays out of: {}", passage.text);
        }
    }
    let third = found(&passages, "Seite 3 steht")?;
    assert_eq!(clause_of(third).as_deref(), Some("3"));
    assert_eq!(span(third)?, (3, 3));
    Ok(())
}

fn named(passage: &Passage, field: &str) -> Option<String> {
    place(passage).ok()?.get(field)?.as_str().map(str::to_owned)
}

fn title_over<'a>(passages: &'a [Passage], wanted: &str) -> Result<(Option<String>, Option<String>, &'a str), String> {
    let holding = found(passages, wanted)?;
    Ok((named(holding, "clause_title"), named(holding, "clause_path"), &holding.text))
}

const GUIDELINE: Label<'static> = Label { file_name: "oib-rl_2.1_ausgabe_mai_2023.pdf", doc_class: None };

#[test]
fn a_heading_set_over_two_lines_is_one_title_and_its_text_stays_below() -> Fallible {
    let pages = vec![
        page(
            1,
            vec![
                text(
                    60.0,
                    &[("1 Vorbemerkungen", true), ("Die Richtlinie gilt für Betriebsbauten und für Lager, die mit einem Betriebsbau zusammenhängen.", false)],
                ),
                text(120.0, &[("2 Zulässige Netto-Grundfläche in oberirdischen Geschoßen innerhalb", true), ("von Hauptbrandabschnitten", true)]),
                text(180.0, &[("2.1 Die Fläche ist mit der Tabelle 1 begrenzt.", false)]),
                text(
                    220.0,
                    &[
                        ("3 Allgemeine Anforderungen", true),
                        ("Die Anforderungen gelten für alle Geschoße, auch für jene, die nur zeitweise genutzt werden.", false),
                    ],
                ),
            ],
        ),
        page(
            2,
            vec![
                text(
                    60.0,
                    &[
                        ("4 Anforderungen an Lagergebäude und Gebäude mit Lagerbereichen in Pro-", true),
                        ("duktionsräumen", true),
                        ("Dieser Punkt enthält ergänzende Anforderungen", false),
                    ],
                ),
                text(140.0, &[("4.1 Lagergebäude sind freistehend.", false)]),
                text(
                    180.0,
                    &[
                        ("5 Erfordernis eines Brandschutzkonzeptes", true),
                        ("Ein Konzept ist erforderlich, wenn das Gebäude höher ist als die Tabelle 1 es vorsieht.", false),
                    ],
                ),
            ],
        ),
    ];
    let passages = cut_named(&pages, Source::Law, GUIDELINE);
    let second = "Zulässige Netto-Grundfläche in oberirdischen Geschoßen innerhalb von Hauptbrandabschnitten";
    let (_, path, _) = title_over(&passages, "2.1 Die Fläche")?;
    assert_eq!(path, Some(format!("2 {second} › 2.1 Die Fläche ist mit der Tabelle 1 begrenzt.")));
    let fourth = "Anforderungen an Lagergebäude und Gebäude mit Lagerbereichen in Produktionsräumen";
    let (title, path, whole) = title_over(&passages, "Dieser Punkt enthält")?;
    assert_eq!((title.as_deref(), path), (Some(fourth), Some(format!("4 {fourth}"))));
    assert!(whole.ends_with("Lagerbereichen in Produktionsräumen\nDieser Punkt enthält ergänzende Anforderungen"), "{whole}");
    Ok(())
}

#[test]
fn a_heading_in_the_look_of_the_text_is_whole_when_it_stands_alone_in_its_block() -> Fallible {
    let pages = vec![page(
        1,
        vec![
            text(40.0, &[("1 Begriffe", false), ("Es gelten die Begriffsbestimmungen.", false)]),
            text(80.0, &[("2 Anforderungen an Gebäude mit anderer als wohn-, büro- oder", false), ("schulähnlicher Nutzung", false)]),
            text(120.0, &[("Für diese Gebäude gilt das Folgende.", false), ("Es gilt zusätzlich.", false)]),
            text(160.0, &[("3 Die Anlage ist so zu errichten, dass der Betrieb", false), ("niemanden gefährdet.", false)]),
            text(200.0, &[("4 Wärmebereitstellung", false), ("• Raumheizung", false), ("• Warmwasser", false)]),
            text(260.0, &[("5 Es werden folgende Höhen unterschieden:", false), ("Höhen bis 12 m", false)]),
            text(300.0, &[("Die Höhe ist zu messen.", false)]),
            text(340.0, &[("6 Änderungen an bestehenden Gebäuden oder Gebäude-", false), ("teilen", false), ("6.1 Der Bestand ist zu erheben.", false)]),
        ],
    )];
    let passages = cut_named(&pages, Source::Law, GUIDELINE);
    let title = |wanted: &str| -> Result<Option<String>, String> { Ok(title_over(&passages, wanted)?.0) };
    assert_eq!(title("Für diese Gebäude")?.as_deref(), Some("Anforderungen an Gebäude mit anderer als wohn-, büro- oder schulähnlicher Nutzung"));
    assert_eq!(title("niemanden gefährdet")?.as_deref(), Some("Die Anlage ist so zu errichten, dass der Betrieb"));
    assert_eq!(title("• Warmwasser")?.as_deref(), Some("Wärmebereitstellung"));
    assert_eq!(title("Höhen bis 12 m")?.as_deref(), Some("Es werden folgende Höhen unterschieden:"));
    let (_, path, _) = title_over(&passages, "Der Bestand ist zu erheben")?;
    assert_eq!(path.as_deref(), Some("6 Änderungen an bestehenden Gebäuden oder Gebäudeteilen › 6.1 Der Bestand ist zu erheben."));
    Ok(())
}

#[test]
fn a_report_heading_set_over_two_lines_is_one_section() -> Fallible {
    let mut pages = report();
    pages.push(page(
        3,
        vec![text(
            60.0,
            &[
                ("3 Brandschutztechnische Anforderungen an die Trag-", true),
                ("konstruktion des Gebäudes", true),
                ("Die Stützen sind feuerbeständig.", false),
                ("Die Träger sind verkleidet.", false),
            ],
        )],
    ));
    let passages = cut_named(&pages, Source::Office, Label::default());
    let last = passages.last().ok_or("last section")?;
    assert_eq!(
        last.text,
        "3 Brandschutztechnische Anforderungen an die Tragkonstruktion des Gebäudes\n\nDie Stützen sind feuerbeständig.\nDie Träger sind verkleidet."
    );
    assert_eq!(named(last, "clause_title").as_deref(), Some("Brandschutztechnische Anforderungen an die Tragkonstruktion des Gebäudes"));
    Ok(())
}

#[test]
fn a_last_clause_set_over_two_lines_in_the_contents_keeps_its_text() -> Fallible {
    let dots = ".".repeat(40);
    let entry = |title: &str, at: u32| format!("{title} {dots} {at}");
    let contents = [
        "Inhaltsverzeichnis".to_owned(),
        entry("1 Begriffe", 2),
        entry("2 Abstände", 2),
        entry("3 Fluchtwege", 2),
        entry("4 Löschwasser", 2),
        "5 Zusätzliche Anforderungen an Garagen für gasbetriebene".to_owned(),
        entry("Kraftfahrzeuge", 2),
        entry("Anhang", 3),
    ];
    let contents: Vec<(&str, bool)> = contents.iter().map(|line| (line.as_str(), false)).collect();
    let body = text(
        60.0,
        &[
            ("1 Begriffe", true),
            ("Es gelten die Begriffsbestimmungen.", false),
            ("2 Abstände", true),
            ("Die Abstände sind einzuhalten.", false),
            ("3 Fluchtwege", true),
            ("Die Fluchtwege sind freizuhalten.", false),
            ("4 Löschwasser", true),
            ("Das Löschwasser ist vorzuhalten.", false),
            ("5 Zusätzliche Anforderungen an Garagen für gasbetriebene", true),
            ("Kraftfahrzeuge", true),
            ("Die Garagen sind zu lüften.", false),
        ],
    );
    let pages =
        vec![page(1, vec![text(60.0, &contents)]), page(2, vec![body]), page(3, vec![text(60.0, &[("Anhang", true), ("Die Skizzen sind Beispiele.", false)])])];
    let passages = cut_named(&pages, Source::Law, GUIDELINE);
    assert_eq!(title_over(&passages, "zu lüften")?.0.as_deref(), Some("Zusätzliche Anforderungen an Garagen für gasbetriebene Kraftfahrzeuge"));
    assert_eq!(clause_of(found(&passages, "Die Skizzen")?), None);
    Ok(())
}

#[test]
fn text_beside_the_contents_on_their_page_is_cut_like_any_other() -> Fallible {
    let entry = |title: &str, at: u32| format!("{title} {} {at}", ".".repeat(40));
    let first = [
        "Leitfaden für Umbauten".to_owned(),
        "Dieser Leitfaden ersetzt die Fassung aus dem Vorjahr.".to_owned(),
        "Inhaltsverzeichnis".to_owned(),
        entry("0 Vorbemerkungen", 1),
        entry("1 Begriffe", 2),
        entry("2 Abstände", 2),
        entry("3 Fluchtwege", 2),
        entry("4 Löschwasser", 2),
        entry("5 Rauchableitung", 2),
        "0 Vorbemerkungen".to_owned(),
        "Die Vorbemerkungen gelten für alle Punkte.".to_owned(),
    ];
    let first: Vec<(&str, bool)> = first.iter().map(|line| (line.as_str(), false)).collect();
    let second = [
        ("1 Begriffe", false),
        ("Es gelten die Begriffsbestimmungen.", false),
        ("2 Abstände", false),
        ("Die Abstände sind einzuhalten.", false),
        ("3 Fluchtwege", false),
        ("Die Fluchtwege sind freizuhalten.", false),
        ("4 Löschwasser", false),
        ("Das Löschwasser ist vorzuhalten.", false),
        ("5 Rauchableitung", false),
        ("Rauch ist abzuleiten.", false),
    ];
    let passages = cut_named(&[page(1, vec![text(20.0, &first)]), page(2, vec![text(20.0, &second)])], Source::Law, Label::default());
    assert_eq!(clause_of(found(&passages, "gelten für alle Punkte")?).as_deref(), Some("0"));
    assert_eq!(clause_of(found(&passages, "Es gelten die Begriffsbestimmungen")?).as_deref(), Some("1"));
    assert_eq!(found(&passages, "aus dem Vorjahr")?.text, "Leitfaden für Umbauten\nDieser Leitfaden ersetzt die Fassung aus dem Vorjahr.");
    assert!(
        passages.iter().all(|passage| !passage.text.contains("....") && !passage.text.contains("Inhaltsverzeichnis")),
        "the list itself is no text: {passages:?}"
    );
    Ok(())
}

#[test]
fn a_word_broken_at_the_line_end_is_joined_and_a_suspended_hyphen_is_kept() -> Fallible {
    let passages = law(&[
        "1 Begriffe",
        "Es sind Rauch- und Wärmeabzüge, Haupt- und Nebengänge und Gebäude zu unterscheiden.",
        "2 Abzüge",
        "Erforderlich sind Rauch-",
        "und Wärmeabzüge in jedem Ge-",
        "bäude sowie eine wirksame Durch-",
        "lüftung.",
        "3 Abstände",
        "Die Abstände sind einzuhalten.",
        "4 Fluchtwege",
        "Die Fluchtwege sind freizuhalten und zu kennzeichnen.",
        "5 Löschwasser",
        "Das Löschwasser ist vorzuhalten.",
    ]);
    assert!(found(&passages, "2 Abzüge")?.text.ends_with("Erforderlich sind Rauch-\nund Wärmeabzüge in jedem Gebäude sowie eine wirksame Durchlüftung."));
    Ok(())
}

fn sheet_per_flat(footer: impl Fn(u32) -> String) -> Vec<Page> {
    (1..=4)
        .map(|flat| {
            let name = format!("Wohnung Top {flat}");
            let heading = format!("{flat} Ausstattung der Wohnung");
            let counter = footer(flat);
            let lines = [
                ("Büro Muster", false),
                (name.as_str(), false),
                (heading.as_str(), true),
                ("Die Böden sind aus Eiche.", false),
                ("Die Wände sind weiß gestrichen.", false),
                ("Die Fenster haben drei Scheiben.", false),
                ("Die Türen sind aus Holz.", false),
                (counter.as_str(), false),
            ];
            page(flat, vec![text(60.0, &lines)])
        })
        .collect()
}

fn cut_report(pages: &[Page]) -> Vec<Passage> {
    cut_named(pages, Source::Office, Label { file_name: "Ausstattung.pdf", doc_class: None })
}

fn texts(passages: &[Passage]) -> String {
    passages.iter().map(|passage| passage.text.as_str()).collect::<Vec<_>>().join("\n")
}

#[test]
fn a_line_that_differs_from_page_to_page_only_in_its_number_stays_in_the_text() {
    let all = texts(&cut_report(&sheet_per_flat(|page| format!("Seite {page} von 4"))));
    for flat in 1..=4 {
        assert!(all.contains(&format!("Wohnung Top {flat}")), "Top {flat} is missing from: {all}");
    }
    assert_eq!(all.matches("Die Fenster haben drei Scheiben.").count(), 4, "a sentence every flat has stays with every flat: {all}");
    assert!(!all.contains("Büro Muster"), "the running header stays out of: {all}");
}

#[test]
fn a_footer_that_counts_the_pages_stays_out_of_a_report() {
    let footers: [fn(u32) -> String; 14] = [
        |page| format!("Seite {page} von 4"),
        |page| format!("- {page} -"),
        |page| format!("[{page}]"),
        |page| format!("p. {page}"),
        |page| format!("Seite: {page}"),
        |page| format!("Seite: {page} / 4"),
        |page| format!("Baubeschreibung Hubergasse | Seite {page}"),
        |page| format!("Baubeschreibung Hubergasse | {page}"),
        |page| format!("Baubeschreibung Hubergasse 12 {page}"),
        |page| format!("Baubeschreibung Hubergasse - {page} -"),
        |page| format!("Baubeschreibung Hubergasse {page} von 4"),
        |page| format!("Baubeschreibung Hubergasse {page}/4"),
        |page| format!("{page} Baubeschreibung Hubergasse"),
        |page| format!("Büro Muster ZT GmbH Seite {page} von 4 12.03.2024"),
    ];
    for footer in footers {
        let all = texts(&cut_report(&sheet_per_flat(footer)));
        for page in 1..=4 {
            assert!(!all.lines().any(|line| line == footer(page)), "{} stands in: {all}", footer(page));
        }
    }
}

fn report_under(header: impl Fn(u32) -> String) -> Vec<Page> {
    (1..=8)
        .map(|number| {
            let (head, first, second) = (header(number), format!("{number}.1 Decken"), format!("{number}.2 Wände"));
            let says = |part: &str, rest: &str| (format!("Die {part} von Bauteil {number} {rest}"), false);
            let body = |part: &str| [says(part, "sind aus Beton,"), says(part, "bleiben sichtbar und"), says(part, "sind nicht gestrichen.")];
            let mut lines = vec![(head, true), (first, true)];
            lines.extend(body("Decken"));
            lines.push((second, true));
            lines.extend(body("Wände"));
            lines.insert(if number % 2 == 0 { 0 } else { 4 }, ("ENTWURF".to_owned(), true));
            let borrowed: Vec<(&str, bool)> = lines.iter().map(|(text, bold)| (text.as_str(), *bold)).collect();
            page(number, vec![text(60.0, &borrowed)])
        })
        .collect()
}

#[test]
fn a_bold_running_header_opens_no_section_and_hides_none() {
    let headers: [fn(u32) -> String; 8] = [
        |page| format!("{page} Brandschutzkonzept Hubergasse"),
        |page| format!("Brandschutzkonzept Hubergasse Nr. 12 vom 4. Mai 2024 {page}"),
        |page| format!("Seite: {page}"),
        |page| if page % 2 == 0 { "Büro Muster ZT GmbH".to_owned() } else { "Brandschutzkonzept Hubergasse".to_owned() },
        |page| if page > 4 { format!("Brandschutzkonzept {}", page - 1) } else { format!("Brandschutzkonzept {page}") },
        |page| format!("{} Brandschutzkonzept Hubergasse", if page > 6 { page - 1 } else { page }),
        |page| format!("{} Brandschutzkonzept Hubergasse", page - page / 3),
        |page| format!("{} Brandschutzkonzept Hubergasse", 2 - page % 2),
    ];
    let expected: Vec<String> = (1..=8).flat_map(|page| [format!("{page}.1"), format!("{page}.2")]).collect();
    for header in headers {
        let passages = cut_report(&report_under(header));
        assert_eq!(passages.iter().filter_map(clause_of).collect::<Vec<_>>(), expected, "under {}", header(1));
        let all = texts(&passages);
        assert!(!all.contains("ENTWURF"), "a stamp every page has stays out wherever it stands: {all}");
    }
}

#[test]
fn a_running_title_that_carries_a_number_is_read_where_it_changes() {
    let passages = cut_report(&report_under(|page| format!("Teil M{}", page.div_ceil(4))));
    let all = texts(&passages);
    for part in ["Teil M1", "Teil M2"] {
        assert_eq!(all.lines().filter(|line| *line == part).count(), 1, "{part} stands once in: {all}");
    }
}

#[test]
fn a_page_count_is_no_passage_text_however_many_digits_or_pages_it_has() -> Fallible {
    let cut = |count: u32, foot: &dyn Fn(u32) -> String| {
        let pages: Vec<Page> = (1..=count)
            .map(|number| {
                let heads: Vec<u32> = if count < 5 { (1..=3).map(|at| (number - 1) * 3 + at).collect() } else { vec![number] };
                let mut lines: Vec<String> =
                    heads.iter().flat_map(|head| [format!("{head} Anforderung"), format!("Der Inhalt von Punkt {head} steht hier.")]).collect();
                lines.push(foot(number));
                let borrowed: Vec<(&str, bool)> = lines.iter().map(|line| (line.as_str(), false)).collect();
                page(number, vec![text(20.0, &borrowed)])
            })
            .collect();
        cut_named(&pages, Source::Law, GUIDELINE)
    };
    assert!(found(&cut(14, &|number| format!("{number} von 14")), "Punkt 8 steht")?.text.ends_with("Der Inhalt von Punkt 8 steht hier."));
    assert!(found(&cut(14, &|number| format!("{number} von 14")), "Punkt 12 steht")?.text.ends_with("Der Inhalt von Punkt 12 steht hier."));
    assert!(found(&cut(2, &|number| format!("Seite {number} von 2")), "Punkt 6 steht")?.text.ends_with("Der Inhalt von Punkt 6 steht hier."));
    Ok(())
}
