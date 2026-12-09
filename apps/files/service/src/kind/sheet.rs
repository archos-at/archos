use super::{Rows, table_pages};
use calamine::{Data, Reader, Sheets, open_workbook_auto_from_rs};
use reader::Page;
use std::io::Cursor;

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

pub fn sheet_pages(bytes: &[u8]) -> Option<Vec<Page>> {
    let mut book: Sheets<Cursor<&[u8]>> = open_workbook_auto_from_rs(Cursor::new(bytes)).ok()?;
    let mut pages = Vec::new();
    let mut next = 1;
    for name in book.sheet_names() {
        let Ok(range) = book.worksheet_range(&name) else { continue };
        let rows: Rows = range.rows().map(|row| row.iter().map(cell).collect()).collect();
        pages.extend(table_pages(Some(&name), &rows, &mut next));
    }
    Some(pages)
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    pub fn workbook(sheets: &[(&str, &[&[&str]])]) -> Vec<u8> {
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
}
