use super::{Rows, table_pages};
use calamine::{Data, DataRef, DataType, Dimensions, Reader, SheetType, SheetVisible, Sheets, open_workbook_auto_from_rs};
use reader::Page;
use std::borrow::Cow;
use std::collections::BTreeMap;
use std::io::Cursor;
use zip::result::ZipResult;
use zip::{ZipArchive, ZipWriter};

const MOST_TEXT_COPIED: usize = 4 << 20;
const UNPACKED_AT_MOST: u64 = 128 << 20;

fn cell(data: &Data) -> Option<String> {
    let text = match data {
        Data::DateTime(moment) if moment.is_datetime() => {
            let (year, month, day, hour, minute, _, _) = moment.to_ymd_hms_milli();
            let date = format!("{year:04}-{month:02}-{day:02}");
            if (hour, minute) == (0, 0) { date } else { format!("{date} {hour:02}:{minute:02}") }
        }
        Data::Float(value) if value.fract() == 0.0 && value.abs() < 1e15 => format!("{value:.0}"),
        other => other.to_string(),
    };
    Some(text.trim().to_owned()).filter(|text| !text.is_empty())
}

type Packed<'a> = ZipArchive<Cursor<&'a [u8]>>;

fn unpacks_within(packed: &mut Packed<'_>, most: u64) -> bool {
    let unpacked = (0..packed.len()).try_fold(0_u64, |total, at| total.checked_add(packed.by_index_raw(at).ok()?.size()));
    unpacked.is_some_and(|unpacked| unpacked <= most)
}

fn with_local_headers_from_directory(packed: &mut Packed<'_>) -> ZipResult<Vec<u8>> {
    let mut repacked = ZipWriter::new(Cursor::new(Vec::new()));
    for at in 0..packed.len() {
        repacked.raw_copy_file(packed.by_index_raw(at)?)?;
    }
    repacked.finish().map(Cursor::into_inner)
}

fn openable(bytes: &[u8]) -> Option<Cow<'_, [u8]>> {
    let Ok(mut packed) = ZipArchive::new(Cursor::new(bytes)) else { return Some(Cow::Borrowed(bytes)) };
    if !unpacks_within(&mut packed, UNPACKED_AT_MOST) {
        return None;
    }
    Some(with_local_headers_from_directory(&mut packed).map_or(Cow::Borrowed(bytes), Cow::Owned))
}

pub(crate) fn sheet_pages(bytes: &[u8]) -> Option<Vec<Page>> {
    let workbook = openable(bytes)?;
    let mut book: Sheets<Cursor<&[u8]>> = open_workbook_auto_from_rs(Cursor::new(workbook.as_ref())).ok()?;
    let mut pages = Vec::new();
    let mut next = 1;
    for name in book.sheet_names() {
        let Ok(range) = book.worksheet_range(&name) else { continue };
        let rows: Rows = range.rows().map(|row| row.iter().map(cell).collect()).collect();
        pages.extend(table_pages(Some(&name), &rows, &mut next));
    }
    Some(pages)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RowEnd {
    pub(crate) column: u32,
    pub(crate) merged_to: Option<u32>,
    pub(crate) text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ListedSheet {
    pub(crate) name: String,
    pub(crate) shown: bool,
    pub(crate) grid: bool,
    pub(crate) filled: usize,
    pub(crate) row_ends: Vec<RowEnd>,
}

#[derive(Default)]
struct Cells {
    filled: usize,
    copied: usize,
    last: BTreeMap<u32, (u32, Option<String>)>,
}

impl Cells {
    fn hold(&mut self, (row, column): (u32, u32), text: Option<&str>) {
        self.filled += 1;
        if self.last.get(&row).is_none_or(|(last, _)| *last <= column) {
            self.copied += text.map_or(0, str::len);
            let affordable = text.filter(|_| self.copied <= MOST_TEXT_COPIED);
            self.last.insert(row, (column, affordable.map(str::to_owned)));
        }
    }

    fn row_ends(self, merged: &[Dimensions]) -> Vec<RowEnd> {
        let merged_to = |at| merged.iter().find(|area| area.start == at).map(|area| area.end.1);
        let texts = self.last.into_iter().filter_map(|(row, (column, text))| Some((row, column, text?)));
        texts.map(|(row, column, text)| RowEnd { column, merged_to: merged_to((row, column)), text }).collect()
    }
}

fn cells_of(book: &mut Sheets<Cursor<&[u8]>>, sheet: &str) -> Option<(usize, Vec<RowEnd>)> {
    let mut held = Cells::default();
    let Sheets::Xlsx(book) = book else {
        let range = book.worksheet_range(sheet).ok()?;
        let (top, left) = range.start().unwrap_or_default();
        for (row, column, value) in range.used_cells() {
            held.hold((top + u32::try_from(row).ok()?, left + u32::try_from(column).ok()?), value.get_string());
        }
        return Some((held.filled, held.row_ends(&[])));
    };
    let mut cells = book.worksheet_cells_reader(sheet).ok()?;
    while let Some(cell) = cells.next_cell().ok()? {
        match cell.get_value() {
            DataRef::Empty => {}
            DataRef::String(text) => held.hold(cell.get_position(), Some(text)),
            DataRef::SharedString(text) => held.hold(cell.get_position(), Some(text)),
            _ => held.hold(cell.get_position(), None),
        }
    }
    drop(cells);
    let merged = book.merge_cells_by_sheet_name(sheet).ok()?;
    Some((held.filled, held.row_ends(&merged)))
}

pub(crate) fn listed_sheets(bytes: &[u8]) -> Option<Vec<ListedSheet>> {
    let workbook = openable(bytes)?;
    let mut book: Sheets<Cursor<&[u8]>> = open_workbook_auto_from_rs(Cursor::new(workbook.as_ref())).ok()?;
    let sheets = book.sheets_metadata().to_vec();
    let listed = sheets.into_iter().map(|sheet| {
        let grid = sheet.typ == SheetType::WorkSheet;
        let (filled, row_ends) = if grid { cells_of(&mut book, &sheet.name)? } else { (0, Vec::new()) };
        Some(ListedSheet { shown: sheet.visible == SheetVisible::Visible, grid, filled, row_ends, name: sheet.name })
    });
    listed.collect()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::Write;
    use zip::ZipReadOptions;
    use zip::write::SimpleFileOptions;

    pub(crate) fn workbook(sheets: &[(&str, &[&[&str]])]) -> Vec<u8> {
        let mut packed = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let mut put = |name: &str, text: String| {
            packed.start_file(name, SimpleFileOptions::default()).ok();
            packed.write_all(text.as_bytes()).ok();
        };
        let numbers = 1..=sheets.len();
        let overrides: String = numbers.clone().map(|at| format!(r#"<Override PartName="/xl/worksheets/sheet{at}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>"#)).collect();
        put(
            "[Content_Types].xml",
            format!(
                r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>{overrides}</Types>"#
            ),
        );
        put("_rels/.rels", r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#.to_owned());
        let listed: String =
            sheets.iter().zip(numbers.clone()).map(|((name, _), at)| format!(r#"<sheet name="{name}" sheetId="{at}" r:id="rId{at}"/>"#)).collect();
        put(
            "xl/workbook.xml",
            format!(
                r#"<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>{listed}</sheets></workbook>"#
            ),
        );
        let related: String = numbers.clone().map(|at| format!(r#"<Relationship Id="rId{at}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{at}.xml"/>"#)).collect();
        put(
            "xl/_rels/workbook.xml.rels",
            format!(
                r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{related}</Relationships>"#
            ),
        );
        for ((_, rows), at) in sheets.iter().zip(numbers) {
            let column = |index: usize| char::from(b'A' + u8::try_from(index).unwrap_or(0));
            let written: String = rows
                .iter()
                .enumerate()
                .map(|(row, cells)| {
                    let cells: String = cells
                        .iter()
                        .enumerate()
                        .map(|(index, value)| match value.parse::<f64>() {
                            Ok(number) => format!(r#"<c r="{}{}"><v>{number}</v></c>"#, column(index), row + 1),
                            Err(_) => format!(r#"<c r="{}{}" t="inlineStr"><is><t>{value}</t></is></c>"#, column(index), row + 1),
                        })
                        .collect();
                    format!(r#"<row r="{}">{cells}</row>"#, row + 1)
                })
                .collect();
            put(
                &format!("xl/worksheets/sheet{at}.xml"),
                format!(
                    r#"<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{written}</sheetData></worksheet>"#
                ),
            );
        }
        packed.finish().map(Cursor::into_inner).unwrap_or_default()
    }

    #[test]
    fn every_sheet_is_read_from_its_cells_one_after_the_other() {
        let bytes = workbook(&[
            ("Kosten", &[&["Gewerk", "Betrag"], &["Rohbau", "125000"], &["Dach", "18250.5"]]),
            ("Leer", &[]),
            ("Termine", &[&["Meilenstein"], &["Baubeginn"]]),
        ]);
        let pages = sheet_pages(&bytes).unwrap_or_default();
        let texts: Vec<String> = pages.iter().map(Page::text).collect();
        assert_eq!(
            texts,
            vec![
                "Kosten\n\n| Gewerk | Betrag |\n| --- | --- |\n| Rohbau | 125000 |\n| Dach | 18250.5 |".to_owned(),
                "Termine\n\n| Meilenstein |\n| --- |\n| Baubeginn |".to_owned(),
            ]
        );
        assert_eq!(pages.iter().map(|page| page.number).collect::<Vec<_>>(), vec![1, 2]);
        assert!(sheet_pages(b"PK\x03\x04 broken").is_none());
    }

    #[test]
    fn a_workbook_lists_its_sheets_with_their_filled_cells_and_whether_they_are_shown() {
        let bytes = workbook(&[("Kosten", &[&["Gewerk"], &["Rohbau"]]), ("Leer", &[]), (r#"Notizen" state="veryHidden"#, &[&["intern"]])]);
        let ends = |texts: &[&str]| texts.iter().map(|text| RowEnd { column: 0, merged_to: None, text: (*text).to_owned() }).collect::<Vec<_>>();
        let sheet = |name: &str, shown, texts: &[&str]| ListedSheet { name: name.to_owned(), shown, grid: true, filled: texts.len(), row_ends: ends(texts) };
        assert_eq!(
            listed_sheets(&bytes),
            Some(vec![sheet("Kosten", true, &["Gewerk", "Rohbau"]), sheet("Leer", true, &[]), sheet("Notizen", false, &["intern"])])
        );
        assert_eq!(listed_sheets(b"PK\x03\x04 broken"), None);
    }

    #[test]
    fn a_sheet_copies_only_so_much_text() {
        let mut held = Cells::default();
        let text = "x".repeat(MOST_TEXT_COPIED / 2);
        (0..5).for_each(|row| held.hold((row, 0), Some(&text)));
        assert_eq!((held.filled, held.row_ends(&[]).len()), (5, 2));
    }

    #[test]
    fn a_workbook_that_would_unpack_past_the_cap_is_not_opened() -> ZipResult<()> {
        let bytes = workbook(&[("Kosten", &[&["Gewerk", "Betrag"], &["Rohbau", "125000"]])]);
        let mut packed = ZipArchive::new(Cursor::new(bytes.as_slice()))?;
        let unpacked = (0..packed.len()).map(|at| packed.by_index_raw(at).map(|file| file.size())).sum::<ZipResult<u64>>()?;
        assert!(unpacks_within(&mut packed, unpacked));
        assert!(!unpacks_within(&mut packed, unpacked - 1));
        let old_xls: &[u8] = b"\xD0\xCF\x11\xE0 an old xls is no zip";
        assert_eq!(openable(old_xls).as_deref(), Some(old_xls));
        Ok(())
    }

    #[test]
    fn a_part_whose_local_header_keeps_another_modified_time_than_the_directory_is_read() -> ZipResult<()> {
        let mut bytes = workbook(&[("Raumbuch", &[&["Raum", "Fläche"], &["Büro", "24"]])]);
        let local_header = ZipArchive::new(Cursor::new(bytes.as_slice()))?.by_name("xl/workbook.xml")?.header_start();
        let modified = usize::try_from(local_header).unwrap_or_default() + 10;
        if let Some(time_and_date) = bytes.get_mut(modified..modified + 4) {
            time_and_date.copy_from_slice(&[0x6e, 0x5e, 0x1c, 0x5d]);
        }
        let strict = ZipReadOptions::new().enforce_header_consistency(true);
        assert!(ZipArchive::new(Cursor::new(bytes.as_slice()))?.by_name_with_options("xl/workbook.xml", strict).is_err());
        let texts: Vec<String> = sheet_pages(&bytes).unwrap_or_default().iter().map(Page::text).collect();
        assert_eq!(texts, vec!["Raumbuch\n\n| Raum | Fläche |\n| --- | --- |\n| Büro | 24 |".to_owned()]);
        Ok(())
    }

    #[test]
    fn a_zip_bomb_dressed_as_a_workbook_is_refused_before_it_is_unpacked() {
        let mut packed = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let squeezed = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).large_file(true);
        packed.start_file("xl/worksheets/sheet1.xml", squeezed).ok();
        let zeros = vec![0_u8; 1 << 20];
        for _ in 0..=(UNPACKED_AT_MOST >> 20) {
            packed.write_all(&zeros).ok();
        }
        let bomb = packed.finish().map(Cursor::into_inner).unwrap_or_default();
        assert!(bomb.len() < 1 << 20, "{} bytes packed", bomb.len());
        assert!(openable(&bomb).is_none());
        assert!(sheet_pages(&bomb).is_none());
    }
}
