use crate::Ink;
use crate::geometry::{Rect, Turned};
use crate::tint::Colour;
use hayro::hayro_interpret::font::{Glyph as Drawn, GlyphRun};
use hayro::hayro_interpret::hayro_cmap::BfString;
use hayro::hayro_interpret::{
    BlendMode, ClipPath, Context, Device, DrawMode, DrawProps, Image, ImageDrawProps, InterpreterCache, InterpreterSettings, Paint, SoftMask, TransformExt,
    interpret_page,
};
use hayro::hayro_syntax::object::{Dict, String as PdfString};
use hayro::hayro_syntax::page::Page;
use hayro::kurbo::{self, Affine, BezPath, PathEl, Point, Shape};
use serde::Serialize;

const BOLD_WEIGHT: u32 = 600;
const CURVE_TOLERANCE: f64 = 0.25;
const MIN_RULE: f32 = 1.0;
const RULE_SLANT: f32 = 0.5;
const WORD_GAP: f32 = 0.15;
const MIDDLE_RISE: f32 = 0.3;
const CLIP_SLACK: f64 = 1.5;
const LAYER_TAG: &[u8] = b"OC";
const LAYER_NAME: &[u8] = b"Name";
const UTF16_MARK: [u8; 2] = [0xFE, 0xFF];

#[derive(Debug, Clone)]
pub(crate) struct Glyph {
    pub(crate) text: String,
    pub(crate) x: f32,
    pub(crate) y: f32,
    pub(crate) advance: f32,
    pub(crate) size: f32,
    pub(crate) turn: i16,
    pub(crate) bold: bool,
    pub(crate) colour: Option<Colour>,
}

impl Glyph {
    pub(crate) fn middle(&self) -> (f32, f32) {
        let turned = Turned::by(self.turn);
        let (u, v) = turned.local(self.x, self.y);
        turned.page(u + self.advance / 2.0, v - MIDDLE_RISE * self.size)
    }

    pub(crate) fn leads_into(&self, next: &Self) -> bool {
        let word = |glyph: &Self| glyph.text.chars().any(char::is_alphanumeric);
        word(self) && word(next) && self.touches(next)
    }

    pub(crate) fn touches(&self, next: &Self) -> bool {
        let turned = Turned::by(self.turn);
        let (u, v) = turned.local(self.x, self.y);
        let (next_u, next_v) = turned.local(next.x, next.y);
        self.turn == next.turn && (next_u - u - self.advance).abs() < WORD_GAP * self.size && (next_v - v).abs() < WORD_GAP * self.size
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Edge {
    pub(crate) at: f32,
    pub(crate) lo: f32,
    pub(crate) hi: f32,
}

#[derive(Debug)]
pub(crate) struct Contents {
    pub(crate) width: f32,
    pub(crate) height: f32,
    pub(crate) glyphs: Vec<Glyph>,
    pub(crate) horizontal: Vec<Edge>,
    pub(crate) vertical: Vec<Edge>,
    pub(crate) ink: Ink,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct Stroke {
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
    pub width: f32,
    pub shade: f32,
    pub dashed: bool,
    pub filled: bool,
    pub layer: Option<u16>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Linework {
    pub width: f32,
    pub height: f32,
    pub layers: Vec<String>,
    pub strokes: Vec<Stroke>,
}

pub(crate) fn contents<'a>(page: &Page<'a>, cache: &InterpreterCache<'a>) -> Contents {
    let mut seen = Seen::new(page, false);
    seen.walk(page, cache);
    let cover = seen.picture_area / (seen.frame.area().max(1.0));
    seen.ink.picture_cover = cover.min(1.0);
    Contents { width: seen.frame.x1, height: seen.frame.y1, glyphs: seen.glyphs, horizontal: seen.horizontal, vertical: seen.vertical, ink: seen.ink }
}

pub(crate) fn linework<'a>(page: &Page<'a>, cache: &InterpreterCache<'a>) -> Linework {
    let mut seen = Seen::new(page, true);
    seen.walk(page, cache);
    Linework { width: seen.frame.x1, height: seen.frame.y1, layers: seen.layers, strokes: seen.strokes }
}

struct Seen {
    frame: Rect,
    clips: Vec<Rect>,
    layers: Vec<String>,
    marked: Vec<Option<u16>>,
    every_stroke: bool,
    glyphs: Vec<Glyph>,
    horizontal: Vec<Edge>,
    vertical: Vec<Edge>,
    strokes: Vec<Stroke>,
    picture_area: f32,
    largest_picture: f32,
    ink: Ink,
}

impl Seen {
    fn new(page: &Page<'_>, every_stroke: bool) -> Self {
        let (width, height) = page.render_dimensions();
        Self {
            frame: Rect { x0: 0.0, y0: 0.0, x1: width, y1: height },
            clips: Vec::new(),
            layers: Vec::new(),
            marked: Vec::new(),
            every_stroke,
            glyphs: Vec::new(),
            horizontal: Vec::new(),
            vertical: Vec::new(),
            strokes: Vec::new(),
            picture_area: 0.0,
            largest_picture: 0.0,
            ink: Ink::default(),
        }
    }

    fn walk<'a>(&mut self, page: &Page<'a>, cache: &InterpreterCache<'a>) {
        let frame = kurbo::Rect::new(0.0, 0.0, f64::from(self.frame.x1), f64::from(self.frame.y1));
        let mut context = Context::new(page.initial_transform(true).to_kurbo(), frame, cache, page.xref(), InterpreterSettings::default());
        interpret_page(page, &mut context, self);
    }

    fn layer(&self) -> Option<u16> {
        self.marked.last().copied().flatten()
    }

    fn layer_named(&mut self, name: String) -> Option<u16> {
        let known = self.layers.iter().position(|layer| *layer == name);
        let index = known.unwrap_or_else(|| {
            self.layers.push(name);
            self.layers.len() - 1
        });
        u16::try_from(index).ok()
    }

    fn shown(&self) -> Rect {
        self.clips.last().copied().unwrap_or(self.frame)
    }

    fn clip(&mut self, bounds: kurbo::Rect) {
        self.clips.push(rect(bounds).clipped_to(self.shown()));
    }

    fn rule(&mut self, p: (f32, f32), q: (f32, f32)) {
        let (dx, dy) = ((q.0 - p.0).abs(), (q.1 - p.1).abs());
        if dy <= RULE_SLANT && dx >= MIN_RULE {
            self.horizontal.push(Edge { at: (p.1 + q.1) / 2.0, lo: p.0.min(q.0), hi: p.0.max(q.0) });
        } else if dx <= RULE_SLANT && dy >= MIN_RULE {
            self.vertical.push(Edge { at: (p.0 + q.0) / 2.0, lo: p.1.min(q.1), hi: p.1.max(q.1) });
        }
    }
}

fn printed(unicode: BfString) -> String {
    match unicode {
        BfString::Char(one) => one.to_string(),
        BfString::String(many) => many,
    }
    .chars()
    .filter(|one| !one.is_control())
    .collect()
}

fn rect(bounds: kurbo::Rect) -> Rect {
    Rect { x0: bounds.x0 as f32, y0: bounds.y0 as f32, x1: bounds.x1 as f32, y1: bounds.y1 as f32 }
}

fn at(transform: Affine, point: Point) -> (f32, f32) {
    let placed = transform * point;
    (placed.x as f32, placed.y as f32)
}

fn text_of(bytes: &[u8]) -> String {
    match bytes.strip_prefix(&UTF16_MARK) {
        Some(wide) => {
            let units: Vec<u16> = wide.as_chunks::<2>().0.iter().map(|pair| u16::from_be_bytes(*pair)).collect();
            String::from_utf16_lossy(&units)
        }
        None => bytes.iter().map(|byte| char::from(*byte)).collect(),
    }
}

fn colour_of(paint: &Paint<'_>) -> Option<Colour> {
    match paint {
        Paint::Color(color) => {
            let [r, g, b, a] = color.to_rgba().to_rgba8();
            Colour::chromatic([r, g, b]).filter(|_| a > 0)
        }
        Paint::Pattern(_) => None,
    }
}

fn shade_of(paint: &Paint<'_>) -> f32 {
    match paint {
        Paint::Color(color) => {
            let [r, g, b, a] = color.to_rgba().to_rgba8();
            let light = (f32::from(r) * 0.299 + f32::from(g) * 0.587 + f32::from(b) * 0.114) / 255.0;
            1.0 - (1.0 - light) * f32::from(a) / 255.0
        }
        Paint::Pattern(_) => 0.5,
    }
}

impl<'a> Device<'a> for Seen {
    fn draw_path(&mut self, path: &BezPath, props: DrawProps<'a>, mode: &DrawMode) {
        let transform = props.transform;
        let shown = self.shown();
        let reach = transform.transform_rect_bbox(path.bounding_box());
        let reach = reach.inflate(CLIP_SLACK, CLIP_SLACK);
        if reach.x1 < f64::from(shown.x0) || reach.x0 > f64::from(shown.x1) || reach.y1 < f64::from(shown.y0) || reach.y0 > f64::from(shown.y1) {
            return;
        }
        if self.every_stroke {
            let (width, dashed, filled) = match mode {
                DrawMode::Stroke(stroke) | DrawMode::FillAndStroke(_, stroke) => {
                    let scale = transform.determinant().abs().sqrt() as f32;
                    (stroke.line_width * scale, !stroke.dash_array.is_empty(), false)
                }
                DrawMode::Fill(_) => (0.0, false, true),
                DrawMode::Invisible => return,
            };
            let shade = shade_of(&props.paint);
            let layer = self.layer();
            let (mut start, mut current) = ((0.0, 0.0), (0.0, 0.0));
            let strokes = &mut self.strokes;
            let mut line = |p: (f32, f32), q: (f32, f32)| {
                strokes.push(Stroke { x0: p.0, y0: p.1, x1: q.0, y1: q.1, width, shade, dashed, filled, layer });
            };
            kurbo::flatten(transform * path, CURVE_TOLERANCE, |element| match element {
                PathEl::MoveTo(point) => {
                    start = (point.x as f32, point.y as f32);
                    current = start;
                }
                PathEl::LineTo(point) => {
                    let next = (point.x as f32, point.y as f32);
                    line(current, next);
                    current = next;
                }
                PathEl::ClosePath => {
                    if current != start {
                        line(current, start);
                    }
                    current = start;
                }
                PathEl::QuadTo(..) | PathEl::CurveTo(..) => {}
            });
            return;
        }
        let (mut start, mut current) = ((0.0, 0.0), (0.0, 0.0));
        for element in path.elements() {
            match *element {
                PathEl::MoveTo(point) => {
                    start = at(transform, point);
                    current = start;
                    continue;
                }
                PathEl::LineTo(point) => {
                    let next = at(transform, point);
                    self.rule(current, next);
                    current = next;
                }
                PathEl::QuadTo(_, point) | PathEl::CurveTo(_, _, point) => current = at(transform, point),
                PathEl::ClosePath => {
                    self.rule(current, start);
                    current = start;
                }
            }
            self.ink.segments += 1;
        }
    }

    fn draw_glyph_run(&mut self, run: &GlyphRun<'_, 'a>, props: DrawProps<'a>, mode: &DrawMode) {
        if self.every_stroke {
            return;
        }
        let hidden = matches!(mode, DrawMode::Invisible);
        let shown = self.shown();
        let bold = run.glyphs().first().is_some_and(|first| match &**first {
            Drawn::Outline(outline) => outline.font_data().is_some_and(|font| {
                font.weight.is_some_and(|weight| weight >= BOLD_WEIGHT)
                    || font.postscript_name.is_some_and(|name| {
                        let name = name.to_ascii_lowercase();
                        ["bold", "black", "heavy"].iter().any(|word| name.contains(word))
                    })
            }),
            Drawn::Type3(_) => false,
        });
        let colour = colour_of(&props.paint);
        for glyph in run.glyphs() {
            let placed = props.transform * glyph.transform();
            let [a, b, _, _, x, y] = placed.as_coeffs();
            let (x, y) = (x as f32, y as f32);
            if !shown.holds(x, y) {
                continue;
            }
            let Some(text) = glyph.as_unicode().map(printed).filter(|text| !text.is_empty()) else {
                self.ink.unmapped_glyphs += 1;
                continue;
            };
            let scale = a.hypot(b) as f32;
            let advance = match &**glyph {
                Drawn::Outline(outline) => outline.advance_width(),
                Drawn::Type3(drawn) => drawn.advance_width(),
            };
            self.ink.glyphs += 1;
            self.ink.hidden_glyphs += u32::from(hidden);
            self.glyphs.push(Glyph {
                text,
                x,
                y,
                advance: advance.unwrap_or(0.0) * scale,
                size: scale * 1000.0,
                turn: (b.atan2(a).to_degrees().round() as i16).rem_euclid(360),
                bold,
                colour,
            });
        }
    }

    fn draw_image(&mut self, image: Image<'a, '_>, props: ImageDrawProps<'a>) {
        if self.every_stroke {
            return;
        }
        let pixels = kurbo::Rect::new(0.0, 0.0, f64::from(image.width()), f64::from(image.height()));
        let bounds = rect(props.transform.transform_rect_bbox(pixels)).clipped_to(self.shown());
        if bounds.x1 <= bounds.x0 || bounds.y1 <= bounds.y0 {
            return;
        }
        self.ink.pictures += 1;
        self.picture_area += bounds.area();
        if bounds.area() > self.largest_picture {
            self.largest_picture = bounds.area();
            self.ink.largest_picture_long_side = image.width().max(image.height());
        }
    }

    fn push_clip_path(&mut self, clip: &ClipPath) {
        self.clip(clip.path.bounding_box());
    }

    fn push_clip_rect(&mut self, rect: &kurbo::Rect) {
        self.clip(*rect);
    }

    fn pop_clip(&mut self) {
        self.clips.pop();
    }

    fn begin_marked_content(&mut self, tag: &[u8], properties: Option<&Dict<'_>>) {
        let named = properties.filter(|_| tag == LAYER_TAG).and_then(|layer| layer.get::<PdfString<'_>>(LAYER_NAME));
        let layer = match named {
            Some(name) => self.layer_named(text_of(name.as_bytes())),
            None => self.layer(),
        };
        self.marked.push(layer);
    }

    fn end_marked_content(&mut self) {
        self.marked.pop();
    }

    fn push_transparency_group(&mut self, _: f32, _: Option<SoftMask<'a>>, _: BlendMode) {}
    fn pop_transparency_group(&mut self) {}
}
