use passages::{Kind, Label, Passage, Source, cut_named};
use reader::{Block, Colour, Ink, Line, Page, Rect, TextBlock, Tint};

const BLUE: Colour = Colour([0, 0, 255]);
const GREEN: Colour = Colour([0, 153, 0]);
const COVER_BLUE: Colour = Colour([0, 61, 204]);
const NAME: &str = "aenderungen_oib-rl_9_ausgabe_mai_2023.pdf";

fn line(at: usize, text: &str, tints: &[(&str, Colour)]) -> Line {
    let y0 = 60.0 + at as f32 * 14.0;
    let tints = tints.iter().filter_map(|(run, colour)| text.find(run).map(|start| Tint { start, end: start + run.len(), colour: *colour })).collect();
    Line { text: text.to_owned(), bounds: Rect { x0: 50.0, y0, x1: 500.0, y1: y0 + 10.0 }, size: 10.0, bold: false, tints }
}

fn page(number: u32, lines: Vec<Line>) -> Page {
    let bounds = Rect { x0: 50.0, y0: 60.0, x1: 500.0, y1: 60.0 + lines.len() as f32 * 14.0 };
    Page { number, width: 595.0, height: 842.0, blocks: vec![Block::Text(TextBlock { bounds, turn: 0, lines })], ink: Ink::default() }
}

fn change_list(legend: bool) -> Vec<Page> {
    let stated = if legend { "blau = inhaltliche Änderung gegenüber Ausgabe April 2019" } else { "Änderungen farblich markiert" };
    let cover = page(
        1,
        vec![
            line(0, "RICHTLINIEN DES INSTITUTS", &[("RICHTLINIEN DES INSTITUTS", COVER_BLUE)]),
            line(1, stated, &[]),
            line(2, "grün = editorielle Änderung", &[]),
        ],
    );
    let body = page(
        2,
        vec![
            line(0, "0 Vorbemerkungen", &[]),
            line(
                1,
                "Die Anforderungen gelten für Gebäude, wobei gegenseitige Wechselwirkungen zu be-",
                &[("wobei gegenseitige Wechselwirkungen zu be-", BLUE)],
            ),
            line(2, "rücksichtigen sind.", &[("rücksichtigen sind", BLUE)]),
            line(3, "1 Begriffe", &[]),
            line(4, "Es gelten die Begriffsbestimmungen.", &[("Begriffsbestimmungen", GREEN)]),
            line(5, "2 Brandabschnitte", &[]),
            line(6, "Brandabschnitte sind zu bilden.", &[]),
            line(7, "3 Fluchtwege", &[]),
            line(8, "Fluchtwege sind freizuhalten.", &[]),
            line(9, "3.1 Photovoltaikanlagen auf Dächern", &[("3.1 Photovoltaikanlagen auf Dächern", BLUE)]),
            line(10, "Die Module müssen BROOF entsprechen.", &[("Die Module müssen BROOF entsprechen.", BLUE)]),
            line(11, "4 Löschwasser", &[]),
            line(12, "Löschwasser ist bereitzustellen, siehe www.oib.or.at", &[("www.oib.or.at", BLUE)]),
        ],
    );
    vec![cover, body]
}

fn marked(passages: &[Passage]) -> Vec<(String, Kind, String)> {
    let clause =
        |passage: &Passage| serde_json::to_value(&passage.place).ok().and_then(|place| place.get("clause_id")?.as_str().map(str::to_owned)).unwrap_or_default();
    let run = |passage: &Passage, start: usize, end: usize| passage.text.chars().skip(start).take(end - start).collect::<String>();
    passages
        .iter()
        .flat_map(|passage| {
            passage
                .changes
                .iter()
                .flat_map(move |changes| changes.marks.iter().map(move |mark| (clause(passage), mark.kind, run(passage, mark.start, mark.end))))
        })
        .collect()
}

#[test]
fn a_change_list_carries_its_blue_runs_as_content_marks_and_its_green_ones_as_editorial_marks() {
    let passages = cut_named(&change_list(true), Source::Law, Label { file_name: NAME, doc_class: None });
    assert_eq!(
        marked(&passages),
        [
            ("0".to_owned(), Kind::Content, "wobei gegenseitige Wechselwirkungen zu berücksichtigen sind".to_owned()),
            ("1".to_owned(), Kind::Editorial, "Begriffsbestimmungen".to_owned()),
            ("3.1".to_owned(), Kind::Content, "3.1 Photovoltaikanlagen auf Dächern\nDie Module müssen BROOF entsprechen.".to_owned()),
        ]
    );
    assert!(passages.iter().all(|passage| passage.changes.as_ref().is_some_and(|changes| changes.against.as_deref() == Some("Ausgabe April 2019"))));
}

#[test]
fn a_table_of_a_change_list_claims_no_marks_its_cells_were_not_read_for() {
    let mut pages = change_list(true);
    let rows = vec![vec![Some("Gebäudeklasse".to_owned()), Some("Anforderung".to_owned())], vec![Some("GK 5".to_owned()), Some("REI 90".to_owned())]];
    if let Some(body) = pages.get_mut(1) {
        body.blocks.push(Block::Table(reader::Table { bounds: Rect { x0: 50.0, y0: 300.0, x1: 500.0, y1: 400.0 }, rows }));
    }
    let passages = cut_named(&pages, Source::Law, Label { file_name: NAME, doc_class: None });
    let tables: Vec<&Passage> = passages.iter().filter(|passage| passage.text.contains("REI 90")).collect();
    assert!(!tables.is_empty() && tables.iter().all(|passage| passage.changes.is_none()), "{tables:?}");
}

#[test]
fn a_document_that_states_no_colour_legend_has_no_marks_to_read() {
    let passages = cut_named(&change_list(false), Source::Law, Label { file_name: NAME, doc_class: None });
    assert!(!passages.is_empty() && passages.iter().all(|passage| passage.changes.is_none()));
}
