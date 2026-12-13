use quick_xml::events::{BytesRef, BytesStart, Event};
use quick_xml::{Reader, XmlVersion};
use std::collections::HashMap;
use std::io::{Cursor, Read};
use zip::ZipArchive;

const MOST_PART_BYTES: u64 = 16 * 1024 * 1024;
const NOTES_RELATION: &str = "/notesSlide";

type Packed<'a> = ZipArchive<Cursor<&'a [u8]>>;

fn part(packed: &mut Packed<'_>, name: &str) -> Option<String> {
    let mut text = String::new();
    packed.by_name(name).ok()?.take(MOST_PART_BYTES).read_to_string(&mut text).ok()?;
    Some(text)
}

fn attribute(element: &BytesStart<'_>, name: &str) -> Option<String> {
    element
        .attributes()
        .flatten()
        .find(|found| found.key.as_ref() == name)
        .and_then(|found| found.normalized_value(XmlVersion::Implicit1_0).ok().map(|value| value.into_owned()))
}

fn elements(xml: &str, local: &str) -> Vec<BytesStart<'static>> {
    let mut reader = Reader::from_str(xml);
    let mut found = Vec::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(element) | Event::Empty(element)) if element.local_name().as_ref() == local => found.push(element.into_owned()),
            Ok(Event::Eof) | Err(_) => return found,
            Ok(_) => {}
        }
    }
}

fn relations(xml: &str) -> Vec<(String, String, String)> {
    let related =
        elements(xml, "Relationship").into_iter().map(|element| (attribute(&element, "Id"), attribute(&element, "Type"), attribute(&element, "Target")));
    related.filter_map(|(id, kind, target)| Some((id?, kind.unwrap_or_default(), target?))).collect()
}

fn resolved(folder: &str, target: &str) -> String {
    let mut parts: Vec<&str> = if target.starts_with('/') { Vec::new() } else { folder.split('/').filter(|part| !part.is_empty()).collect() };
    for step in target.split('/').filter(|part| !part.is_empty()) {
        match step {
            ".." => {
                parts.pop();
            }
            "." => {}
            step => parts.push(step),
        }
    }
    parts.join("/")
}

fn rels_of(path: &str) -> String {
    let (folder, file) = path.rsplit_once('/').unwrap_or(("", path));
    format!("{folder}/_rels/{file}.rels")
}

fn entity(reference: &BytesRef<'_>) -> Option<char> {
    reference.resolve_char_ref().ok().flatten().or_else(|| match reference.xml10_content().as_ref() {
        "amp" => Some('&'),
        "lt" => Some('<'),
        "gt" => Some('>'),
        "quot" => Some('"'),
        "apos" => Some('\''),
        _ => None,
    })
}

fn spoken(xml: &str) -> String {
    let mut reader = Reader::from_str(xml);
    let (mut said, mut shape, mut body, mut in_text) = (Vec::new(), String::new(), false, false);
    loop {
        match reader.read_event() {
            Ok(Event::Start(element)) if element.local_name().as_ref() == "sp" => (shape, body) = (String::new(), false),
            Ok(Event::Start(element) | Event::Empty(element)) if element.local_name().as_ref() == "ph" => {
                body |= attribute(&element, "type").as_deref() == Some("body");
            }
            Ok(Event::Start(element)) if element.local_name().as_ref() == "t" => in_text = true,
            Ok(Event::End(element)) if element.local_name().as_ref() == "t" => in_text = false,
            Ok(Event::End(element)) if element.local_name().as_ref() == "p" => shape.push('\n'),
            Ok(Event::Empty(element)) if element.local_name().as_ref() == "br" => shape.push('\n'),
            Ok(Event::Text(text)) if in_text => shape.push_str(&text.xml10_content()),
            Ok(Event::GeneralRef(reference)) if in_text => shape.extend(entity(&reference)),
            Ok(Event::End(element)) if element.local_name().as_ref() == "sp" && body => said.push(std::mem::take(&mut shape)),
            Ok(Event::Eof) | Err(_) => break,
            Ok(_) => {}
        }
    }
    said.join("\n").lines().map(str::trim).filter(|line| !line.is_empty()).collect::<Vec<_>>().join("\n")
}

pub(crate) fn notes(bytes: &[u8]) -> Vec<(u32, String)> {
    let Ok(mut packed) = ZipArchive::new(Cursor::new(bytes)) else { return Vec::new() };
    let presentation = "ppt/presentation.xml";
    let (Some(listed), Some(related)) = (part(&mut packed, presentation), part(&mut packed, &rels_of(presentation))) else { return Vec::new() };
    let targets: HashMap<String, String> = relations(&related).into_iter().map(|(id, _, target)| (id, resolved("ppt", &target))).collect();
    let slides = elements(&listed, "sldId").into_iter().filter_map(|element| attribute(&element, "r:id")).filter_map(|id| targets.get(&id).cloned());
    let mut found = Vec::new();
    for (slide, number) in slides.collect::<Vec<_>>().into_iter().zip(1u32..) {
        let Some(related) = part(&mut packed, &rels_of(&slide)) else { continue };
        let folder = slide.rsplit_once('/').map_or("", |(folder, _)| folder).to_owned();
        let Some((_, _, target)) = relations(&related).into_iter().find(|(_, kind, _)| kind.ends_with(NOTES_RELATION)) else { continue };
        let said = part(&mut packed, &resolved(&folder, &target)).map(|xml| spoken(&xml)).unwrap_or_default();
        if !said.is_empty() {
            found.push((number, said));
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    const RELATIONS: &str = r#"xmlns="http://schemas.openxmlformats.org/package/2006/relationships""#;

    fn presentation(notes: &[(&str, Option<&str>)]) -> Vec<u8> {
        let mut packed = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let mut put = |name: &str, text: String| {
            packed.start_file(name, SimpleFileOptions::default()).ok();
            packed.write_all(text.as_bytes()).ok();
        };
        let order: String = (1..=notes.len()).rev().map(|at| format!(r#"<p:sldId id="{}" r:id="rId{at}"/>"#, 255 + at)).collect();
        put("ppt/presentation.xml", format!(r#"<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst>{order}</p:sldIdLst></p:presentation>"#));
        let slides: String =
            (1..=notes.len()).map(|at| format!(r#"<Relationship Id="rId{at}" Type="http://x/slide" Target="slides/slide{at}.xml"/>"#)).collect();
        put("ppt/_rels/presentation.xml.rels", format!("<Relationships {RELATIONS}>{slides}</Relationships>"));
        for (at, (_, said)) in (1..).zip(notes) {
            let Some(said) = said else { continue };
            put(
                &format!("ppt/slides/_rels/slide{at}.xml.rels"),
                format!(
                    r#"<Relationships {RELATIONS}><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide{}.xml"/></Relationships>"#,
                    10 + at
                ),
            );
            let paragraphs: String = said.split('\n').map(|line| format!("<a:p><a:r><a:t>{line}</a:t></a:r></a:p>")).collect();
            put(
                &format!("ppt/notesSlides/notesSlide{}.xml", 10 + at),
                format!(
                    r#"<p:notes xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody>{paragraphs}</p:txBody></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>{at}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>"#
                ),
            );
        }
        packed.finish().map(Cursor::into_inner).unwrap_or_default()
    }

    #[test]
    fn the_notes_of_each_slide_are_read_in_the_order_the_slides_are_shown() {
        let bytes =
            presentation(&[("eins", Some("Erst die Fassade &amp; das Dach.\nDann der Schnitt.")), ("zwei", None), ("drei", Some("Kosten &#8364; nennen"))]);
        assert_eq!(notes(&bytes), vec![(1, "Kosten € nennen".to_owned()), (3, "Erst die Fassade & das Dach.\nDann der Schnitt.".to_owned())]);
    }

    #[test]
    fn a_file_that_is_no_presentation_has_no_notes() {
        assert!(notes(b"not a zip").is_empty());
        assert!(notes(&super::super::sheet::tests::workbook(&[("a", &[&["b"]])])).is_empty());
    }
}
