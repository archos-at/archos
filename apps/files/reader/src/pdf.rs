use crate::Ink;
use crate::geometry::{Rect, Turned};
use crate::tint::Colour;
use hayro::hayro_interpret::font::{Glyph as Drawn, GlyphRun};
use hayro::hayro_interpret::hayro_cmap::BfString;
use hayro::hayro_interpret::{
    BlendMode, ClipPath, Context, Device, DrawMode, DrawProps, Image, ImageDrawProps, InterpreterCache, InterpreterSettings, Paint, SoftMask, TransformExt,
    interpret_page,
};
use hayro::hayro_syntax::page::Page;
use hayro::kurbo::{self, Affine, BezPath, PathEl, Point, Shape};

const BOLD_WEIGHT: u32 = 600;
const MIN_RULE: f32 = 1.0;
const RULE_SLANT: f32 = 0.5;
const WORD_GAP: f32 = 0.15;
const MIDDLE_RISE: f32 = 0.3;
const CLIP_SLACK: f64 = 1.5;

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

pub(crate) fn contents<'a>(page: &Page<'a>, cache: &InterpreterCache<'a>) -> Contents {
    let mut seen = Seen::new(page);
    seen.walk(page, cache);
    let cover = seen.picture_area / (seen.frame.area().max(1.0));
    seen.ink.picture_cover = cover.min(1.0);
    Contents { width: seen.frame.x1, height: seen.frame.y1, glyphs: seen.glyphs, horizontal: seen.horizontal, vertical: seen.vertical, ink: seen.ink }
}

struct Seen {
    frame: Rect,
    clips: Vec<Rect>,
    glyphs: Vec<Glyph>,
    horizontal: Vec<Edge>,
    vertical: Vec<Edge>,
    picture_area: f32,
    largest_picture: f32,
    ink: Ink,
}

impl Seen {
    fn new(page: &Page<'_>) -> Self {
        let (width, height) = page.render_dimensions();
        Self {
            frame: Rect { x0: 0.0, y0: 0.0, x1: width, y1: height },
            clips: Vec::new(),
            glyphs: Vec::new(),
            horizontal: Vec::new(),
            vertical: Vec::new(),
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

fn colour_of(paint: &Paint<'_>) -> Option<Colour> {
    match paint {
        Paint::Color(color) => {
            let [r, g, b, a] = color.to_rgba().to_rgba8();
            Colour::chromatic([r, g, b]).filter(|_| a > 0)
        }
        Paint::Pattern(_) => None,
    }
}

impl<'a> Device<'a> for Seen {
    fn draw_path(&mut self, path: &BezPath, props: DrawProps<'a>, _: &DrawMode) {
        let transform = props.transform;
        let shown = self.shown();
        let reach = transform.transform_rect_bbox(path.bounding_box());
        let reach = reach.inflate(CLIP_SLACK, CLIP_SLACK);
        if reach.x1 < f64::from(shown.x0) || reach.x0 > f64::from(shown.x1) || reach.y1 < f64::from(shown.y0) || reach.y0 > f64::from(shown.y1) {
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

    fn push_transparency_group(&mut self, _: f32, _: Option<SoftMask<'a>>, _: BlendMode, _: bool, _: bool) {}
    fn pop_transparency_group(&mut self) {}
}
