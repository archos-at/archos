use super::{Rows, blank, table_pages};
use crate::understanding::transcribe;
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

pub fn prose_pages(text: &str) -> Vec<Page> {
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

fn split_row(line: &str, separator: char) -> Vec<Option<String>> {
    let mut cells = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut signs = line.chars().peekable();
    while let Some(sign) = signs.next() {
        match sign {
            '"' if quoted && signs.peek() == Some(&'"') => {
                cell.push('"');
                signs.next();
            }
            '"' => quoted = !quoted,
            sign if sign == separator && !quoted => cells.push(std::mem::take(&mut cell)),
            sign => cell.push(sign),
        }
    }
    cells.push(cell);
    cells.into_iter().map(|cell| Some(cell.trim().to_owned()).filter(|cell| !cell.is_empty())).collect()
}

fn records(text: &str) -> Vec<String> {
    let mut records = Vec::new();
    let mut record = String::new();
    for line in text.split('\n') {
        if !record.is_empty() {
            record.push('\n');
        }
        record.push_str(line);
        if record.matches('"').count().is_multiple_of(2) {
            records.push(std::mem::take(&mut record));
        }
    }
    if !record.is_empty() {
        records.push(record);
    }
    records
}

fn table_rows(text: &str, tabbed: bool) -> Rows {
    let records = records(text);
    let first = records.first().map(String::as_str).unwrap_or_default();
    let separator = if tabbed {
        '\t'
    } else if first.matches(';').count() > first.matches(',').count() {
        ';'
    } else {
        ','
    };
    records.iter().map(|record| split_row(record, separator)).collect()
}

pub fn text_pages(name: &str, bytes: &[u8]) -> Vec<Page> {
    let text = decoded(bytes);
    let ending = super::ending(name);
    match ending.as_str() {
        "csv" | "tsv" => table_pages(None, &table_rows(&text, ending == "tsv"), &mut 1),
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
}
