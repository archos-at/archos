mod clause;
mod header;
mod leaf;
mod marks;
mod section;
mod split;
mod table;

use leaf::{Flow, Leaf};
use marks::Legend;
pub use marks::{Changes, Kind, Mark};
use reader::{Page, Tint, Tinted};
use serde::{Serialize, Serializer};
use std::collections::HashSet;
use std::ops::Range;
pub use table::Home;
use table::Stretch;

const PATH_SEPARATOR: &str = " › ";

pub const CUT_VERSION: u16 = 11;

pub const HEADER_SINCE_CUT: u16 = 6;

pub const MAX_PASSAGE_PAGES: u32 = 4;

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
enum Content {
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
    pub ids: Vec<String>,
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
    fn line(&self) -> String {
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
    Table { page: u32, index: u32, part: Option<u32>, home: Option<Home> },
    Drawing { page: u32, region: Region },
}

impl Place {
    fn pages(&self) -> Pages {
        match self {
            Self::Page { page } | Self::OutsideClauses { page } | Self::Table { page, .. } | Self::Drawing { page, .. } => Pages { first: *page, last: *page },
            Self::Clause { pages, .. } | Self::Section { pages, .. } | Self::CaptionedTable { pages, .. } => *pages,
        }
    }

    fn belongs_with(&self, other: &Self) -> bool {
        let Self::Table { home: Some(home), .. } = self else { return false };
        match other {
            Self::Clause { heading, .. } => home.section.is_none() && *heading == home.heading,
            Self::Section { order, .. } => home.section == Some(*order),
            Self::Table { home: Some(above), .. } => above == home,
            _ => false,
        }
    }

    fn page_label(&self) -> String {
        self.pages().first.to_string()
    }

    fn spanning(&self, pages: Pages) -> Self {
        let mut place = self.clone();
        if let Self::Clause { pages: own, .. } | Self::Section { pages: own, .. } | Self::CaptionedTable { pages: own, .. } = &mut place {
            *own = pages;
        }
        place
    }

    fn content(&self) -> Content {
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
            Self::Table { page, index, part, home } => {
                fields.table_index = Some(*index);
                fields.table_part = *part;
                if let Some(home) = home {
                    fields.chunking = Some("table");
                    fields.page_end = Some(page.to_string());
                    fields.section_order = home.section;
                    fields.head(&home.heading);
                }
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
    clause_ids: Option<Vec<String>>,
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
        self.clause_ids = Some(heading.ids.clone()).filter(|ids| ids.len() > 1);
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
    pub changes: Option<Changes>,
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
    starts: Vec<(usize, u32)>,
    tints: Option<Vec<Tint>>,
}

impl Draft {
    fn new(text: String, place: Place) -> Self {
        Self { text, place, starts: Vec::new(), tints: None }
    }

    fn flowing(lead: &str, flow: &Flow, span: Range<usize>, place: Place) -> Self {
        let under = flow.under(lead, span, place.pages().first);
        Self { text: under.text, place, starts: under.starts, tints: Some(under.tints) }
    }

    fn tinted(text: Tinted, place: Place) -> Self {
        Self { text: text.text, place, starts: Vec::new(), tints: Some(text.tints) }
    }

    fn changes(&self, legend: Option<&Legend>, written: &Range<usize>, place: &Place) -> Option<Changes> {
        let (legend, tints) = legend.zip(self.tints.as_deref()).filter(|(legend, _)| legend.reads(place.pages()))?;
        Some(legend.changes(self.text.get(written.clone())?, &reader::tints_within(tints, written, 0)))
    }

    fn flowed(flow: Flow, place: Place) -> Self {
        let whole = flow.whole();
        Self { text: whole.text, place, starts: Vec::new(), tints: Some(whole.tints) }
    }

    fn page_at(&self, at: usize) -> Option<u32> {
        let after = self.starts.partition_point(|(start, _)| *start <= at);
        self.starts.get(after.checked_sub(1)?).map(|(_, page)| *page)
    }

    fn written(&self, span: &Range<usize>) -> Option<Range<usize>> {
        let text = self.text.get(span.clone())?;
        let first = span.start + (text.len() - text.trim_start().len());
        let end = span.start + text.trim_end().len();
        (first < end).then_some(first..end)
    }

    fn pages_of(&self, written: &Range<usize>) -> Option<Pages> {
        let first = self.page_at(written.start)?;
        let last = self.page_at(written.end.saturating_sub(1)).unwrap_or(first).max(first);
        Some(Pages { first, last })
    }

    fn within_page_bound(&self, span: Range<usize>) -> Vec<Range<usize>> {
        let mut cuts = vec![span.start];
        let mut opened = self.page_at(span.start);
        for (start, page) in self.starts.iter().filter(|(start, _)| span.start < *start && *start < span.end) {
            if opened.is_some_and(|first| page.saturating_sub(first) >= MAX_PASSAGE_PAGES) {
                cuts.push(*start);
                opened = Some(*page);
            }
        }
        cuts.push(span.end);
        cuts.windows(2).filter_map(|pair| if let [from, to] = pair { self.written(&(*from..*to)) } else { None }).collect()
    }
}

pub fn cut_named(pages: &[Page], source: Source, label: Label<'_>) -> Vec<Passage> {
    let legend = Legend::of(pages);
    let quiet = legend.as_ref().map(|legend| legend.unpainted_on_its_page(pages));
    let leaves = leaf::leaves(quiet.as_deref().unwrap_or(pages));
    let written: Vec<&Leaf<'_>> = leaves.iter().filter(|leaf| leaf.is_written()).collect();
    let Cut { mut drafts, stretches } = structured(&written, source, label.file_name);
    for found in leaves.iter().flat_map(|leaf| table::loose(leaf, &stretches)) {
        let after_its_clause = drafts.iter().rposition(|draft| found.place.belongs_with(&draft.place)).map_or(drafts.len(), |last| last + 1);
        drafts.insert(after_its_clause, found);
    }
    parted(drafts, label, legend.as_ref())
}

pub fn drawings(drawn: Vec<Drawn>, label: Label<'_>) -> Vec<Passage> {
    let on_page = |page: u32| u32::try_from(drawn.iter().filter(|other| other.page == page).count()).unwrap_or(u32::MAX);
    let mut index_on = std::collections::HashMap::<u32, u32>::new();
    let drafts = drawn.iter().map(|one| {
        let index = index_on.entry(one.page).or_default();
        let region = Region { kind: one.kind.clone(), scale: one.scale.clone(), data: one.data.clone(), index: *index, of: on_page(one.page) };
        *index += 1;
        Draft::new(format!("[DRAWING from page {}]\n\n{}", one.page, one.text), Place::Drawing { page: one.page, region })
    });
    parted(drafts.collect(), label, None)
}

fn parted(drafts: Vec<Draft>, label: Label<'_>, legend: Option<&Legend>) -> Vec<Passage> {
    let mut passages = Vec::with_capacity(drafts.len());
    for draft in drafts {
        let room = split::LIMIT.saturating_sub(header::tokens(&draft.place, label.file_name, label.doc_class));
        for written in split::spans(&draft.text, room).into_iter().flat_map(|span| draft.within_page_bound(span)) {
            let Some(text) = draft.text.get(written.clone()) else { continue };
            let place = draft.pages_of(&written).map_or_else(|| draft.place.clone(), |pages| draft.place.spanning(pages));
            let changes = draft.changes(legend, &written, &place);
            passages.push(Passage { text: text.to_owned(), page: place.pages().first, place, changes });
        }
    }
    passages
}

#[derive(Debug)]
struct Cut {
    drafts: Vec<Draft>,
    stretches: Vec<Stretch>,
}

fn structured(leaves: &[&Leaf<'_>], source: Source, file_name: &str) -> Cut {
    let by_clause = || clause::cut(leaves, file_name);
    let by_section = || if clause::is_guideline(file_name) { None } else { section::cut(leaves) };
    let found = match source {
        Source::Law => by_clause().or_else(by_section),
        Source::Office => by_section().or_else(by_clause),
    };
    found.unwrap_or_else(|| {
        let margins = clause::repeated_margins(leaves, clause::MIN_FURNITURE_PAGES);
        Cut { drafts: leaves.iter().filter_map(|leaf| whole_page(leaf, &margins)).collect(), stretches: Vec::new() }
    })
}

fn whole_page(leaf: &Leaf<'_>, margins: &HashSet<(u32, usize)>) -> Option<Draft> {
    let text = table::page_text(leaf, margins);
    let filled = !text.text.trim().is_empty();
    filled.then_some(Draft::tinted(text, Place::Page { page: leaf.number }))
}
