use crate::outside::provider::{Endpoint, Provider, Step};
use crate::read::understanding::model::{Ask, Asked, Part};
use reader::{Block, Ink, Line, Page, Rect, Table, TextBlock};

pub(crate) const VERSION: u32 = 0;
pub(crate) const READ_LONG_SIDE: u32 = 2048;
pub(crate) const READ_JPEG_QUALITY: u8 = 85;
const MOST_TOKENS: u32 = 4096;
const NO_TEXT: &str = "[KEIN TEXT]";
const BODY: f32 = 10.0;
const LEADING: f32 = 1.4;
const HEADING_STEP: f32 = 2.0;
const HEADING_LEVELS: usize = 3;

const INSTRUCTIONS: &str = "\
Du bist ein OCR-System. Transkribiere den Text dieser gescannten Dokumentseite wortgetreu.

Regeln:
- Gib ausschließlich den Text wieder, der auf der Seite steht. Nichts zusammenfassen, nichts erklären, nichts ergänzen, nichts übersetzen, nichts korrigieren.
- Behalte die Lesereihenfolge bei (bei mehreren Spalten: erst die linke Spalte vollständig, dann die rechte).
- Überschriften als Markdown-Überschriften (#, ##, ###) entsprechend ihrer Ebene.
- Tabellen als Markdown-Tabellen mit Kopfzeile; jede Zeile der Vorlage wird eine Tabellenzeile.
- Aufzählungen und Nummerierungen (1., a), -, •) so wie auf der Seite.
- Umlaute, ß, Paragraphenzeichen (§), Maßeinheiten und Zahlen exakt wie gedruckt (Dezimalkomma bleibt Komma).
- Unleserliche Stellen markierst du als [unleserlich]; rate keine Wörter.
- Stempel, handschriftliche Vermerke und Unterschriften: als [Stempel: …], [handschriftlich: …], [Unterschrift] kennzeichnen, lesbaren Text darin wiedergeben.
- Kopf- und Fußzeilen (Seitenzahlen, Aktenzahl) wiedergeben.
- Keine Einleitung, kein Kommentar, keine Codeblöcke um die Antwort.

Ist die Seite leer oder enthält sie keinen lesbaren Text, antwortest du NUR mit: [KEIN TEXT]";

pub(crate) async fn transcribe(asker: &Provider, endpoint: &Endpoint, picture: Vec<u8>) -> Asked<Option<String>> {
    let ask = Ask { step: Step::Transcribe, endpoint, instructions: INSTRUCTIONS, parts: vec![Part::Jpeg(picture)], max_tokens: MOST_TOKENS };
    asker.write(ask).await.then(|text| Ok(Some(text.trim().to_owned()).filter(|text| text != NO_TEXT)))
}

pub(crate) fn as_page(own: &Page, transcript: &str) -> Page {
    let mut blocks: Vec<Block> = Vec::new();
    let mut top = 0.0f32;
    let lines: Vec<&str> = transcript.lines().map(str::trim).collect();
    for run in lines.chunk_by(|one, next| kind(one) == kind(next)) {
        let height = |size: f32| size * LEADING;
        let placed = |top: f32, size: f32| Rect { x0: 0.0, y0: top, x1: own.width, y1: top + size };
        match run.first().map(|first| kind(first)) {
            Some(Kind::Row) => {
                let rows: Vec<Vec<Option<String>>> = run.iter().filter(|row| !rules(row)).map(|row| cells(row)).collect();
                let tall = height(BODY) * rows.len() as f32;
                blocks.push(Block::Table(Table { bounds: Rect { x0: 0.0, y0: top, x1: own.width, y1: top + tall }, rows, tints: Vec::new() }));
                top += tall;
            }
            Some(Kind::Text) => {
                let start = top;
                let mut written = Vec::with_capacity(run.len());
                for line in run {
                    let (level, text) = heading(line);
                    let size = BODY + HEADING_STEP * level.map_or(0.0, |level| (HEADING_LEVELS + 1).saturating_sub(level).max(1) as f32);
                    written.push(Line { text: text.to_owned(), bounds: placed(top, size), size, bold: level.is_some(), tints: Vec::new() });
                    top += height(size);
                }
                blocks.push(Block::Text(TextBlock { bounds: Rect { x0: 0.0, y0: start, x1: own.width, y1: top }, turn: 0, lines: written }));
            }
            Some(Kind::Blank) | None => top += height(BODY),
        }
    }
    Page { number: own.number, width: own.width, height: own.height.max(top), blocks, ink: Ink { glyphs: 0, ..own.ink } }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Blank,
    Row,
    Text,
}

fn kind(line: &str) -> Kind {
    match line {
        "" => Kind::Blank,
        row if row.starts_with('|') => Kind::Row,
        _ => Kind::Text,
    }
}

fn rules(row: &str) -> bool {
    row.chars().all(|sign| matches!(sign, '|' | '-' | ':' | ' '))
}

fn cells(row: &str) -> Vec<Option<String>> {
    let inner = row.strip_prefix('|').unwrap_or(row);
    let inner = inner.strip_suffix('|').unwrap_or(inner);
    inner.split('|').map(|cell| Some(cell.trim().to_owned()).filter(|cell| !cell.is_empty())).collect()
}

fn heading(line: &str) -> (Option<usize>, &str) {
    let level = line.chars().take_while(|sign| *sign == '#').count();
    match line.get(level..).and_then(|rest| rest.strip_prefix(' ')) {
        Some(title) if level > 0 => (Some(level), title.trim()),
        _ => (None, line),
    }
}

#[cfg(test)]
mod understand_transcribe {
    use super::*;
    use crate::read::understanding::{RAISE_THE_VERSION, pinned};
    use passages::{Label, Source, cut_named};
    use reader::{Colour, Tint};

    #[test]
    fn the_prompt_is_pinned_with_the_version_a_read_again_compares() {
        let picture = format!("{READ_LONG_SIDE} {READ_JPEG_QUALITY}");
        assert_eq!(
            pinned(VERSION, &[INSTRUCTIONS, NO_TEXT, picture.as_str()]),
            (0, "0a77a6dffae633c040f2da1d8b3f916443c42a4f3743d138da09b8359f45f53c".to_owned()),
            "{RAISE_THE_VERSION}"
        );
    }

    #[test]
    fn a_change_list_page_transcribed_over_garbled_glyphs_is_not_read_for_marks() {
        let stated = ["blau = inhaltliche Änderung gegenüber Ausgabe April 2019", "grün = editorielle Änderung"];
        let colours = [Colour([0, 0, 255]), Colour([0, 153, 0])];
        let lines = stated
            .iter()
            .zip(colours)
            .enumerate()
            .map(|(at, (text, colour))| {
                let y0 = 60.0 + at as f32 * 14.0;
                Line {
                    text: (*text).to_owned(),
                    bounds: Rect { x0: 50.0, y0, x1: 500.0, y1: y0 + 10.0 },
                    size: 10.0,
                    bold: false,
                    tints: vec![Tint { start: 0, end: text.len(), colour }],
                }
            })
            .collect();
        let bounds = Rect { x0: 50.0, y0: 60.0, x1: 500.0, y1: 84.0 };
        let legend = Page {
            number: 1,
            width: 595.0,
            height: 842.0,
            blocks: vec![Block::Text(TextBlock { bounds, turn: 0, lines })],
            ink: Ink { glyphs: 120, ..Ink::default() },
        };
        let garbled = Page { number: 2, width: 595.0, height: 842.0, blocks: Vec::new(), ink: Ink { glyphs: 400, unmapped_glyphs: 200, ..Ink::default() } };
        let read = as_page(&garbled, "Die Anforderungen gelten für alle Gebäude.\n\nSie gelten weiter.");
        let passages = cut_named(&[legend, read], Source::Law, Label { file_name: "aenderungen_oib-rl_9_ausgabe_mai_2023.pdf", doc_class: None });
        let transcribed: Vec<_> = passages.iter().filter(|passage| passage.page == 2).collect();
        assert!(!transcribed.is_empty() && transcribed.iter().all(|passage| passage.changes.is_none()), "{passages:?}");
    }
}
