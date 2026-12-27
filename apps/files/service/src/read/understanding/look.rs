use crate::outside::provider::{Endpoint, Provider, Step};
use crate::read::understanding::model::{Asked, Decided, Part, choice, yes_or_no};
use crate::read::understanding::title_block::{names_a_drawing, storey_named};
use reader::{Block, Ink, Page};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use utoipa::ToSchema;

pub(crate) const VERSION: u32 = 1;
pub(crate) const NEEDS_LOOKING_FROM: f64 = 0.8;
pub(crate) const LOOK_LONG_SIDE: u32 = 1024;
pub(crate) const LOOK_JPEG_QUALITY: u8 = 80;
const KIND_FROM: f64 = 0.6;
const VIEW_FROM: f64 = 0.6;
const STOREY_FROM: f64 = 0.8;
const PICTURE_KINDS: [PageKind; 2] = [PageKind::Drawing, PageKind::Photo];
const USABLE_TEXT_CHARS: usize = 200;
const JUDGEABLE_CHARS: usize = 40;
const LINEWORK_SEGMENTS: u32 = 1500;
const FEWEST_PIXELS_TO_TRANSCRIBE: u32 = 1000;
const MOST_UNMAPPED: f32 = 0.1;
const MOST_REPLACED: f32 = 0.02;
const FEWEST_VOWELS: f32 = 0.22;
const LETTERS_TO_JUDGE_VOWELS: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum PageKind {
    Drawing,
    Text,
    Table,
    Photo,
    Form,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum View {
    FloorPlan,
    Section,
    Elevation,
    SitePlan,
    Detail,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Storey {
    Basement,
    LowerGround,
    Ground,
    #[serde(rename = "upper_1")]
    Upper1,
    #[serde(rename = "upper_2")]
    Upper2,
    #[serde(rename = "upper_3")]
    Upper3,
    #[serde(rename = "upper_4")]
    Upper4,
    #[serde(rename = "upper_5")]
    Upper5,
    Attic,
}

impl Storey {
    pub(crate) fn upper(number: u8) -> Option<Self> {
        [Self::Upper1, Self::Upper2, Self::Upper3, Self::Upper4, Self::Upper5].get(usize::from(number).checked_sub(1)?).copied()
    }

    pub(crate) fn abbreviated(word: &str) -> Option<Self> {
        match word.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase().replace('ß', "ss").as_str() {
            "eg" | "erdgeschoss" => Some(Self::Ground),
            "kg" | "kellergeschoss" => Some(Self::Basement),
            "ug" | "untergeschoss" | "tiefparterre" | "souterrain" => Some(Self::LowerGround),
            "og" | "obergeschoss" => Some(Self::Upper1),
            "dg" | "dachgeschoss" => Some(Self::Attic),
            "hochparterre" | "parterre" | "ground floor" => Some(Self::Ground),
            "basement" => Some(Self::Basement),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum SettledBy {
    Rule,
    Model,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = PageReading)]
pub(crate) enum Reading {
    None,
    Transcribe,
    Describe,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
pub(crate) struct PageLook {
    pub(crate) kind: Option<PageKind>,
    pub(crate) view: Option<View>,
    pub(crate) storey: Option<Storey>,
    pub(crate) needs_looking: f64,
    pub(crate) settled_by: SettledBy,
    pub(crate) reading: Reading,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct OwnText {
    pub(crate) chars: usize,
    pub(crate) in_tables: usize,
    pub(crate) garbled: bool,
}

impl OwnText {
    pub(crate) fn of(page: &Page) -> Self {
        let (mut chars, mut in_tables, mut letters, mut vowels, mut replaced) = (0, 0, 0, 0, 0);
        let mut count = |text: &str, tabular: bool| {
            for character in text.chars().filter(|character| !character.is_whitespace()) {
                chars += 1;
                in_tables += usize::from(tabular);
                letters += usize::from(character.is_alphabetic());
                vowels += usize::from("aeiouyäöüAEIOUYÄÖÜ".contains(character));
                replaced += usize::from(character == char::REPLACEMENT_CHARACTER);
            }
        };
        for block in &page.blocks {
            match block {
                Block::Text(text) => text.lines.iter().for_each(|line| count(&line.text, false)),
                Block::Table(table) => table.rows.iter().flatten().flatten().for_each(|cell| count(cell, true)),
            }
        }
        let share = |part: usize, whole: usize| part as f32 / whole.max(1) as f32;
        let unmapped = page.ink.unmapped_glyphs as f32 / page.ink.glyphs.max(1) as f32;
        let wrong_letters = letters >= LETTERS_TO_JUDGE_VOWELS && share(vowels, letters) < FEWEST_VOWELS;
        let garbled = unmapped > MOST_UNMAPPED || (chars >= JUDGEABLE_CHARS && (share(replaced, chars) > MOST_REPLACED || wrong_letters));
        Self { chars, in_tables, garbled }
    }

    pub(crate) fn usable(&self) -> bool {
        self.chars >= USABLE_TEXT_CHARS && !self.garbled
    }
}

fn sparse_drawing(page: &Page) -> bool {
    page.ink.segments > 0 && names_a_drawing(page)
}

fn lettering_read(text: OwnText, ink: &Ink) -> Reading {
    let lettered_only_in_pictures = !text.usable() && ink.pictures > 0;
    match (text.garbled, lettered_only_in_pictures) {
        (true, _) => Reading::Transcribe,
        (false, true) if ink.largest_picture_long_side >= FEWEST_PIXELS_TO_TRANSCRIBE => Reading::Transcribe,
        (false, true) => Reading::Describe,
        (false, false) => Reading::None,
    }
}

pub(crate) fn settled_by_rule(page: &Page) -> Option<PageLook> {
    let text = OwnText::of(page);
    let nothing_drawn = page.ink.pictures == 0 && page.ink.segments < LINEWORK_SEGMENTS;
    (nothing_drawn && !text.garbled && !sparse_drawing(page)).then(|| PageLook {
        kind: Some(if text.in_tables * 2 > text.chars { PageKind::Table } else { PageKind::Text }),
        view: None,
        storey: None,
        needs_looking: 0.0,
        settled_by: SettledBy::Rule,
        reading: Reading::None,
    })
}

pub(crate) fn routed_by_rule(page: &Page) -> PageLook {
    let drawing = page.ink.segments >= LINEWORK_SEGMENTS || sparse_drawing(page);
    PageLook {
        kind: drawing.then_some(PageKind::Drawing),
        view: None,
        storey: None,
        needs_looking: if drawing { 1.0 } else { 0.0 },
        settled_by: SettledBy::Rule,
        reading: if drawing { Reading::Describe } else { lettering_read(OwnText::of(page), &page.ink) },
    }
}

pub(crate) fn questions() -> Value {
    json!({
        "kind": choice("What kind of page of an architect's project document is this image?", &[
            ("drawing", "A technical drawing: floor plan, section, elevation, site plan or detail"),
            ("text", "A page of running text: a letter, a specification, a report"),
            ("table", "A page that is mostly a table or schedule"),
            ("photo", "A photograph of a building or site"),
            ("form", "A filled-in form"),
        ]),
        "view": choice("Which kind of architectural view is the main drawing on this sheet?", &[
            ("floor_plan", "Floor plan (Grundriss)"),
            ("section", "Section (Schnitt)"),
            ("elevation", "Elevation (Ansicht)"),
            ("site_plan", "Site plan (Lageplan)"),
            ("detail", "Detail"),
            ("none", "No drawing"),
        ]),
        "storey": choice("Which storey does the floor plan on this sheet show, as its title names it?", &[
            ("basement", "Cellar (KG, Kellergeschoss)"),
            ("lower_ground", "Lower floor below ground (UG, Untergeschoss)"),
            ("ground", "Ground floor (EG, Erdgeschoss)"),
            ("upper_1", "First floor above ground (1. OG)"),
            ("upper_2", "Second floor above ground (2. OG)"),
            ("upper_3", "Third floor above ground (3. OG)"),
            ("upper_4", "Fourth floor above ground (4. OG)"),
            ("upper_5", "Fifth floor above ground (5. OG)"),
            ("attic", "Attic floor (DG, Dachgeschoss)"),
            ("none", "Not one storey: no floor plan, several storeys, or no storey named on the sheet"),
        ]),
        "look": yes_or_no(
            "Does this page show a drawing, plan, photograph or diagram that someone must look at, because its text alone does not say what it shows?",
            "Yes, the picture must be looked at",
            "No, the text says everything that matters",
        ),
    })
}

pub(crate) fn judged(decided: &Decided, page: &Page) -> PageLook {
    let kind: Option<PageKind> = decided.chosen("kind", KIND_FROM);
    let view: Option<View> = decided.chosen("view", VIEW_FROM);
    let needs_looking = decided.likelihood("look").unwrap_or(0.0);
    let storey = (view == Some(View::FloorPlan)).then(|| storey_named(page).or_else(|| decided.chosen("storey", STOREY_FROM))).flatten();
    let reads_as_text = matches!(kind, Some(PageKind::Text | PageKind::Table | PageKind::Form));
    let pictured = kind.is_some_and(|kind| PICTURE_KINDS.contains(&kind));
    let reading = match (pictured || needs_looking >= NEEDS_LOOKING_FROM, reads_as_text) {
        (true, _) => Reading::Describe,
        (false, true) => lettering_read(OwnText::of(page), &page.ink),
        (false, false) => Reading::None,
    };
    PageLook { kind, view, storey, needs_looking, settled_by: SettledBy::Model, reading }
}

pub(crate) async fn look(asker: &Provider, endpoint: &Endpoint, page: &Page, picture: Vec<u8>) -> Asked<PageLook> {
    let asked = asker.decide(Step::Look, endpoint, &[Part::Jpeg(picture)], &questions()).await;
    Asked { outcome: asked.outcome.map(|decided| judged(&decided, page)), observed: asked.observed }
}

#[cfg(test)]
mod understand_look {
    use super::*;
    use crate::read::understanding::{RAISE_THE_VERSION, pinned};
    use reader::{Ink, Line, Rect, TextBlock};

    fn page(text: &str, ink: Ink) -> Page {
        let bounds = Rect { x0: 0.0, y0: 0.0, x1: 500.0, y1: 12.0 };
        let lines = text.lines().map(|line| Line { text: line.to_owned(), bounds, size: 10.0, bold: false, tints: Vec::new() }).collect();
        Page { number: 1, width: 595.0, height: 842.0, blocks: vec![Block::Text(TextBlock { bounds, turn: 0, lines })], ink }
    }

    const SPARSE_PLAN: &str = "0.01 Living\n1.02 Bedroom\nFloor plan ground floor\nIndex B\n1:100";

    fn prose() -> String {
        "Die Wohnungen werden über ein notwendiges Treppenhaus erschlossen. ".repeat(6)
    }

    #[test]
    fn a_page_of_plain_text_is_settled_without_a_request() {
        let settled = settled_by_rule(&page(&prose(), Ink { glyphs: 400, segments: 392, ..Ink::default() }));
        assert_eq!(settled.map(|look| (look.kind, look.reading, look.settled_by)), Some((Some(PageKind::Text), Reading::None, SettledBy::Rule)));
    }

    #[test]
    fn linework_a_picture_or_garbled_text_is_not_settled_by_rule() {
        assert_eq!(settled_by_rule(&page(&prose(), Ink { glyphs: 400, segments: 3128, ..Ink::default() })), None);
        assert_eq!(settled_by_rule(&page(&prose(), Ink { glyphs: 400, pictures: 1, ..Ink::default() })), None);
        assert_eq!(settled_by_rule(&page(&prose(), Ink { glyphs: 400, unmapped_glyphs: 200, ..Ink::default() })), None);
        assert_eq!(settled_by_rule(&page(&"Trllr Knstrktn Brndschtz Wndbkldng ".repeat(8), Ink { glyphs: 400, ..Ink::default() })), None);
    }

    #[test]
    fn a_sparse_plan_whose_text_names_a_drawing_is_looked_at_and_the_same_text_without_linework_is_not() {
        assert_eq!(settled_by_rule(&page(SPARSE_PLAN, Ink { glyphs: 60, segments: 240, ..Ink::default() })), None);
        let unlined = settled_by_rule(&page(SPARSE_PLAN, Ink { glyphs: 60, ..Ink::default() }));
        assert_eq!(unlined.map(|look| look.kind), Some(Some(PageKind::Text)));
        let named_in_passing =
            page("Testprojekt - Grundriss EG, Index A\nTestdokument fuer die Projekt-E-Mail.", Ink { glyphs: 80, segments: 12, ..Ink::default() });
        assert!(settled_by_rule(&named_in_passing).is_some());
    }

    #[test]
    fn without_a_decision_a_sharp_picture_is_transcribed_a_coarse_one_and_linework_described_and_text_beside_a_picture_kept() {
        let routed = |text: &str, ink: Ink| routed_by_rule(&page(text, ink)).reading;
        assert_eq!(routed("", Ink { pictures: 1, picture_cover: 1.0, largest_picture_long_side: 2480, ..Ink::default() }), Reading::Transcribe);
        assert_eq!(routed("", Ink { pictures: 1, picture_cover: 1.0, largest_picture_long_side: 400, ..Ink::default() }), Reading::Describe);
        assert_eq!(
            routed(&prose(), Ink { glyphs: 400, unmapped_glyphs: 200, largest_picture_long_side: 400, pictures: 1, ..Ink::default() }),
            Reading::Transcribe
        );
        assert_eq!(routed("Grundriss", Ink { glyphs: 9, segments: 3128, ..Ink::default() }), Reading::Describe);
        assert_eq!(routed("Grundriss", Ink { glyphs: 9, segments: 3128, pictures: 1, ..Ink::default() }), Reading::Describe);
        assert_eq!(routed(&prose(), Ink { glyphs: 400, unmapped_glyphs: 200, ..Ink::default() }), Reading::Transcribe);
        assert_eq!(routed(&prose(), Ink { glyphs: 400, pictures: 1, ..Ink::default() }), Reading::None);
        let sheet = routed_by_rule(&page("Grundriss", Ink { glyphs: 9, segments: 3128, ..Ink::default() }));
        assert_eq!((sheet.kind, sheet.settled_by), (Some(PageKind::Drawing), SettledBy::Rule));
        let sparse = routed_by_rule(&page(SPARSE_PLAN, Ink { glyphs: 60, segments: 240, ..Ink::default() }));
        assert_eq!((sparse.kind, sparse.reading), (Some(PageKind::Drawing), Reading::Describe));
    }

    #[test]
    fn every_criterion_of_a_question_is_a_value_the_result_can_hold() {
        let asked = questions();
        let keys = |question: &str| {
            asked
                .pointer(&format!("/{question}/criteria"))
                .and_then(Value::as_object)
                .map(|criteria| criteria.keys().cloned().collect::<Vec<_>>())
                .unwrap_or_default()
        };
        let reads = |key: &String, read: &dyn Fn(Value) -> bool| key == "none" || read(json!(key));
        assert!(keys("kind").iter().all(|key| reads(key, &|value| serde_json::from_value::<PageKind>(value).is_ok())));
        assert!(keys("view").iter().all(|key| reads(key, &|value| serde_json::from_value::<View>(value).is_ok())));
        assert!(keys("storey").iter().all(|key| reads(key, &|value| serde_json::from_value::<Storey>(value).is_ok())));
        assert_eq!((keys("kind").len(), keys("view").len(), keys("storey").len()), (5, 6, 10));
    }

    fn verdicts() -> String {
        let lettered = prose();
        let ink = |segments: u32, pictures: u32, long_side: u32, unmapped_glyphs: u32| Ink {
            glyphs: 400,
            segments,
            pictures,
            largest_picture_long_side: long_side,
            unmapped_glyphs,
            ..Ink::default()
        };
        let inks = [ink(0, 0, 0, 0), ink(240, 0, 0, 0), ink(3128, 0, 0, 0), ink(0, 1, 400, 0), ink(0, 1, 2480, 0), ink(0, 1, 400, 200), ink(0, 0, 0, 200)];
        let answered = |kind: &str, share: f64, view: &str, look: f64| {
            serde_json::from_value::<Decided>(json!({
                "kind": {"choice": kind, "probabilities": {kind: share}},
                "view": {"choice": view, "probabilities": {view: 0.9}},
                "storey": {"choice": "attic", "probabilities": {"attic": 0.9}},
                "look": {"noul": look},
            }))
        };
        let answers = [
            answered("drawing", 0.9, "floor_plan", 0.1),
            answered("drawing", 0.5, "section", 0.1),
            answered("photo", 0.9, "none", 0.1),
            answered("text", 0.9, "none", 0.9),
            answered("table", 0.9, "none", 0.1),
        ];
        let mut verdicts = Vec::new();
        for text in ["", "Grundriss", SPARSE_PLAN, lettered.as_str()] {
            for ink in inks {
                let page = page(text, ink);
                verdicts.push(format!("{:?} {:?}", settled_by_rule(&page), routed_by_rule(&page)));
                verdicts.extend(answers.iter().flatten().map(|decided| format!("{:?}", judged(decided, &page))));
            }
        }
        assert_eq!(verdicts.len(), 4 * inks.len() * (1 + answers.len()));
        verdicts.join("\n")
    }

    #[test]
    fn the_question_and_the_rules_that_judge_its_answer_are_pinned_with_the_version_a_read_again_compares() {
        let asked = questions().to_string();
        let picture = format!("{LOOK_LONG_SIDE} {LOOK_JPEG_QUALITY}");
        let judged_by = format!(
            "{NEEDS_LOOKING_FROM} {KIND_FROM} {VIEW_FROM} {STOREY_FROM} {PICTURE_KINDS:?} {USABLE_TEXT_CHARS} {JUDGEABLE_CHARS} \
             {FEWEST_PIXELS_TO_TRANSCRIBE} {MOST_UNMAPPED} {MOST_REPLACED} {FEWEST_VOWELS} {LETTERS_TO_JUDGE_VOWELS} \
             {LINEWORK_SEGMENTS}"
        );
        let verdicts = verdicts();
        assert_eq!(
            pinned(VERSION, &[asked.as_str(), picture.as_str(), judged_by.as_str(), verdicts.as_str()]),
            (1, "569109f808bfa943de9857a97c9445da2b401d8e8ce6103fb8aad4d75fb5ab07".to_owned()),
            "{RAISE_THE_VERSION}"
        );
    }
}
