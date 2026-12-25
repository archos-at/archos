use super::package::{Packed, attribute, elements, part, relations, rels_of, resolved};
use quick_xml::Reader;
use quick_xml::events::{BytesRef, Event};
use std::collections::HashMap;
use std::io::Cursor;
use zip::ZipArchive;

const NOTES_RELATION: &str = "/notesSlide";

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

fn is_shown(packed: &mut Packed<'_>, slide: &str) -> bool {
    let show = part(packed, slide).and_then(|xml| attribute(elements(&xml, "sld").first()?, "show"));
    !matches!(show.as_deref(), Some("0" | "false"))
}

pub(crate) fn notes(bytes: &[u8]) -> Vec<(u32, String)> {
    let Ok(mut packed) = ZipArchive::new(Cursor::new(bytes)) else { return Vec::new() };
    let presentation = "ppt/presentation.xml";
    let (Some(listed), Some(related)) = (part(&mut packed, presentation), part(&mut packed, &rels_of(presentation))) else { return Vec::new() };
    let targets: HashMap<String, String> = relations(&related).into_iter().map(|(id, _, target)| (id, resolved("ppt", &target))).collect();
    let slides = elements(&listed, "sldId").into_iter().filter_map(|element| attribute(&element, "r:id")).filter_map(|id| targets.get(&id).cloned());
    let pages: Vec<String> = slides.filter(|slide| is_shown(&mut packed, slide)).collect();
    let mut found = Vec::new();
    for (slide, number) in pages.into_iter().zip(1u32..) {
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

    fn presentation(notes: &[(&str, Option<&str>)], hidden: &[&str]) -> Vec<u8> {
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
        for (at, (name, said)) in (1..).zip(notes) {
            let show = if hidden.contains(name) { r#" show="0""# } else { "" };
            put(&format!("ppt/slides/slide{at}.xml"), format!(r#"<p:sld xmlns:p="p"{show}><p:cSld name="{name}"/></p:sld>"#));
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
        let said = [("eins", Some("Erst die Fassade &amp; das Dach.\nDann der Schnitt.")), ("zwei", None), ("drei", Some("Kosten &#8364; nennen"))];
        let bytes = presentation(&said, &[]);
        assert_eq!(notes(&bytes), vec![(1, "Kosten € nennen".to_owned()), (3, "Erst die Fassade & das Dach.\nDann der Schnitt.".to_owned())]);
    }

    #[test]
    fn a_hidden_slide_has_no_page_so_its_notes_are_left_out_and_the_ones_after_it_keep_their_page() {
        let bytes = presentation(&[("letzte", Some("Danke sagen")), ("verborgen", Some("Nur für uns")), ("erste", Some("Begrüßen"))], &["verborgen"]);
        assert_eq!(notes(&bytes), vec![(1, "Begrüßen".to_owned()), (2, "Danke sagen".to_owned())]);
    }

    #[test]
    fn a_file_that_is_no_presentation_has_no_notes() {
        assert!(notes(b"not a zip").is_empty());
        assert!(notes(&super::super::sheet::tests::workbook(&[("a", &[&["b"]])])).is_empty());
    }
}
