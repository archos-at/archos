use quick_xml::events::{BytesStart, Event};
use quick_xml::{Reader, XmlVersion};
use std::io::{Cursor, Read};
use zip::ZipArchive;

const MOST_PART_BYTES: u64 = 16 * 1024 * 1024;

pub(super) type Packed<'a> = ZipArchive<Cursor<&'a [u8]>>;

pub(super) fn part(packed: &mut Packed<'_>, name: &str) -> Option<String> {
    let mut text = String::new();
    packed.by_name(name).ok()?.take(MOST_PART_BYTES).read_to_string(&mut text).ok()?;
    Some(text)
}

pub(super) fn attribute(element: &BytesStart<'_>, name: &str) -> Option<String> {
    element
        .attributes()
        .flatten()
        .find(|found| found.key.as_ref() == name)
        .and_then(|found| found.normalized_value(XmlVersion::Implicit1_0).ok().map(|value| value.into_owned()))
}

pub(super) fn elements(xml: &str, local: &str) -> Vec<BytesStart<'static>> {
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

pub(super) fn relations(xml: &str) -> Vec<(String, String, String)> {
    let related =
        elements(xml, "Relationship").into_iter().map(|element| (attribute(&element, "Id"), attribute(&element, "Type"), attribute(&element, "Target")));
    related.filter_map(|(id, kind, target)| Some((id?, kind.unwrap_or_default(), target?))).collect()
}

pub(super) fn resolved(folder: &str, target: &str) -> String {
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

pub(super) fn rels_of(path: &str) -> String {
    let (folder, file) = path.rsplit_once('/').unwrap_or(("", path));
    format!("{folder}/_rels/{file}.rels")
}
