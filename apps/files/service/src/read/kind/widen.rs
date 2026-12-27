use super::package::{attribute, elements, part, relations, rels_of, resolved};
use lazy_regex::{Lazy, Regex, lazy_regex};
use std::collections::{BTreeMap, HashMap};
use std::io::{Cursor, Read, Write};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

const WORKBOOK: &str = "xl/workbook.xml";
const LARGEST_SHEET: u64 = 64 << 20;
static ROW: Lazy<Regex> = lazy_regex!(r#"<((?:\w+:)?)row\b[^>]*?\sr=["'](\d+)["']"#);

fn letters(column: u32) -> String {
    let (before, last) = (column / 26, column % 26);
    let own = char::from(b'A' + u8::try_from(last).unwrap_or(0));
    if before == 0 { own.to_string() } else { format!("{}{own}", letters(before - 1)) }
}

fn reaching(sheet: &str, column: u32) -> Option<String> {
    let numbered = ROW.captures_iter(sheet).filter_map(|row| Some((row.get(2)?.as_str().parse::<u32>().ok()?, row.get(1)?.as_str())));
    let (last, x) = numbered.max_by_key(|(number, _)| *number)?;
    let row = last + 1;
    let blank = format!(r#"<{x}c r="{}{row}" t="inlineStr"><{x}is><{x}t xml:space="preserve"> </{x}t></{x}is></{x}c>"#, letters(column));
    let end = format!("</{x}sheetData>");
    let (rows, rest) = sheet.rsplit_once(&end)?;
    Some(format!(r#"{rows}<{x}row r="{row}" ht="1" customHeight="1">{blank}</{x}row>{end}{rest}"#))
}

pub(crate) fn widened(workbook: &[u8], reach: &BTreeMap<String, u32>) -> Option<Vec<u8>> {
    let mut packed = ZipArchive::new(Cursor::new(workbook)).ok()?;
    let (listed, related) = (part(&mut packed, WORKBOOK)?, part(&mut packed, &rels_of(WORKBOOK))?);
    let paths: HashMap<String, String> = relations(&related).into_iter().map(|(id, _, target)| (id, resolved("xl", &target))).collect();
    let mut columns = HashMap::new();
    for sheet in elements(&listed, "sheet") {
        if let Some(column) = attribute(&sheet, "name").and_then(|name| reach.get(&name)) {
            columns.insert(paths.get(&attribute(&sheet, "r:id")?)?.clone(), *column);
        }
    }
    if columns.len() != reach.len() {
        return None;
    }
    let mut out = ZipWriter::new(Cursor::new(Vec::new()));
    for at in 0..packed.len() {
        let mut file = packed.by_index(at).ok()?;
        let name = file.name().ok()?.into_owned();
        let Some(column) = columns.get(&name) else {
            drop(file);
            out.raw_copy_file(packed.by_index_raw(at).ok()?).ok()?;
            continue;
        };
        if file.size() > LARGEST_SHEET {
            return None;
        }
        let mut sheet = String::new();
        file.read_to_string(&mut sheet).ok()?;
        out.start_file(name, SimpleFileOptions::default()).ok()?;
        out.write_all(reaching(&sheet, *column)?.as_bytes()).ok()?;
    }
    out.finish().ok().map(Cursor::into_inner)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::kind::{listed_sheets, workbook};

    #[test]
    fn a_column_is_named_the_way_a_spreadsheet_names_it() {
        assert_eq!([0, 25, 26, 701, 702, 16_383].map(letters), ["A", "Z", "AA", "ZZ", "AAA", "XFD"]);
    }

    #[test]
    fn a_sheet_reaches_further_and_keeps_what_it_holds() {
        let bytes = workbook(&[("Räume", &[&["Küche", "12"]]), ("Kosten", &[&["Rohbau"]])]);
        let wide = widened(&bytes, &BTreeMap::from([("Kosten".to_owned(), 30)])).unwrap_or_default();
        let mut packed = ZipArchive::new(Cursor::new(wide.as_slice())).ok();
        let mut sheet = |at: usize| packed.as_mut().and_then(|packed| part(packed, &format!("xl/worksheets/sheet{at}.xml"))).unwrap_or_default();
        assert!(sheet(2).contains("Rohbau") && sheet(2).contains(r#"<c r="AE2""#));
        assert!(!sheet(1).contains("customHeight"));
        assert_eq!(listed_sheets(&wide).map(|sheets| sheets.len()), Some(2));
    }

    #[test]
    fn a_row_is_found_in_either_kind_of_quotes_and_under_a_prefix() {
        let wide = reaching("<sheetData><row r='7'></row></sheetData>", 1);
        assert!(wide.is_some_and(|sheet| sheet.contains(r#"<c r="B8""#)));
        let prefixed = reaching(r#"<x:sheetData><x:row r="7"></x:row></x:sheetData>"#, 1);
        assert!(prefixed.is_some_and(|sheet| sheet.contains(r#"<x:c r="B8""#) && sheet.ends_with("</x:row></x:sheetData>")));
    }

    #[test]
    fn a_sheet_that_cannot_be_found_or_has_no_rows_is_not_widened() {
        let bytes = workbook(&[("Leer", &[])]);
        assert_eq!(widened(&bytes, &BTreeMap::from([("Fehlt".to_owned(), 3)])), None);
        assert_eq!(widened(&bytes, &BTreeMap::from([("Leer".to_owned(), 3)])), None);
        assert_eq!(widened(b"no workbook", &BTreeMap::new()), None);
    }
}
