mod clause;
mod header;
mod leaf;
mod section;
mod split;
mod table;

use leaf::Leaf;
use reader::Page;
use serde::{Serialize, Serializer};

pub const PATH_SEPARATOR: &str = " › ";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    Law,
    Office,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Label<'a> {
    pub file_name: &'a str,
    pub doc_class: Option<&'a str>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Content {
    #[default]
    Text,
    Table,
    Drawing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pages {
    pub first: u32,
    pub last: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Heading {
    pub id: String,
    pub title: String,
    pub path: String,
    pub depth: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Caption {
    pub id: String,
    pub title: String,
}

impl Caption {
    pub fn line(&self) -> String {
        if self.title.is_empty() { self.id.clone() } else { format!("{}: {}", self.id, self.title) }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Region {
    pub kind: String,
    pub scale: Option<String>,
    pub data: String,
    pub index: u32,
    pub of: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Drawn {
    pub page: u32,
    pub text: String,
    pub kind: String,
    pub scale: Option<String>,
    pub data: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Place {
    Page { page: u32 },
    OutsideClauses { page: u32 },
    Clause { pages: Pages, heading: Heading },
    Section { pages: Pages, order: u32, part: u32, heading: Option<Heading> },
    CaptionedTable { pages: Pages, caption: Caption, part: u32 },
    Table { page: u32, index: u32, part: Option<u32> },
    Drawing { page: u32, region: Region },
}

impl Place {
    pub fn pages(&self) -> Pages {
        match self {
            Self::Page { page } | Self::OutsideClauses { page } | Self::Table { page, .. } | Self::Drawing { page, .. } => Pages { first: *page, last: *page },
            Self::Clause { pages, .. } | Self::Section { pages, .. } | Self::CaptionedTable { pages, .. } => *pages,
        }
    }

    pub fn page_label(&self) -> String {
        self.pages().first.to_string()
    }

    pub fn content(&self) -> Content {
        match self {
            Self::Page { .. } | Self::OutsideClauses { .. } | Self::Clause { .. } | Self::Section { .. } => Content::Text,
            Self::CaptionedTable { .. } | Self::Table { .. } => Content::Table,
            Self::Drawing { .. } => Content::Drawing,
        }
    }

    fn fields(&self) -> Fields<'_> {
        let mut fields = Fields { page_label: self.page_label(), content_type: self.content(), ..Fields::default() };
        match self {
            Self::Page { .. } => {}
            Self::OutsideClauses { .. } => fields.chunking = Some("page"),
            Self::Clause { pages, heading } => {
                fields.chunking = Some("clause");
                fields.page_end = Some(pages.last.to_string());
                fields.head(heading);
            }
            Self::Section { pages, order, part, heading } => {
                fields.chunking = Some("section");
                fields.page_end = Some(pages.last.to_string());
                fields.section_order = Some(*order);
                fields.section_part = Some(*part);
                if let Some(heading) = heading {
                    fields.head(heading);
                }
            }
            Self::CaptionedTable { pages, caption, part } => {
                fields.chunking = Some("table");
                fields.page_end = Some(pages.last.to_string());
                fields.clause_id = Some(&caption.id);
                fields.clause_title = Some(&caption.title);
                fields.clause_path = Some(caption.line());
                fields.table_part = Some(*part);
            }
            Self::Table { index, part, .. } => {
                fields.table_index = Some(*index);
                fields.table_part = *part;
            }
            Self::Drawing { region, .. } => {
                fields.drawing_type = Some(&region.kind);
                fields.drawing_scale = region.scale.as_deref();
                fields.drawing_data = Some(&region.data);
                fields.segment_index = Some(region.index);
                fields.segment_count = Some(region.of);
            }
        }
        fields
    }
}

#[derive(Debug, Default, Serialize)]
struct Fields<'a> {
    page_label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    page_end: Option<String>,
    content_type: Content,
    #[serde(skip_serializing_if = "Option::is_none")]
    chunking: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    clause_id: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    clause_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    clause_title: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    clause_depth: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    section_order: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    section_part: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    table_part: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    table_index: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    drawing_type: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    drawing_scale: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    drawing_data: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    segment_index: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    segment_count: Option<u32>,
}

impl<'a> Fields<'a> {
    fn head(&mut self, heading: &'a Heading) {
        self.clause_id = Some(&heading.id);
        self.clause_path = Some(heading.path.clone());
        self.clause_title = Some(&heading.title);
        self.clause_depth = Some(heading.depth);
    }
}

impl Serialize for Place {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.fields().serialize(serializer)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Passage {
    pub text: String,
    pub page: u32,
    pub place: Place,
}

impl Passage {
    pub fn embedded(&self, file_name: &str, doc_class: Option<&str>) -> String {
        let header = header::render(&self.place, file_name, doc_class);
        format!("{header}\n\n{}", self.text).trim().to_owned()
    }
}

#[derive(Debug)]
struct Draft {
    text: String,
    place: Place,
}

pub fn cut(pages: &[Page], source: Source) -> Vec<Passage> {
    cut_named(pages, source, Label::default())
}

pub fn cut_named(pages: &[Page], source: Source, label: Label<'_>) -> Vec<Passage> {
    let leaves = leaf::leaves(pages);
    let written: Vec<&Leaf<'_>> = leaves.iter().filter(|leaf| leaf.is_written()).collect();
    let mut drafts = structured(&written, source, label.file_name);
    drafts.extend(leaves.iter().flat_map(table::loose));
    parted(drafts, label)
}

pub fn drawings(drawn: Vec<Drawn>, label: Label<'_>) -> Vec<Passage> {
    let on_page = |page: u32| u32::try_from(drawn.iter().filter(|other| other.page == page).count()).unwrap_or(u32::MAX);
    let mut index_on = std::collections::HashMap::<u32, u32>::new();
    let drafts = drawn.iter().map(|one| {
        let index = index_on.entry(one.page).or_default();
        let region = Region { kind: one.kind.clone(), scale: one.scale.clone(), data: one.data.clone(), index: *index, of: on_page(one.page) };
        *index += 1;
        Draft { text: format!("[DRAWING from page {}]\n\n{}", one.page, one.text), place: Place::Drawing { page: one.page, region } }
    });
    parted(drafts.collect(), label)
}

fn parted(drafts: Vec<Draft>, label: Label<'_>) -> Vec<Passage> {
    let mut passages = Vec::with_capacity(drafts.len());
    for draft in drafts {
        let room = split::LIMIT.saturating_sub(header::tokens(&draft.place, label.file_name, label.doc_class));
        let page = draft.place.pages().first;
        passages.extend(split::parts(&draft.text, room).into_iter().map(|text| Passage { text, page, place: draft.place.clone() }));
    }
    passages
}

fn structured(leaves: &[&Leaf<'_>], source: Source, file_name: &str) -> Vec<Draft> {
    let by_clause = || clause::cut(leaves, file_name);
    let by_section = || if clause::is_guideline(file_name) { None } else { section::cut(leaves) };
    let found = match source {
        Source::Law => by_clause().or_else(by_section),
        Source::Office => by_section().or_else(by_clause),
    };
    found.unwrap_or_else(|| leaves.iter().filter_map(|leaf| whole_page(leaf)).collect())
}

fn whole_page(leaf: &Leaf<'_>) -> Option<Draft> {
    let text = table::page_text(leaf);
    let filled = !text.trim().is_empty();
    filled.then_some(Draft { text, place: Place::Page { page: leaf.number } })
}
