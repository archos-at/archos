use super::page_words::page_words;
use super::{ROWS_PER_PAGE, Rows, blank, table_pages};
use crate::read::understanding::transcribe;
use encoding_rs::{Encoding, UTF_8, WINDOWS_1252};
use reader::Page;

const PAGE_CHARS: usize = 3000;
const FORM_FEED: char = '\u{c}';

fn decoded(bytes: &[u8]) -> String {
    let (encoding, skipped) = Encoding::for_bom(bytes).unwrap_or(if std::str::from_utf8(bytes).is_ok() { (UTF_8, 0) } else { (WINDOWS_1252, 0) });
    let (text, _) = encoding.decode_without_bom_handling(bytes.get(skipped..).unwrap_or_default());
    text.replace("\r\n", "\n").replace('\r', "\n")
}

fn page_end(text: &str) -> usize {
    let Some((limit, _)) = text.char_indices().nth(PAGE_CHARS) else { return text.len() };
    let head = text.get(..limit).unwrap_or_default();
    head.rfind("\n\n").map(|at| at + 2).or_else(|| head.rfind('\n').map(|at| at + 1)).filter(|at| *at > 0).unwrap_or(limit)
}

pub(crate) fn prose_pages(text: &str) -> Vec<Page> {
    let mut pages = Vec::new();
    for part in text.split(FORM_FEED) {
        let mut rest = part.trim_matches('\n');
        while !rest.trim().is_empty() {
            let (page, after) = rest.split_at(page_end(rest));
            let number = u32::try_from(pages.len() + 1).unwrap_or(u32::MAX);
            pages.push(transcribe::as_page(&blank(number), page.trim_matches('\n')));
            rest = after.trim_start_matches('\n');
        }
    }
    pages
}

fn table_rows(text: &str, tabbed: bool) -> Rows {
    let first = text.lines().next().unwrap_or_default();
    let delimiter = if tabbed {
        b'\t'
    } else if first.matches(';').count() > first.matches(',').count() {
        b';'
    } else {
        b','
    };
    let mut table = csv::ReaderBuilder::new().delimiter(delimiter).has_headers(false).flexible(true).trim(csv::Trim::All).from_reader(text.as_bytes());
    table.records().flatten().map(|record| record.iter().map(|cell| Some(cell.to_owned()).filter(|cell| !cell.is_empty())).collect()).collect()
}

pub(crate) fn text_pages(name: &str, bytes: &[u8]) -> Vec<Page> {
    let text = decoded(bytes);
    let ending = super::ending(name);
    match ending.as_str() {
        "csv" | "tsv" => table_pages(None, &table_rows(&text, ending == "tsv"), ROWS_PER_PAGE, &mut 1),
        "md" | "markdown" => prose_pages(&page_words(&text)),
        _ => prose_pages(&text),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_ends_at_a_form_feed_or_at_the_last_paragraph_before_three_thousand_characters() {
        let paragraph = format!("{}\n\n", "Wort ".repeat(199).trim_end());
        let text = format!("# Titel\n\n{}\u{c}Anhang", paragraph.repeat(7));
        let pages = text_pages("bericht.md", text.as_bytes());
        let texts: Vec<String> = pages.iter().map(Page::text).collect();
        assert_eq!(texts.len(), 4, "{texts:?}");
        assert_eq!(pages.iter().map(|page| page.number).collect::<Vec<_>>(), vec![1, 2, 3, 4]);
        assert!(texts.first().is_some_and(|text| text.starts_with("Titel\n\nWort Wort")));
        assert!(texts.iter().take(3).all(|text| text.chars().count() <= PAGE_CHARS));
        assert_eq!(texts.last().map(String::as_str), Some("Anhang"));
        assert_eq!(texts, text_pages("bericht.md", text.as_bytes()).iter().map(Page::text).collect::<Vec<_>>(), "the same bytes make the same pages");
    }

    #[test]
    fn a_markdown_page_is_read_without_the_signs_of_its_directives_and_a_plain_text_file_as_written() {
        let written = ":::callout{tone=\"tip\"}\n**Frist** am 3. Mai\n:::\n\n::page[Protokoll]{href=\"/app/files/1\"}";
        let read = |name: &str| text_pages(name, written.as_bytes()).iter().map(Page::text).collect::<Vec<_>>();
        assert_eq!(read("Seite.md"), ["**Frist** am 3. Mai\n\nProtokoll"]);
        assert_eq!(read("Seite.MARKDOWN"), read("Seite.md"));
        assert!(read("seite.txt").concat().contains(":::callout{tone=\"tip\"}"));
    }

    #[test]
    fn markdown_without_directives_is_cut_as_it_always_was() {
        let ordinary =
            format!("# Titel\n\n| A | B |\n| --- | --- |\n| 1 | [x](https://example.org) |\n\n```\n::contents\n```\n\n:::\n\n{}", "Wort 1:100 ".repeat(700));
        assert_eq!(format!("{:?}", text_pages("a.md", ordinary.as_bytes())), format!("{:?}", prose_pages(&ordinary)));
    }

    #[test]
    fn a_page_without_a_break_is_cut_at_the_limit() {
        let pages = prose_pages(&"x".repeat(PAGE_CHARS * 2 + 5));
        assert_eq!(pages.iter().map(|page| page.text().len()).collect::<Vec<_>>(), vec![PAGE_CHARS, PAGE_CHARS, 5]);
        assert!(prose_pages("\n\n  \n").is_empty());
    }

    #[test]
    fn text_in_a_western_encoding_or_with_a_byte_order_mark_is_read() {
        assert_eq!(text_pages("a.txt", b"Stra\xdfe").first().map(Page::text).as_deref(), Some("Straße"));
        assert_eq!(text_pages("a.txt", b"\xef\xbb\xbfGr\xc3\xbc\xc3\x9fe").first().map(Page::text).as_deref(), Some("Grüße"));
        assert_eq!(text_pages("a.txt", b"\xff\xfeA\x00\xe4\x00").first().map(Page::text).as_deref(), Some("Aä"));
    }

    #[test]
    fn a_csv_becomes_a_table_with_quoted_cells_and_the_separator_it_uses() {
        let text = "Raum;Fläche;Notiz\r\nBüro;\"12,5\";\"zwei\nZeilen\"\r\nFlur;4;\"sagt \"\"hallo\"\"\"\r\n";
        let pages = text_pages("räume.csv", text.as_bytes());
        assert_eq!(pages.len(), 1);
        assert_eq!(
            pages.first().map(Page::text).as_deref(),
            Some("| Raum | Fläche | Notiz |\n| --- | --- | --- |\n| Büro | 12,5 | zwei Zeilen |\n| Flur | 4 | sagt \"hallo\" |")
        );
        let tabbed = text_pages("a.tsv", b"a\tb,c\n1\t2,3");
        assert_eq!(tabbed.first().map(Page::text).as_deref(), Some("| a | b,c |\n| --- | --- |\n| 1 | 2,3 |"));
    }

    #[test]
    fn a_quote_inside_a_cell_is_a_character_and_keeps_the_rows_apart() {
        let text = "Raum;Leitung;Notiz\nFlur;4\" Rohr;alt\nBad;2\" Rohr;neu\nKüche;1;\"\"\n";
        let pages = text_pages("leitungen.csv", text.as_bytes());
        assert_eq!(
            pages.first().map(Page::text).as_deref(),
            Some("| Raum | Leitung | Notiz |\n| --- | --- | --- |\n| Flur | 4\" Rohr | alt |\n| Bad | 2\" Rohr | neu |\n| Küche | 1 |  |")
        );
    }
}
