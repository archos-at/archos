pub mod alike;
mod cell;
mod footprint;
mod geometry;
mod layout;
mod pdf;
mod render;
pub mod rooms;
mod stack;
mod tables;
mod text;
mod tint;

use hayro::hayro_interpret::InterpreterCache;
use hayro::hayro_syntax::object::{Array, Stream};
use hayro::hayro_syntax::{LoadPdfError, Pdf as Parsed};
use serde::Serialize;
use std::panic::{AssertUnwindSafe, catch_unwind};

const DRAWING: f32 = 2.0;
pub const MOST_PAGES: usize = 10_000;
pub const LARGEST_CONTENT: usize = 64 << 20;
pub const KEPT_CONTENT: usize = 8 << 20;
const CONTENT_EXPANSION: u64 = 10;
const READING_OVERHEAD: u64 = 16 << 20;

pub use footprint::Footprint;
use footprint::Shrunk;
pub use geometry::{Rect, SMALLEST_PART};
pub use image::ImageError;
pub use pdf::{Linework, Stroke};
pub use render::Raster;
pub use tint::{Colour, Tint, Tinted, extend as extend_tints, within as tints_within};

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum OpenError {
    #[error("the PDF is encrypted and needs a password")]
    Encrypted,
    #[error("the file is not a readable PDF")]
    Invalid,
    #[error("the PDF has {0} pages, more than the {MOST_PAGES} a file may have to be read")]
    TooManyPages(usize),
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum PageError {
    #[error("page {0} does not exist")]
    OutOfRange(u32),
    #[error("page {page} could not be read: {reason}")]
    Unreadable { page: u32, reason: String },
    #[error("page {0} is too large to draw at this size")]
    TooLarge(u32),
    #[error("page {0} holds more than {LARGEST_CONTENT} bytes of drawing instructions")]
    TooMuchContent(u32),
}

#[derive(Debug, Clone, Serialize)]
pub struct Page {
    pub number: u32,
    pub width: f32,
    pub height: f32,
    pub blocks: Vec<Block>,
    pub ink: Ink,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Block {
    Text(TextBlock),
    Table(Table),
}

#[derive(Debug, Clone, Serialize)]
pub struct TextBlock {
    pub bounds: Rect,
    pub turn: i16,
    pub lines: Vec<Line>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Line {
    pub text: String,
    pub bounds: Rect,
    pub size: f32,
    pub bold: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tints: Vec<Tint>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Table {
    pub bounds: Rect,
    pub rows: Vec<Vec<Option<String>>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tints: Vec<Vec<Vec<Tint>>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Word {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub size: f32,
    pub turn: i16,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Words {
    pub width: f32,
    pub height: f32,
    pub unit: f32,
    pub printed: u32,
    pub widened: bool,
    pub words: Vec<Word>,
}

#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct Ink {
    pub glyphs: u32,
    pub hidden_glyphs: u32,
    pub unmapped_glyphs: u32,
    pub segments: u32,
    pub pictures: u32,
    pub picture_cover: f32,
    pub largest_picture_long_side: u32,
}

impl Page {
    pub fn text(&self) -> String {
        let mut out = String::new();
        for block in &self.blocks {
            if !out.is_empty() {
                out.push_str("\n\n");
            }
            match block {
                Block::Text(text) => {
                    for (index, line) in text.lines.iter().enumerate() {
                        if index > 0 {
                            out.push('\n');
                        }
                        out.push_str(&line.text);
                    }
                }
                Block::Table(table) => out.push_str(&table.markdown()),
            }
        }
        out
    }
}

impl Table {
    pub fn markdown(&self) -> String {
        self.painted().text
    }

    pub fn cell(&self, row: usize, column: usize) -> Tinted {
        let text = self.rows.get(row).and_then(|cells| cells.get(column)).cloned().flatten().unwrap_or_default();
        let tints = self.tints.get(row).and_then(|cells| cells.get(column)).cloned().unwrap_or_default();
        Tinted { text, tints }
    }

    pub fn painted(&self) -> Tinted {
        let mut out = Tinted::default();
        for (index, row) in self.rows.iter().enumerate() {
            out.push_str("|");
            for column in 0..row.len() {
                out.push_str(" ");
                out.push(&self.cell(index, column).replaced('\n', " ").replaced('|', "\\|"));
                out.push_str(" |");
            }
            out.push_str("\n");
            if index == 0 {
                out.push_str(&format!("|{}\n", " --- |".repeat(row.len())));
            }
        }
        out.truncate(out.text.len().saturating_sub(1));
        out
    }
}

pub struct Pdf {
    parsed: Parsed,
}

impl std::fmt::Debug for Pdf {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Pdf").field("pages", &self.page_count()).finish()
    }
}

impl Pdf {
    pub fn open(bytes: impl AsRef<[u8]> + Send + Sync + 'static) -> Result<Self, OpenError> {
        let shared = std::sync::Arc::new(bytes);
        match catch_unwind(AssertUnwindSafe(|| Parsed::new(shared))) {
            Ok(Ok(parsed)) if parsed.pages().len() > MOST_PAGES => Err(OpenError::TooManyPages(parsed.pages().len())),
            Ok(Ok(parsed)) => Ok(Self { parsed }),
            Ok(Err(LoadPdfError::Decryption(_))) => Err(OpenError::Encrypted),
            Ok(Err(_)) | Err(_) => Err(OpenError::Invalid),
        }
    }

    pub fn page_count(&self) -> u32 {
        u32::try_from(self.parsed.pages().len()).unwrap_or(u32::MAX)
    }

    pub fn page_sizes(&self) -> Vec<(f32, f32)> {
        guarded(0, || self.parsed.pages().iter().map(printed_size).collect()).unwrap_or_default()
    }

    pub fn pages(&self) -> Vec<Result<Page, PageError>> {
        let count = self.page_count();
        let mut out = Vec::with_capacity(self.parsed.pages().len());
        let mut next = 1;
        while next <= count {
            let Ok(parsed) = self.parsed_again(next) else {
                out.extend((next..=count).map(|page| Err(not_opened_again(page))));
                break;
            };
            next = read_while_kept_is_small(&parsed, next, count, &mut out);
        }
        out
    }

    pub fn page(&self, number: u32) -> Result<Page, PageError> {
        let parsed = self.parsed_again(number)?;
        read(&parsed, number, &InterpreterCache::new()).map(|(page, _)| page)
    }

    pub fn footprint(&self, number: u32) -> Result<Footprint, PageError> {
        let parsed = self.parsed_again(number)?;
        let (page, _) = source(&parsed, number)?;
        let file: &[u8] = parsed.data().as_ref();
        guarded(number, || footprint::measured(page, &InterpreterCache::new(), file))
    }

    pub fn reading_bytes(&self) -> u64 {
        let largest = guarded(0, || self.parsed.pages().iter().map(content_bytes).max().unwrap_or(0)).unwrap_or(LARGEST_CONTENT as u64);
        KEPT_CONTENT as u64 + largest + READING_OVERHEAD
    }

    pub fn page_reading_bytes(&self, number: u32) -> Result<u64, PageError> {
        let page = self.parsed.pages().get(index_of(number)?).ok_or(PageError::OutOfRange(number))?;
        Ok(guarded(number, || content_bytes(page))? + READING_OVERHEAD)
    }

    pub fn linework(&self, number: u32) -> Result<Linework, PageError> {
        let parsed = self.parsed_again(number)?;
        let (page, _) = source(&parsed, number)?;
        guarded(number, || pdf::linework(page, &InterpreterCache::new()))
    }

    pub fn render(&self, number: u32, long_side: u32) -> Result<Raster, PageError> {
        self.render_measured(number, &self.footprint(number)?, None, long_side)
    }

    pub fn render_part(&self, number: u32, shares: Rect, long_side: u32) -> Result<Raster, PageError> {
        self.render_measured(number, &self.footprint(number)?, Some(shares), long_side)
    }

    pub fn render_measured(&self, number: u32, footprint: &Footprint, part: Option<Rect>, long_side: u32) -> Result<Raster, PageError> {
        let canvas = footprint.canvas(part, long_side).ok_or(PageError::TooLarge(number))?;
        let shrunk = footprint.shrunk(canvas);
        let parsed = if shrunk.is_empty() { self.parsed_again(number)? } else { self.parsed_shrunk(number, &shrunk)? };
        let (page, _) = source(&parsed, number)?;
        guarded(number, || render::drawn(page, footprint, canvas))?.ok_or(PageError::TooLarge(number))
    }

    pub fn words(&self, number: u32, shares: Option<Rect>) -> Result<Words, PageError> {
        let parsed = self.parsed_again(number)?;
        let (page, _) = source(&parsed, number)?;
        guarded(number, || {
            let seen = pdf::contents(page, &InterpreterCache::new());
            let part = shares.map(|shares| shares.on_page(seen.width, seen.height));
            let figures = text::figures(seen.glyphs);
            let printed = u32::try_from(figures.len()).unwrap_or(u32::MAX);
            let placed = figures.into_iter().map(|figure| (figure.bounds.centre(), figure));
            let shown = placed.filter(|((x, y), _)| part.is_none_or(|part| part.holds(*x, *y)));
            let words = shown.map(|((x, y), figure)| Word { text: figure.text, x, y, size: figure.size, turn: figure.turn }).collect();
            let widened = shares.is_some_and(|shares| shares.widened_on(seen.width, seen.height));
            Words { width: seen.width, height: seen.height, unit: user_unit(page), printed, widened, words }
        })
    }

    fn parsed_again(&self, number: u32) -> Result<Parsed, PageError> {
        let data = self.parsed.data().clone();
        guarded(number, || Parsed::new(data))?.map_err(|_| not_opened_again(number))
    }

    fn parsed_shrunk(&self, number: u32, shrunk: &[Shrunk]) -> Result<Parsed, PageError> {
        let mut file = AsRef::<[u8]>::as_ref(self.parsed.data()).to_vec();
        guarded(number, || render::shrunk_in(&mut file, shrunk))?;
        guarded(number, || Parsed::new(file))?.map_err(|_| not_opened_again(number))
    }
}

fn not_opened_again(page: u32) -> PageError {
    PageError::Unreadable { page, reason: "the PDF could not be opened again".to_owned() }
}

fn read_while_kept_is_small(parsed: &Parsed, from: u32, count: u32, out: &mut Vec<Result<Page, PageError>>) -> u32 {
    let mut cache = InterpreterCache::new();
    let (mut number, mut kept) = (from, 0);
    while number <= count && kept < KEPT_CONTENT {
        match read(parsed, number, &cache) {
            Ok((page, content)) => {
                kept += content;
                out.push(Ok(page));
            }
            Err(error) => {
                cache = InterpreterCache::new();
                out.push(Err(error));
            }
        }
        number += 1;
    }
    number
}

fn read<'a>(parsed: &'a Parsed, number: u32, cache: &InterpreterCache<'a>) -> Result<(Page, usize), PageError> {
    let (page, content) = source(parsed, number)?;
    let read = guarded(number, || {
        let seen = pdf::contents(page, cache);
        let (tables, flow) = tables::split(seen.glyphs, &seen.horizontal, &seen.vertical);
        let drawing = seen.ink.segments as f32 > DRAWING * seen.ink.glyphs as f32;
        let blocks = layout::arrange(text::blocks(text::fragments(flow), !drawing), tables);
        Page { number, width: seen.width, height: seen.height, blocks, ink: seen.ink }
    })?;
    Ok((read, content))
}

fn index_of(number: u32) -> Result<usize, PageError> {
    usize::try_from(number).ok().and_then(|n| n.checked_sub(1)).ok_or(PageError::OutOfRange(number))
}

fn source(parsed: &Parsed, number: u32) -> Result<(&hayro::hayro_syntax::page::Page<'_>, usize), PageError> {
    let page = parsed.pages().get(index_of(number)?).ok_or(PageError::OutOfRange(number))?;
    let content = guarded(number, || page.page_stream().map_or(0, <[u8]>::len))?;
    if content > LARGEST_CONTENT {
        return Err(PageError::TooMuchContent(number));
    }
    Ok((page, content))
}

fn content_bytes(page: &hayro::hayro_syntax::page::Page<'_>) -> u64 {
    let page = page.raw();
    let stored = match page.get::<Stream<'_>>(b"Contents") {
        Some(stream) => stream.raw_data().len(),
        None => page.get::<Array<'_>>(b"Contents").map_or(0, |streams| streams.iter::<Stream<'_>>().map(|stream| stream.raw_data().len()).sum()),
    };
    u64::try_from(stored).unwrap_or(u64::MAX).saturating_mul(CONTENT_EXPANSION).min(LARGEST_CONTENT as u64)
}

fn user_unit(page: &hayro::hayro_syntax::page::Page<'_>) -> f32 {
    page.raw().get::<f32>(b"UserUnit".as_slice()).filter(|unit| unit.is_finite() && *unit > 0.0).unwrap_or(1.0)
}

fn printed_size(page: &hayro::hayro_syntax::page::Page<'_>) -> (f32, f32) {
    let (width, height) = page.render_dimensions();
    (width * user_unit(page), height * user_unit(page))
}

fn guarded<T>(page: u32, work: impl FnOnce() -> T) -> Result<T, PageError> {
    catch_unwind(AssertUnwindSafe(work)).map_err(|panic| {
        let reason = panic
            .downcast_ref::<&str>()
            .map(|text| (*text).to_owned())
            .or_else(|| panic.downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "the reader stopped".to_owned());
        PageError::Unreadable { page, reason }
    })
}
