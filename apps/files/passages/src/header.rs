use super::{Content, Heading, Home, Place, split};

const HEADER_LIMIT: usize = split::LIMIT / 2;
const ALWAYS_KEPT: [&str; 4] = ["file_name", "page_label", "content_type", "doc_class"];

pub(super) fn tokens(place: &Place, file_name: &str, doc_class: Option<&str>) -> usize {
    split::tokens(&render(place, file_name, doc_class))
}

pub(super) fn render(place: &Place, file_name: &str, doc_class: Option<&str>) -> String {
    let mut lines = lines(place, file_name, doc_class);
    loop {
        let header = lines.iter().map(|(key, value)| format!("{key}: {value}")).collect::<Vec<_>>().join("\n");
        if split::tokens(&header) <= HEADER_LIMIT {
            return header;
        }
        let droppable = |kept: bool| lines.iter().enumerate().filter(move |(_, (key, _))| ALWAYS_KEPT.contains(key) == kept);
        let longest = |kept: bool| droppable(kept).rev().max_by_key(|(_, (_, value))| value.chars().count()).map(|(at, _)| at);
        match longest(false).or_else(|| longest(true)) {
            Some(at) => drop(lines.remove(at)),
            None => return header,
        }
    }
}

fn lines(place: &Place, file_name: &str, doc_class: Option<&str>) -> Vec<(&'static str, String)> {
    let content = match place.content() {
        Content::Text => "text",
        Content::Table => "table",
        Content::Drawing => "drawing",
    };
    let name = ("file_name", file_name.to_owned());
    let position = [("page_label", place.page_label()), ("content_type", content.to_owned())];
    let class = ("doc_class", doc_class.unwrap_or("None").to_owned());
    let head = |heading: &Heading, order: [usize; 3]| {
        let fields = [
            ("clause_id", if heading.ids.len() > 1 { heading.ids.join(", ") } else { heading.id.clone() }),
            ("clause_title", heading.title.clone()),
            ("clause_path", heading.path.clone()),
        ];
        order.map(|at| fields.get(at).cloned().unwrap_or_default())
    };
    let mut lines = vec![name];
    match place {
        Place::Section { heading: Some(heading), .. } => {
            lines.extend(head(heading, [0, 1, 2]));
            lines.extend(position);
        }
        Place::Clause { heading, .. } | Place::Table { home: Some(Home { heading, .. }), .. } => {
            lines.extend(position);
            lines.extend(head(heading, [0, 2, 1]));
        }
        Place::CaptionedTable { caption, .. } => {
            lines.extend(position);
            lines.extend([("clause_id", caption.id.clone()), ("clause_title", caption.title.clone()), ("clause_path", caption.line())]);
        }
        Place::Page { .. } | Place::OutsideClauses { .. } | Place::Section { heading: None, .. } | Place::Table { home: None, .. } | Place::Drawing { .. } => {
            lines.extend(position)
        }
    }
    lines.push(class);
    lines
}
