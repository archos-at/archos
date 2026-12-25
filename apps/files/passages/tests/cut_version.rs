use passages::{CUT_VERSION, Caption, Drawn, HEADER_SINCE_CUT, Heading, Home, Label, Pages, Passage, Place, Region, Source, cut_named, drawings};
use reader::{Block, Colour, Ink, Line, Page, Pdf, Rect, Table, TextBlock, Tint};
use serde_json::{Value, json};
use std::error::Error;
use std::fmt::Write as _;
use std::path::Path;

const BLUE: Colour = Colour([0, 0, 255]);

fn page(number: u32, blocks: Vec<Block>) -> Page {
    Page { number, width: 595.0, height: 842.0, blocks, ink: Ink { glyphs: 400, ..Ink::default() } }
}

fn text(top: f32, lines: &[&str]) -> Block {
    let lines: Vec<Line> = (0u8..)
        .zip(lines)
        .map(|(at, line)| {
            let (bold, line) = line.strip_prefix('*').map_or((false, *line), |bold| (true, bold));
            let (tints, line) = line.strip_prefix('~').map_or((Vec::new(), line), |blue| (vec![Tint { start: 0, end: blue.len(), colour: BLUE }], blue));
            let y0 = top + f32::from(at) * 14.0;
            Line { text: line.to_owned(), bounds: Rect { x0: 50.0, y0, x1: 500.0, y1: y0 + 10.0 }, size: 10.0, bold, tints }
        })
        .collect();
    let bounds = Rect { x0: 50.0, y0: top, x1: 500.0, y1: lines.last().map_or(top, |last| last.bounds.y1) };
    Block::Text(TextBlock { bounds, turn: 0, lines })
}

fn table(top: f32, rows: Vec<Vec<&str>>) -> Block {
    let rows = rows.into_iter().map(|row| row.into_iter().map(|cell| Some(cell.to_owned())).collect()).collect();
    Block::Table(Table { bounds: Rect { x0: 50.0, y0: top, x1: 500.0, y1: top + 100.0 }, rows, tints: Vec::new() })
}

fn report() -> Vec<Page> {
    let long = vec!["Die Türe T30 im 2. OG schließt, bzw. sie hält z. B. gem. Punkt 3.1 dicht."; 30];
    let rows = std::iter::once(vec!["Tür", "Breite"]).chain(std::iter::repeat_n(vec!["T 1.01, Stiegenhaus, zweiflügelig", "90 cm"], 90)).collect();
    vec![
        page(1, vec![text(20.0, &["Büro Muster"]), text(60.0, &["*1 Allgemeines", "Das Haus hat vier Ge-", "schosse und Tür- und", "Fensterbänder."])]),
        page(
            2,
            vec![
                text(20.0, &["Büro Muster"]),
                text(60.0, &["*1.1 Brandschutz und", "*Fluchtwege", "Die Decken sind feuerbeständig."]),
                text(200.0, &["Tabelle 1: Türen"]),
                table(220.0, rows),
            ],
        ),
        page(
            3,
            vec![text(20.0, &["Büro Muster"]), table(60.0, vec![vec!["Raum", "Fläche"], vec!["Wohn-\nzimmer", "20 m²"]]), text(300.0, &["*2 Haustechnik"])],
        ),
        page(4, vec![text(20.0, &["Büro Muster"]), text(60.0, &long)]),
    ]
}

fn law() -> Vec<Page> {
    let mut clauses = vec!["RICHTLINIE", "blau = inhaltliche Änderung gegenüber Ausgabe April 2019"];
    for clause in ["1 Anwendungsbereich", "2 Begriffe", "2.1 Gebäudeklassen", "3 Brandabschnitte", "4 Fluchtwege", "5 Löschwasser"] {
        clauses.extend([clause, "~Hier steht der Wortlaut der Bestimmung in einem ganzen Satz.", "2 bis 4 gelten entsprechend."]);
    }
    let explained = ["Zu Punkt 2.1 und 2.2", "Die Klassen sind erläutert.", "Zu Punkt 3", "Die Abschnitte sind erläutert."];
    vec![page(1, vec![text(60.0, &clauses)]), page(2, vec![text(60.0, &explained)])]
}

fn printed() -> Result<Vec<Page>, Box<dyn Error>> {
    let shown = |x: u16, y: u16, size: u16, words: &str| format!("BT /F1 {size} Tf {x} {y} Td ({words}) Tj ET ");
    let mut first = shown(72, 720, 16, "1 Rooms") + &shown(72, 696, 11, "The flat has 82 m") + &shown(161, 701, 7, "2") + &shown(168, 696, 11, " and one ter-");
    first += &(shown(72, 682, 11, "race to the south.") + &shown(330, 696, 11, "The right column stands beside") + &shown(330, 682, 11, "the left one."));
    for at in 0..4u16 {
        write!(first, "72 {y} m 372 {y} l S {x} 500 m {x} 590 l S ", y = 500 + 30 * at, x = 72 + 100 * at)?;
    }
    for (at, row) in (0u16..).zip([["Room", "Area", "Floor"], ["Kitchen", "12", "Oak"], ["Bath", "6", "Tiles"]]) {
        for (column, cell) in (0u16..).zip(row) {
            first += &shown(80 + 100 * column, 570 - 30 * at, 10, cell);
        }
    }
    let second = shown(72, 720, 16, "2 Structure") + &shown(72, 696, 11, "The slab is 20 cm thick.");
    Ok(Pdf::open(testing::pdf::of_contents(&[first, second]))?.pages().into_iter().collect::<Result<_, _>>()?)
}

fn plan() -> Vec<Passage> {
    let drawn = |text: &str| Drawn { page: 1, text: text.to_owned(), kind: "floor_plan".to_owned(), scale: Some("1:100".to_owned()), data: "{}".to_owned() };
    drawings(vec![drawn("Grundriss EG."), drawn("Grundriss OG.")], Label { file_name: "Plan.pdf", doc_class: Some("plan") })
}

fn shown(name: &str, passages: &[Passage]) -> Value {
    let passages: Vec<Value> = passages
        .iter()
        .map(|passage| {
            let changes = passage.changes.as_ref().map(|changes| json!({"marks": changes.marks, "against": changes.against}));
            json!({"page": passage.page, "place": passage.place, "embedded": passage.embedded(name, None), "changes": changes})
        })
        .collect();
    json!({ name: passages })
}

#[test]
fn what_is_cut_moves_only_with_the_version_a_stored_cut_is_compared_by() -> Result<(), Box<dyn Error>> {
    let cut = |name: &str, pages: &[Page], source: Source| shown(name, &cut_named(pages, source, Label { file_name: name, doc_class: None }));
    let printed = printed()?;
    let now = serde_json::to_string_pretty(&[
        cut("Bericht.pdf", &report(), Source::Office),
        cut("Richtlinie.pdf", &law(), Source::Law),
        cut("Printed.pdf", &printed, Source::Office),
        shown("Plan.pdf", &plan()),
    ])? + "\n";
    let kept = Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("tests/cuts/{CUT_VERSION}.json"));
    if std::fs::read_to_string(&kept).unwrap_or_default() == now {
        return Ok(());
    }
    let written = Path::new(env!("CARGO_TARGET_TMPDIR")).join("cut.json");
    std::fs::write(&written, now)?;
    Err(format!(
        "the reader or the cutter cuts documents otherwise than cut {CUT_VERSION}, and every document already read keeps its old passages until CUT_VERSION \
         (passages/src/lib.rs) is raised. Raise it, move {} to the new number and put {} in its place",
        kept.display(),
        written.display()
    )
    .into())
}

fn headers() -> String {
    let heading = |ids: &[&str]| Heading {
        id: "2.1".to_owned(),
        ids: ids.iter().map(|id| (*id).to_owned()).collect(),
        title: "Wände".to_owned(),
        path: "2 Brandschutz › 2.1 Wände".to_owned(),
        depth: 2,
    };
    let (pages, long) = (Pages { first: 2, last: 3 }, Heading { title: "Ein langer Titel ".repeat(200), ..heading(&["2.1"]) });
    let region = Region { kind: "floor_plan".to_owned(), scale: Some("1:100".to_owned()), data: "{}".to_owned(), index: 0, of: 1 };
    let places = [
        Place::Page { page: 1 },
        Place::OutsideClauses { page: 1 },
        Place::Clause { pages, heading: heading(&["2.1"]) },
        Place::Clause { pages, heading: heading(&["2.1", "2.2"]) },
        Place::Clause { pages, heading: long },
        Place::Section { pages, order: 1, part: 0, heading: Some(heading(&["2.1"])) },
        Place::Section { pages, order: 1, part: 0, heading: None },
        Place::CaptionedTable { pages, caption: Caption { id: "T1".to_owned(), title: "Räume".to_owned() }, part: 0 },
        Place::Table { page: 1, index: 0, part: None, home: None },
        Place::Table { page: 1, index: 0, part: None, home: Some(Home { section: None, heading: heading(&["2.1"]) }) },
        Place::Drawing { page: 4, region },
    ];
    let texts = places.into_iter().zip([None, Some("plan")].into_iter().cycle());
    let texts = texts.map(|(place, class)| Passage { text: "Der Absatz.".to_owned(), page: 1, place, changes: None }.embedded("Plan.pdf", class));
    texts.collect::<Vec<_>>().join("\n\n") + "\n"
}

#[test]
fn a_header_moves_only_with_the_cut_stored_vectors_are_kept_from() -> Result<(), Box<dyn Error>> {
    let kept = Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("tests/headers/{HEADER_SINCE_CUT}.txt"));
    let now = headers();
    if std::fs::read_to_string(&kept).unwrap_or_default() == now {
        return Ok(());
    }
    let written = Path::new(env!("CARGO_TARGET_TMPDIR")).join("headers.txt");
    std::fs::write(&written, now)?;
    Err(format!(
        "a passage is embedded under another header than since cut {HEADER_SINCE_CUT}, and a document cut again keeps the vectors made with the old one. \
         Raise CUT_VERSION, set HEADER_SINCE_CUT (passages/src/lib.rs) to it, move {} to that number and put {} in its place",
        kept.display(),
        written.display()
    )
    .into())
}
