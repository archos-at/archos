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
    Page { number, width: 595.0, height: 842.0, blocks: vec![Block::Text(TextBlock { bounds, turn: 0, lines })], ink: Ink { glyphs: 400, ..Ink::default() } }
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

fn with_table(mut pages: Vec<Page>, tints: Vec<Vec<Vec<Tint>>>) -> Vec<Page> {
    let rows = vec![vec![Some("Gebäudeklasse".to_owned()), Some("Anforderung".to_owned())], vec![Some("GK 5".to_owned()), Some("REI 90 und A2".to_owned())]];
    if let Some(body) = pages.get_mut(1) {
        body.blocks.push(Block::Table(reader::Table { bounds: Rect { x0: 50.0, y0: 300.0, x1: 500.0, y1: 400.0 }, rows, tints }));
    }
    pages
}

fn table_marks(passages: &[Passage]) -> Vec<Option<Vec<(Kind, String)>>> {
    let tables = passages.iter().filter(|passage| passage.text.contains("REI 90"));
    let run = |passage: &Passage, start: usize, end: usize| passage.text.chars().skip(start).take(end - start).collect::<String>();
    tables
        .map(|passage| passage.changes.as_ref().map(|changes| changes.marks.iter().map(|mark| (mark.kind, run(passage, mark.start, mark.end))).collect()))
        .collect()
}

#[test]
fn a_coloured_table_cell_is_a_mark_in_its_table_passage() {
    let blue = vec![vec![Vec::new(), Vec::new()], vec![Vec::new(), vec![Tint { start: 0, end: 6, colour: BLUE }, Tint { start: 11, end: 13, colour: GREEN }]]];
    let passages = cut_named(&with_table(change_list(true), blue), Source::Law, Label { file_name: NAME, doc_class: None });
    assert_eq!(table_marks(&passages), [Some(vec![(Kind::Content, "REI 90".to_owned()), (Kind::Editorial, "A2".to_owned())])]);
}

#[test]
fn a_table_without_colour_on_a_page_read_from_its_glyphs_is_unchanged() {
    let passages = cut_named(&with_table(change_list(true), Vec::new()), Source::Law, Label { file_name: NAME, doc_class: None });
    assert_eq!(table_marks(&passages), [Some(Vec::new())]);
}

#[test]
fn a_page_read_from_its_picture_claims_no_marks_and_no_unchanged_text() {
    let mut pages = change_list(true);
    if let Some(body) = pages.get_mut(1) {
        body.ink.glyphs = 0;
    }
    let passages = cut_named(&pages, Source::Law, Label { file_name: NAME, doc_class: None });
    assert!(!passages.is_empty() && passages.iter().filter(|passage| passage.page == 2).all(|passage| passage.changes.is_none()));
}

#[test]
fn a_legend_whose_colours_are_written_nowhere_reads_no_marks() {
    let mut pages = change_list(true);
    for line in pages.iter_mut().flat_map(|page| page.blocks.iter_mut()).flat_map(|block| match block {
        Block::Text(text) => text.lines.iter_mut().collect::<Vec<_>>(),
        Block::Table(_) => Vec::new(),
    }) {
        line.tints.retain(|tint| tint.colour != GREEN);
    }
    let passages = cut_named(&pages, Source::Law, Label { file_name: NAME, doc_class: None });
    assert!(passages.iter().all(|passage| passage.changes.is_none()));
}

const DEFINITIONS: &str = "aenderungen_oib-rl_begriffsbestimmungen_ausgabe_mai_2023.pdf";

fn definitions_page(number: u32, term: &str, meaning: &str, tints: &[(&str, Colour)]) -> Page {
    page(
        number,
        vec![
            line(0, "OIB-330-003/23", &[("OIB-330-003/23", BLUE)]),
            line(1, "Begriffsbestimmungen", &[]),
            line(2, term, &[]),
            line(3, meaning, tints),
            line(4, "Begriffsbestimmungen Ausgabe Mai 2023", &[("Begriffsbestimmungen Ausgabe Mai 2023", BLUE)]),
            line(5, &format!("Seite {number} von 5"), &[]),
        ],
    )
}

#[test]
fn a_change_list_without_punkte_keeps_its_marks_on_each_page_but_not_on_its_running_lines_or_its_legend() {
    let title = page(
        1,
        vec![
            line(0, "OIB-330-003/23", &[("OIB-330-003/23", BLUE)]),
            line(1, "Änderungen farblich markiert", &[("Änderungen farblich markiert", BLUE)]),
            line(2, "blau = inhaltliche Änderung gegenüber Ausgabe April 2019", &[("blau = inhaltliche Änderung gegenüber Ausgabe April 2019", BLUE)]),
            line(3, "grün = editorielle Änderung gegenüber Ausgabe April 2019", &[("grün = editorielle Änderung gegenüber Ausgabe April 2019", GREEN)]),
        ],
    );
    let pages = vec![
        title,
        definitions_page(2, "Abfallsammelraum", "Allseitig geschlossener Raum zur Sammlung von Abfall.", &[]),
        definitions_page(3, "Abstellraum", "Raum zum Abstellen von Fahrrädern und Kinderwagen.", &[("und Kinderwagen", BLUE)]),
        definitions_page(4, "Anbindeleitung", "Verbindung zwischen Steigleitung und Wärmeabgabe.", &[("Wärmeabgabe", GREEN)]),
        definitions_page(5, "Aufenthaltsraum", "Raum zum Aufenthalt von Personen.", &[]),
    ];
    let passages = cut_named(&pages, Source::Law, Label { file_name: DEFINITIONS, doc_class: None });
    let run = |passage: &Passage, start: usize, end: usize| passage.text.chars().skip(start).take(end - start).collect::<String>();
    let marks: Vec<(u32, Kind, String)> = passages
        .iter()
        .flat_map(|passage| {
            passage.changes.iter().flat_map(move |changes| changes.marks.iter().map(move |mark| (passage.page, mark.kind, run(passage, mark.start, mark.end))))
        })
        .collect();
    assert_eq!(marks, [(3, Kind::Content, "und Kinderwagen".to_owned()), (4, Kind::Editorial, "Wärmeabgabe".to_owned())]);
    assert!(passages.iter().all(|passage| passage.changes.is_some()), "{passages:?}");
}

#[test]
fn a_document_that_states_no_colour_legend_has_no_marks_to_read() {
    let passages = cut_named(&change_list(false), Source::Law, Label { file_name: NAME, doc_class: None });
    assert!(!passages.is_empty() && passages.iter().all(|passage| passage.changes.is_none()));
}

fn text_at(top: usize, lines: Vec<Line>) -> Block {
    let shifted: Vec<Line> = lines
        .into_iter()
        .map(|line| Line { bounds: Rect { y0: line.bounds.y0 + top as f32 * 14.0, y1: line.bounds.y1 + top as f32 * 14.0, ..line.bounds }, ..line })
        .collect();
    let y0 = shifted.first().map_or(0.0, |line| line.bounds.y0);
    let bounds = Rect { x0: 50.0, y0, x1: 500.0, y1: shifted.last().map_or(y0, |line| line.bounds.y1) };
    Block::Text(TextBlock { bounds, turn: 0, lines: shifted })
}

fn grid(top: usize, rows: &[&[&str]], blue: &[(usize, usize)]) -> Block {
    let cells = rows.iter().map(|row| row.iter().map(|cell| Some((*cell).to_owned())).collect()).collect();
    let tints = rows
        .iter()
        .enumerate()
        .map(|(row, cells)| {
            cells
                .iter()
                .enumerate()
                .map(|(column, cell)| if blue.contains(&(row, column)) { vec![Tint { start: 0, end: cell.len(), colour: BLUE }] } else { Vec::new() })
                .collect()
        })
        .collect();
    let y0 = 60.0 + top as f32 * 14.0;
    Block::Table(reader::Table { bounds: Rect { x0: 50.0, y0, x1: 500.0, y1: y0 + rows.len() as f32 * 14.0 }, rows: cells, tints })
}

fn tabled_page(number: u32, blocks: Vec<Block>) -> Page {
    Page { number, width: 595.0, height: 842.0, blocks, ink: Ink { glyphs: 900, ..Ink::default() } }
}

#[test]
fn the_new_gk_5_column_of_a_table_and_its_new_footnotes_come_out_marked() {
    let gk5 = "GK 5 mit abgeschlossenem Gang, Freilauftürschließer und Rauchabzugseinrichtung (4)";
    let stairs = tabled_page(
        3,
        vec![
            text_at(0, vec![line(0, "4.1 Treppenhäuser", &[]), line(1, "Tabelle 2b: Anforderungen an Treppenhäuser", &[])]),
            grid(3, &[&["", "GK 4", "GK 5", gk5], &["Wände", "REI 60", "REI 90", "REI 90 und A2"]], &[(0, 3), (1, 3)]),
            text_at(7, vec![line(0, "(4) Gilt nur bei Rauchabzug an oberster Stelle.", &[("(4) Gilt nur bei Rauchabzug an oberster Stelle.", BLUE)])]),
        ],
    );
    let escape = tabled_page(
        4,
        vec![
            text_at(0, vec![line(0, "4.2 Arbeitsstätten", &[]), line(1, "Tabelle 6: Fluchtwege in Arbeitsstätten", &[])]),
            grid(2, &[&["Fluchtweg", "Länge"], &["Arbeitsstätte (1)", "40 m (2)"]], &[]),
            text_at(
                6,
                vec![
                    line(0, "(1) gemäß Arbeitsstättenverordnung (AStV)", &[("(1) gemäß Arbeitsstättenverordnung (AStV)", BLUE)]),
                    line(1, "(2) gemessen in der Gehlinie", &[("(2) gemessen in der Gehlinie", BLUE)]),
                    line(2, "(3) bei Sprinkleranlage 50 m", &[("(3) bei Sprinkleranlage 50 m", BLUE)]),
                ],
            ),
        ],
    );
    let mut pages = change_list(true);
    pages.extend([stairs, escape]);
    let passages = cut_named(&pages, Source::Law, Label { file_name: NAME, doc_class: None });
    let run = |passage: &Passage, start: usize, end: usize| passage.text.chars().skip(start).take(end - start).collect::<String>();
    let marks: Vec<(u32, Kind, String)> = passages
        .iter()
        .flat_map(|passage| {
            passage.changes.iter().flat_map(move |changes| changes.marks.iter().map(move |mark| (passage.page, mark.kind, run(passage, mark.start, mark.end))))
        })
        .filter(|(page, ..)| *page > 2)
        .collect();
    assert_eq!(
        marks,
        [
            (3, Kind::Content, "(4) Gilt nur bei Rauchabzug an oberster Stelle.".to_owned()),
            (4, Kind::Content, "(1) gemäß Arbeitsstättenverordnung (AStV)\n(2) gemessen in der Gehlinie\n(3) bei Sprinkleranlage 50 m".to_owned()),
            (3, Kind::Content, gk5.to_owned()),
            (3, Kind::Content, "REI 90 und A2".to_owned()),
        ],
        "{passages:#?}"
    );
}

fn marks_by_page(pages: &[Page]) -> Vec<(u32, Kind, String)> {
    let passages = cut_named(pages, Source::Law, Label { file_name: NAME, doc_class: None });
    let run = |passage: &Passage, start: usize, end: usize| passage.text.chars().skip(start).take(end - start).collect::<String>();
    passages
        .iter()
        .flat_map(|passage| {
            passage.changes.iter().flat_map(move |changes| changes.marks.iter().map(move |mark| (passage.page, mark.kind, run(passage, mark.start, mark.end))))
        })
        .collect()
}

#[test]
fn a_clause_that_runs_on_from_the_legend_page_keeps_the_marks_of_its_next_page() {
    let legend = page(
        1,
        vec![
            line(0, "blau = inhaltliche Änderung gegenüber Ausgabe April 2019", &[("blau = inhaltliche Änderung gegenüber Ausgabe April 2019", BLUE)]),
            line(1, "grün = editorielle Änderung", &[("grün = editorielle Änderung", GREEN)]),
            line(2, "0 Vorbemerkungen", &[]),
            line(3, "Die Anforderungen gelten für alle Gebäude,", &[("alle Gebäude,", GREEN)]),
        ],
    );
    let next = page(
        2,
        vec![
            line(0, "sofern sie neu errichtet werden.", &[("sofern sie neu errichtet werden.", GREEN)]),
            line(1, "1 Begriffe", &[]),
            line(2, "Es gelten die Begriffsbestimmungen.", &[("Begriffsbestimmungen", BLUE)]),
            line(3, "2 Brandabschnitte", &[]),
            line(4, "Brandabschnitte sind zu bilden.", &[]),
            line(5, "3 Fluchtwege", &[]),
            line(6, "Fluchtwege sind freizuhalten.", &[]),
            line(7, "4 Löschwasser", &[]),
            line(8, "Löschwasser ist bereitzustellen.", &[]),
        ],
    );
    let marks = marks_by_page(&[legend, next]);
    assert_eq!(marks, [(1, Kind::Editorial, "sofern sie neu errichtet werden.".to_owned()), (2, Kind::Content, "Begriffsbestimmungen".to_owned())]);
}

#[test]
fn a_table_that_runs_on_from_the_legend_page_keeps_the_marks_of_its_next_page() {
    let head: &[&str] = &["Gebäudeklasse", "Anforderung"];
    let legend = tabled_page(
        1,
        vec![
            text_at(
                0,
                vec![
                    line(0, "blau = inhaltliche Änderung gegenüber Ausgabe April 2019", &[("blau = inhaltliche Änderung gegenüber Ausgabe April 2019", BLUE)]),
                    line(1, "grün = editorielle Änderung", &[("grün = editorielle Änderung", GREEN)]),
                    line(2, "0 Vorbemerkungen", &[]),
                    line(3, "Tabelle 1: Feuerwiderstand", &[]),
                ],
            ),
            grid(5, &[head, &["GK 1", "REI 30"]], &[(1, 1)]),
        ],
    );
    let next = tabled_page(
        2,
        vec![
            grid(0, &[head, &["GK 5", "REI 90 und A2"]], &[(1, 1)]),
            text_at(
                4,
                vec![
                    line(0, "1 Begriffe", &[]),
                    line(1, "Es gelten die Begriffsbestimmungen.", &[("Begriffsbestimmungen", GREEN)]),
                    line(2, "2 Brandabschnitte", &[]),
                    line(3, "Brandabschnitte sind zu bilden.", &[]),
                    line(4, "3 Fluchtwege", &[]),
                    line(5, "Fluchtwege sind freizuhalten.", &[]),
                    line(6, "4 Löschwasser", &[]),
                    line(7, "Löschwasser ist bereitzustellen.", &[]),
                ],
            ),
        ],
    );
    let marks = marks_by_page(&[legend, next]);
    assert_eq!(marks, [(2, Kind::Editorial, "Begriffsbestimmungen".to_owned()), (1, Kind::Content, "REI 90 und A2".to_owned())]);
}
