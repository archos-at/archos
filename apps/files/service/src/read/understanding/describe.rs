use crate::outside::provider::{Endpoint, Provider, Step};
use crate::read::understanding::model::{Ask, Asked, Part};
use crate::read::understanding::title_block::{Frame, TitleBlock};
use reader::{Block, Page};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use utoipa::ToSchema;

pub(crate) const VERSION: u32 = 0;
pub(crate) const DRAWING_DATA_VERSION: u32 = 6;
const MOST_TOKENS: u32 = 1500;
const MOST_ANNOTATIONS: usize = 60;
const MOST_REGIONS: usize = 12;

const INSTRUCTIONS: &str = "\
You look at ONE page of a document from an architect's project: a drawing sheet, a photograph, a chart or a page with pictures. \
People will search for this page with words, so say what it shows. Write every text value in the language of the page. Invent nothing; \
ignore watermarks and software licence notes.

- words: three to six sentences for search. Name what is depicted, the building and its parts, the rooms, uses, materials and labels that matter, \
and what a chart or photograph says. Do not list every dimension.
- regions: one entry per distinct depiction on the page (two floor plans side by side are two entries), at most 12. \
kind from the given list; title and scale as printed for THIS depiction, else null; box is where it lies on the page as shares of width and height from the top left.
- quantities: per region at most 8 figures that characterise the building or part and that the page states or shows, each with what it is about: \
areas, heights, levels, counts, shares. read_from says whether it is written (text), read off the depiction (visual) or concluded (inferred).
- annotations and title_block: follow the note that comes with the image.";

const LETTERED: &str = "The page's lettering is already known from its own text. Leave annotations empty in every region and title_block null.";
const UNLETTERED: &str = "The page has no text of its own. In annotations give the labels and dimension strings of each region verbatim, at most 30 per region. \
In title_block give what the title block (Plankopf, Schriftfeld) prints, read only from the title block itself, every value null when not printed or not legible; \
title_block null when the page has none.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum RegionKind {
    FloorPlan,
    Section,
    Elevation,
    Detail,
    SitePlan,
    Perspective,
    Axonometric,
    Photo,
    Diagram,
    Table,
    Legend,
    Map,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ReadFrom {
    Text,
    Visual,
    Inferred,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub(crate) struct Quantity {
    #[schemars(description = "what the figure is about")]
    pub(crate) object: String,
    #[schemars(description = "which property of it, e.g. area, height, share")]
    pub(crate) property: String,
    pub(crate) value: String,
    pub(crate) unit: Option<String>,
    pub(crate) read_from: ReadFrom,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub(crate) struct Region {
    pub(crate) kind: RegionKind,
    pub(crate) title: Option<String>,
    pub(crate) scale: Option<String>,
    #[serde(rename = "box")]
    pub(crate) frame: Frame,
    pub(crate) quantities: Vec<Quantity>,
    pub(crate) annotations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub(crate) struct Depiction {
    pub(crate) words: String,
    pub(crate) regions: Vec<Region>,
    pub(crate) title_block: Option<TitleBlock>,
}

impl Depiction {
    fn settled_on(mut self, page: &Page, lettered: bool) -> Self {
        self.regions.truncate(MOST_REGIONS);
        for region in &mut self.regions {
            if lettered {
                region.annotations = lettering_within(page, region.frame);
            }
            region.annotations.truncate(MOST_ANNOTATIONS);
        }
        if lettered {
            self.title_block = None;
        }
        self
    }

    pub(crate) fn passages(&self) -> Vec<DrawingPassage> {
        let whole = Region {
            kind: RegionKind::Other,
            title: None,
            scale: None,
            frame: Frame { left: 0.0, top: 0.0, right: 1.0, bottom: 1.0 },
            quantities: Vec::new(),
            annotations: Vec::new(),
        };
        let regions = if self.regions.is_empty() { std::slice::from_ref(&whole) } else { self.regions.as_slice() };
        regions.iter().map(|region| self.passage(region)).collect()
    }

    fn passage(&self, region: &Region) -> DrawingPassage {
        let kind = serde_json::to_value(region.kind).ok().and_then(|kind| kind.as_str().map(str::to_owned)).unwrap_or_default();
        let figures = region
            .quantities
            .iter()
            .map(|figure| format!("{} {}: {} {}", figure.object, figure.property, figure.value, figure.unit.as_deref().unwrap_or_default()).trim().to_owned());
        let heading = [Some(kind.replace('_', " ")), region.title.clone(), region.scale.clone()].into_iter().flatten().collect::<Vec<_>>().join(" · ");
        let lines = [heading, self.words.clone(), figures.collect::<Vec<_>>().join("; "), region.annotations.join(" | ")];
        let quantities: Vec<Value> = region
            .quantities
            .iter()
            .map(|figure| json!({ "object": figure.object, "property": figure.property, "value": figure.value, "unit": figure.unit, "source": figure.read_from, "confidence": "unknown" }))
            .collect();
        let frame = region.frame;
        let segment = json!({
            "domain": "architecture", "segment_type": kind, "title": region.title, "scale": region.scale, "summary": self.words,
            "quantities": quantities, "annotations": region.annotations, "bbox": [frame.left, frame.top, frame.right, frame.bottom],
        });
        DrawingPassage {
            text: lines.into_iter().filter(|line| !line.is_empty()).collect::<Vec<_>>().join("\n"),
            drawing_type: kind,
            drawing_scale: region.scale.clone(),
            drawing_data: json!({ "schema_version": DRAWING_DATA_VERSION, "segment": segment, "document": { "summary": self.words, "title_block": self.title_block } }),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct DrawingPassage {
    pub(crate) text: String,
    pub(crate) drawing_type: String,
    pub(crate) drawing_scale: Option<String>,
    pub(crate) drawing_data: Value,
}

fn lettering_within(page: &Page, frame: Frame) -> Vec<String> {
    let lines = page.blocks.iter().flat_map(|block| match block {
        Block::Text(text) => text.lines.iter().filter(|line| frame.holds(line.bounds, page)).map(|line| line.text.clone()).collect::<Vec<_>>(),
        Block::Table(_) => Vec::new(),
    });
    lines.filter(|line| !line.trim().is_empty()).take(MOST_ANNOTATIONS).collect()
}

pub(crate) async fn describe(asker: &Provider, endpoint: &Endpoint, page: &Page, lettered: bool, picture: Vec<u8>) -> Asked<Depiction> {
    let note = if lettered { LETTERED } else { UNLETTERED };
    let ask = Ask {
        step: Step::Describe,
        endpoint,
        instructions: INSTRUCTIONS,
        parts: vec![Part::Text(note.to_owned()), Part::Jpeg(picture)],
        max_tokens: MOST_TOKENS,
    };
    asker.answer::<Depiction>(ask, "depiction").await.then(|seen| Ok(seen.settled_on(page, lettered)))
}

#[cfg(test)]
mod understand_describe {
    use super::*;
    use crate::read::understanding::model::shape_of;
    use crate::read::understanding::transcribe::{READ_JPEG_QUALITY, READ_LONG_SIDE};
    use crate::read::understanding::{RAISE_THE_VERSION, pinned};
    use reader::{Ink, Line, Rect, TextBlock};

    fn sheet() -> Page {
        let line = |text: &str, x0: f32, y0: f32| Line {
            text: text.to_owned(),
            bounds: Rect { x0, y0, x1: x0 + 40.0, y1: y0 + 10.0 },
            size: 10.0,
            bold: false,
            tints: Vec::new(),
        };
        let lines = vec![line("Gruppenraum 1", 100.0, 100.0), line("48,20 m²", 100.0, 115.0), line("Ansicht Süd", 700.0, 100.0)];
        Page {
            number: 1,
            width: 1000.0,
            height: 500.0,
            blocks: vec![Block::Text(TextBlock { bounds: Rect { x0: 0.0, y0: 0.0, x1: 1000.0, y1: 500.0 }, turn: 0, lines })],
            ink: Ink::default(),
        }
    }

    fn seen() -> Depiction {
        let plan = Region {
            kind: RegionKind::FloorPlan,
            title: Some("Grundriss EG".to_owned()),
            scale: Some("1:100".to_owned()),
            frame: Frame { left: 0.0, top: 0.0, right: 0.5, bottom: 1.0 },
            quantities: vec![Quantity {
                object: "Gruppenraum 1".to_owned(),
                property: "Fläche".to_owned(),
                value: "48,20".to_owned(),
                unit: Some("m²".to_owned()),
                read_from: ReadFrom::Text,
            }],
            annotations: vec!["vom Modell erfunden".to_owned()],
        };
        Depiction { words: "Grundriss des Erdgeschosses eines Horts.".to_owned(), regions: vec![plan], title_block: Some(TitleBlock::default()) }
    }

    #[test]
    fn a_lettered_page_takes_its_annotations_from_its_own_text_inside_the_region() {
        let settled = seen().settled_on(&sheet(), true);
        assert_eq!(settled.regions.first().map(|region| region.annotations.clone()), Some(vec!["Gruppenraum 1".to_owned(), "48,20 m²".to_owned()]));
        assert_eq!(settled.title_block, None);
    }

    #[test]
    fn a_region_becomes_a_passage_whose_payload_keeps_the_keys_that_have_a_reader() {
        let passage = seen().settled_on(&sheet(), true).passages().into_iter().next();
        let data = passage.as_ref().map(|passage| passage.drawing_data.clone()).unwrap_or_default();
        assert_eq!(passage.as_ref().map(|passage| (passage.drawing_type.as_str(), passage.drawing_scale.as_deref())), Some(("floor_plan", Some("1:100"))));
        assert_eq!(data.pointer("/segment/bbox"), Some(&json!([0.0, 0.0, 0.5, 1.0])));
        assert_eq!(data.pointer("/segment/title"), Some(&json!("Grundriss EG")));
        assert_eq!(data.pointer("/segment/quantities/0/source"), Some(&json!("text")));
        assert_eq!(data.pointer("/segment/annotations/1"), Some(&json!("48,20 m²")));
        assert!(passage.is_some_and(|passage| passage.text.contains("Hort") && passage.text.contains("Gruppenraum 1 Fläche: 48,20 m²")));
    }

    #[test]
    fn the_prompt_and_the_shape_it_asks_for_are_pinned_with_the_version_a_read_again_compares() {
        let shape = shape_of::<Depiction>().to_string();
        let kept = format!("{READ_LONG_SIDE} {READ_JPEG_QUALITY} {MOST_REGIONS} {MOST_ANNOTATIONS}");
        assert_eq!(
            pinned(VERSION, &[INSTRUCTIONS, LETTERED, UNLETTERED, shape.as_str(), kept.as_str()]),
            (0, "b07ed7bb995997b340e5c75aae613f1469052d22f02d2dcf9f263b9d10e8b506".to_owned()),
            "{RAISE_THE_VERSION}"
        );
    }
}
