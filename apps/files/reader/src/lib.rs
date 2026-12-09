pub mod alike;
mod geometry;
mod layout;
mod pdf;
mod render;
pub mod rooms;
mod tables;
mod text;

use hayro::hayro_interpret::InterpreterCache;
use hayro::hayro_syntax::{LoadPdfError, Pdf as Parsed};
use serde::Serialize;
use std::panic::{AssertUnwindSafe, catch_unwind};

const DRAWING: f32 = 2.0;
pub const MOST_PAGES: usize = 10_000;
pub const LARGEST_CONTENT: usize = 64 << 20;

pub use geometry::{Rect, SMALLEST_PART};
pub use image::ImageError;
pub use pdf::{Linework, Stroke};
pub use render::Raster;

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
}

#[derive(Debug, Clone, Serialize)]
pub struct Table {
    pub bounds: Rect,
    pub rows: Vec<Vec<Option<String>>>,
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
        let mut out = String::new();
        for (index, row) in self.rows.iter().enumerate() {
            out.push('|');
            for cell in row {
                out.push(' ');
                if let Some(text) = cell {
                    out.push_str(&text.replace('\n', " ").replace('|', "\\|"));
                }
                out.push_str(" |");
            }
            out.push('\n');
            if index == 0 {
                out.push('|');
                out.push_str(&" --- |".repeat(row.len()));
                out.push('\n');
            }
        }
        out.pop();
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

    pub fn pages(&self) -> Vec<Result<Page, PageError>> {
        let mut cache = InterpreterCache::new();
        let mut out = Vec::with_capacity(self.parsed.pages().len());
        for number in 1..=self.page_count() {
            let page = self.read(number, &cache);
            if page.is_err() {
                cache = InterpreterCache::new();
            }
            out.push(page);
        }
        out
    }

    pub fn page(&self, number: u32) -> Result<Page, PageError> {
        self.read(number, &InterpreterCache::new())
    }

    pub fn linework(&self, number: u32) -> Result<Linework, PageError> {
        let page = self.source(number)?;
        guarded(number, || pdf::linework(page, &InterpreterCache::new()))
    }

    pub fn render(&self, number: u32, long_side: u32) -> Result<Raster, PageError> {
        let page = self.source(number)?;
        guarded(number, || render::render(page, long_side))?.ok_or(PageError::TooLarge(number))
    }

    pub fn render_part(&self, number: u32, shares: Rect, long_side: u32) -> Result<Raster, PageError> {
        let page = self.source(number)?;
        guarded(number, || render::render_part(page, shares, long_side))?.ok_or(PageError::TooLarge(number))
    }

    pub fn words(&self, number: u32, shares: Option<Rect>) -> Result<Words, PageError> {
        let page = self.source(number)?;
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

    fn read<'a>(&'a self, number: u32, cache: &InterpreterCache<'a>) -> Result<Page, PageError> {
        let page = self.source(number)?;
        guarded(number, || {
            let seen = pdf::contents(page, cache);
            let (tables, flow) = tables::split(seen.glyphs, &seen.horizontal, &seen.vertical);
            let drawing = seen.ink.segments as f32 > DRAWING * seen.ink.glyphs as f32;
            let blocks = layout::arrange(text::blocks(text::fragments(flow), !drawing), tables);
            Page { number, width: seen.width, height: seen.height, blocks, ink: seen.ink }
        })
    }

    fn source(&self, number: u32) -> Result<&hayro::hayro_syntax::page::Page<'_>, PageError> {
        let index = usize::try_from(number).ok().and_then(|n| n.checked_sub(1));
        let page = index.and_then(|index| self.parsed.pages().get(index)).ok_or(PageError::OutOfRange(number))?;
        let content = guarded(number, || page.page_stream().map_or(0, <[u8]>::len))?;
        if content > LARGEST_CONTENT {
            return Err(PageError::TooMuchContent(number));
        }
        Ok(page)
    }
}

fn user_unit(page: &hayro::hayro_syntax::page::Page<'_>) -> f32 {
    page.raw().get::<f32>(b"UserUnit".as_slice()).filter(|unit| unit.is_finite() && *unit > 0.0).unwrap_or(1.0)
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
