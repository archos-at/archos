use crate::geometry::Rect;
use crate::render::Canvas;
use hayro::hayro_interpret::font::GlyphRun;
use hayro::hayro_interpret::util::x_y_advances;
use hayro::hayro_interpret::{
    BlendMode, CacheKey, ClipPath, Context, Device, DrawMode, DrawProps, Image, ImageDrawProps, InterpreterCache, InterpreterSettings, SoftMask, TransformExt,
    interpret_page,
};
use hayro::hayro_syntax::Filter;
use hayro::hayro_syntax::object::{Array, Object, Stream};
use hayro::hayro_syntax::page::Page;
use hayro::kurbo::{self, Affine, BezPath, PathEl, Point, Shape};
use jpeg_decoder::{CodingProcess, Decoder, ImageInfo, PixelFormat};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

const ROWS: usize = 128;
const SEGMENT_BYTES: f64 = 8.0;
const LENGTH_BYTES: f64 = 16.0;
const GLYPH_SEGMENTS: f64 = 16.0;
const GLYPH_OUTLINE_EMS: f64 = 3.0;
const GLYPH_EM_UNITS: f64 = 1000.0;
const PATH_BYTES_PER_SEGMENT: u64 = 96;
const DRAWN_BYTES_PER_PIXEL: u64 = 3;
const BAND_BYTES_PER_PIXEL: u64 = 4;
const SOFT_MASK_BYTES_PER_PIXEL: u64 = 9;
const KEPT_BYTES_PER_PIXEL: u64 = 4;
const RESAMPLED_BYTES_PER_PIXEL: u64 = 4;
const BAND_SCENE: u64 = 48 << 20;
const MOST_BANDS: u32 = 64;
const LEAST_BAND_HEIGHT: u32 = 64;
const UNKNOWN_COMPONENTS: u64 = 4;
const CONVERTED_BITS: u64 = 24;
const MASK_BITS: u64 = 16;
const COLOUR_KEY_BITS: u64 = 16;
const BITS_PER_BYTE: u64 = 8;
const SHRINKING_BYTES_PER_PIXEL: u64 = 9;
pub(crate) const SHRINKS: [u32; 4] = [1, 2, 4, 8];
const COARSEST: u32 = 8;
const MOST_DECODED_PIXELS: u64 = 1 << 25;

#[derive(Debug, Clone, PartialEq)]
pub struct Footprint {
    width: f32,
    height: f32,
    rows: Vec<Lines>,
    largest_path: u64,
    pictures: Vec<Picture>,
    soft_masks: u64,
    file_bytes: u64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct Lines {
    segments: f64,
    length: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Picture {
    width: u32,
    height: u32,
    reach: Rect,
    drawn_width: f32,
    drawn_height: f32,
    decoded_bits: u64,
    slot: Option<Slot>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct Slot {
    pub(crate) start: usize,
    pub(crate) end: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Shrunk {
    pub(crate) slot: Slot,
    pub(crate) by: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Plan {
    pub(crate) bands: u16,
    pub(crate) bytes: u64,
}

#[derive(Debug, Clone, Copy, Default)]
struct Band {
    scene: u64,
    total: u64,
}

impl Footprint {
    pub fn size(&self) -> (f32, f32) {
        (self.width, self.height)
    }

    pub fn drawing(&self, long_side: u32) -> u64 {
        self.canvas(None, long_side).map_or(0, |canvas| self.plan(canvas).bytes)
    }

    pub fn part_drawing(&self, shares: Rect, long_side: u32) -> u64 {
        self.canvas(Some(shares), long_side).map_or(0, |canvas| self.plan(canvas).bytes)
    }

    pub fn bands(&self, long_side: u32) -> u16 {
        self.canvas(None, long_side).map_or(1, |canvas| self.plan(canvas).bands)
    }

    pub(crate) fn canvas(&self, part: Option<Rect>, long_side: u32) -> Option<Canvas> {
        match part {
            None => Canvas::whole(self.width, self.height, long_side),
            Some(shares) => Canvas::part(self.width, self.height, shares, long_side),
        }
    }

    pub(crate) fn shrunk(&self, canvas: Canvas) -> Vec<Shrunk> {
        let mut least: HashMap<Slot, u32> = HashMap::new();
        for picture in self.pictures.iter().filter(|picture| meets(picture.reach, canvas.region)) {
            if let Some(slot) = picture.slot {
                let by = picture.shrink(canvas.scale);
                least.entry(slot).and_modify(|known| *known = (*known).min(by)).or_insert(by);
            }
        }
        let mut shrunk: Vec<Shrunk> = least.into_iter().filter(|(_, by)| *by > 1).map(|(slot, by)| Shrunk { slot, by }).collect();
        shrunk.sort_by_key(|shrunk| shrunk.slot.start);
        shrunk
    }

    pub(crate) fn plan(&self, canvas: Canvas) -> Plan {
        let drawn = u64::from(canvas.width) * u64::from(canvas.height) * DRAWN_BYTES_PER_PIXEL;
        let path = self.largest_path.saturating_mul(PATH_BYTES_PER_SEGMENT);
        let shrunk = self.shrunk(canvas);
        let copied = if shrunk.is_empty() { 0 } else { self.file_bytes };
        let mut bands = 1;
        loop {
            let worst = self.worst_band(canvas, bands, &shrunk);
            let thinner = bands * 2;
            if worst.scene <= BAND_SCENE || thinner > MOST_BANDS || u32::from(canvas.height) / thinner < LEAST_BAND_HEIGHT {
                let bands = u16::try_from(bands).unwrap_or(u16::MAX);
                return Plan { bands, bytes: drawn.saturating_add(path).saturating_add(copied).saturating_add(worst.total) };
            }
            bands = thinner;
        }
    }

    fn worst_band(&self, canvas: Canvas, bands: u32, shrunk: &[Shrunk]) -> Band {
        let height = u32::from(canvas.height);
        let band_height = height.div_ceil(bands).max(1);
        let mut worst = Band::default();
        let mut top = 0;
        while top < height {
            let rows = band_height.min(height - top);
            let y0 = canvas.region.y0 + top as f32 / canvas.scale;
            let reach = Rect { x0: canvas.region.x0, y0, x1: canvas.region.x1, y1: y0 + rows as f32 / canvas.scale };
            let pixels = u64::from(canvas.width) * u64::from(rows);
            let scene = self.scene(reach, canvas.scale);
            let (kept, decoding) = self.pictures_within(reach, canvas.scale, shrunk);
            let surface = pixels.saturating_mul(BAND_BYTES_PER_PIXEL + self.soft_masks.saturating_mul(SOFT_MASK_BYTES_PER_PIXEL));
            let total = scene.saturating_add(kept).saturating_add(decoding).saturating_add(surface);
            worst = Band { scene: worst.scene.max(scene), total: worst.total.max(total) };
            top += rows;
        }
        worst
    }

    fn scene(&self, reach: Rect, scale: f32) -> u64 {
        let row_height = f64::from(self.height) / ROWS as f64;
        if row_height <= 0.0 {
            return 0;
        }
        let (top, bottom) = (f64::from(reach.y0), f64::from(reach.y1));
        let bytes: f64 = self
            .rows
            .iter()
            .enumerate()
            .map(|(index, lines)| {
                let start = index as f64 * row_height;
                let covered = ((start + row_height).min(bottom) - start.max(top)).max(0.0) / row_height;
                covered * (lines.segments * SEGMENT_BYTES + lines.length * f64::from(scale) * LENGTH_BYTES)
            })
            .sum();
        bytes as u64
    }

    fn pictures_within(&self, reach: Rect, scale: f32, shrunk: &[Shrunk]) -> (u64, u64) {
        let met = self.pictures.iter().filter(|picture| meets(picture.reach, reach));
        let by = |picture: &Picture| shrunk.iter().find(|shrunk| Some(shrunk.slot) == picture.slot).map_or(1, |shrunk| shrunk.by);
        met.map(|picture| picture.costs(scale, by(picture))).fold((0, 0), |(kept, decoding), (keeps, decodes)| (kept + keeps, decoding.max(decodes)))
    }
}

impl Picture {
    fn target(&self, scale: f32) -> (u64, u64) {
        let target = |points: f32| (f64::from(points) * f64::from(scale)).ceil().max(1.0) as u64;
        (target(self.drawn_width), target(self.drawn_height))
    }

    fn shrink(&self, scale: f32) -> u32 {
        let (target_width, target_height) = self.target(scale);
        let shrunk = |by: u32| (u64::from(self.width.div_ceil(by)), u64::from(self.height.div_ceil(by)));
        let covers = |by: u32| shrunk(by).0 >= target_width && shrunk(by).1 >= target_height;
        let fits = |by: u32| shrunk(by).0.saturating_mul(shrunk(by).1) <= MOST_DECODED_PIXELS;
        let covering = SHRINKS.into_iter().rev().find(|by| covers(*by)).unwrap_or(1);
        SHRINKS.into_iter().find(|by| *by >= covering && fits(*by)).unwrap_or(COARSEST)
    }

    fn costs(&self, scale: f32, by: u32) -> (u64, u64) {
        let (width, height) = (u64::from(self.width.div_ceil(by)), u64::from(self.height.div_ceil(by)));
        let (target_width, target_height) = self.target(scale);
        let stored = width.saturating_mul(height);
        let decoded = stored.saturating_mul(self.decoded_bits) / BITS_PER_BYTE;
        let shrinking = if by > 1 { stored.saturating_mul(SHRINKING_BYTES_PER_PIXEL) } else { 0 };
        if target_width < width || target_height < height {
            let shown = target_width.saturating_mul(target_height);
            let decoding = decoded.saturating_add(shown.saturating_mul(RESAMPLED_BYTES_PER_PIXEL));
            (shown.saturating_mul(KEPT_BYTES_PER_PIXEL), decoding.max(shrinking))
        } else {
            (stored.saturating_mul(KEPT_BYTES_PER_PIXEL), decoded.max(shrinking))
        }
    }
}

fn meets(one: Rect, other: Rect) -> bool {
    one.x0 <= other.x1 && other.x0 <= one.x1 && one.y0 <= other.y1 && other.y0 <= one.y1
}

pub(crate) fn measured<'a>(page: &Page<'a>, cache: &InterpreterCache<'a>, file: &[u8]) -> Footprint {
    let (width, height) = page.render_dimensions();
    let mut measuring =
        Measuring { file, height: f64::from(height), rows: vec![Lines::default(); ROWS], largest_path: 0, pictures: Vec::new(), soft_masks: HashSet::new() };
    let frame = kurbo::Rect::new(0.0, 0.0, f64::from(width), f64::from(height));
    let mut context = Context::new(page.initial_transform(true).to_kurbo(), frame, cache, page.xref(), InterpreterSettings::default());
    interpret_page(page, &mut context, &mut measuring);
    let soft_masks = u64::try_from(measuring.soft_masks.len()).unwrap_or(u64::MAX);
    let file_bytes = u64::try_from(file.len()).unwrap_or(u64::MAX);
    Footprint { width, height, rows: measuring.rows, largest_path: measuring.largest_path, pictures: measuring.pictures, soft_masks, file_bytes }
}

struct Measuring<'f> {
    file: &'f [u8],
    height: f64,
    rows: Vec<Lines>,
    largest_path: u64,
    pictures: Vec<Picture>,
    soft_masks: HashSet<u128>,
}

impl Measuring<'_> {
    fn spread(&mut self, top: f64, bottom: f64, lines: Lines) {
        let (height, count) = (self.height, self.rows.len());
        let last = count.saturating_sub(1);
        let row = |y: f64| if height > 0.0 { (y / height * count as f64).floor().clamp(0.0, last as f64) as usize } else { 0 };
        let (first, final_row) = (row(top.min(bottom)), row(top.max(bottom)));
        let spanned = final_row - first + 1;
        let share = 1.0 / spanned as f64;
        for row in self.rows.iter_mut().skip(first).take(spanned) {
            row.segments += lines.segments * share;
            row.length += lines.length * share;
        }
    }

    fn masked(&mut self, mask: Option<&SoftMask<'_>>) {
        if let Some(mask) = mask {
            self.soft_masks.insert(mask.cache_key());
        }
    }
}

fn traced(path: &BezPath, transform: Affine) -> (u64, f64) {
    let (mut start, mut current) = (Point::ZERO, Point::ZERO);
    let (mut segments, mut length) = (0, 0.0);
    for element in path.elements() {
        let reached = match *element {
            PathEl::MoveTo(point) => {
                start = transform * point;
                current = start;
                continue;
            }
            PathEl::LineTo(point) | PathEl::QuadTo(_, point) | PathEl::CurveTo(_, _, point) => transform * point,
            PathEl::ClosePath => start,
        };
        segments += 1;
        length += current.distance(reached);
        current = reached;
    }
    (segments, length)
}

fn decoded_bits(stream: &Stream<'_>, stencil: bool) -> u64 {
    let dict = stream.dict();
    let bits = dict.get::<u8>(b"BitsPerComponent").or_else(|| dict.get::<u8>(b"BPC")).map_or(BITS_PER_BYTE, u64::from);
    if stencil {
        return bits + BITS_PER_BYTE;
    }
    let (components, converted) = components(dict.get::<Object<'_>>(b"ColorSpace").or_else(|| dict.get::<Object<'_>>(b"CS")));
    let alpha = if dict.contains_key(b"SMask") || dict.get::<Stream<'_>>(b"Mask").is_some() {
        MASK_BITS
    } else if dict.get::<Array<'_>>(b"Mask").is_some() {
        components * COLOUR_KEY_BITS + BITS_PER_BYTE
    } else if dict.get::<u8>(b"SMaskInData").is_some_and(|in_data| in_data > 0) {
        BITS_PER_BYTE
    } else {
        0
    };
    let unpacked = if bits == BITS_PER_BYTE { 0 } else { components * BITS_PER_BYTE };
    let (raw, unpacked) = match stream.filters().last() {
        Some(Filter::DctDecode) if sequential(stream) => (components * BITS_PER_BYTE, 0),
        Some(Filter::DctDecode) => (components * 3 * BITS_PER_BYTE, 0),
        Some(Filter::JpxDecode) => (components * 2 * BITS_PER_BYTE, 0),
        Some(Filter::Jbig2Decode | Filter::CcittFaxDecode) => (bits + BITS_PER_BYTE, 0),
        Some(Filter::FlateDecode | Filter::LzwDecode) => (components * bits * 2, unpacked),
        _ => (components * bits, unpacked),
    };
    let converted = if converted { CONVERTED_BITS } else { 0 };
    raw + unpacked + converted + alpha
}

fn sequential(stream: &Stream<'_>) -> bool {
    let raw = stream.raw_data();
    jpeg_info(&raw).is_some_and(|info| matches!(info.coding_process, CodingProcess::DctSequential))
}

fn jpeg_info(bytes: &[u8]) -> Option<ImageInfo> {
    let mut decoder = Decoder::new(bytes);
    decoder.read_info().ok()?;
    decoder.info()
}

fn slot_of(stream: &Stream<'_>, file: &[u8]) -> Option<Slot> {
    let dict = stream.dict();
    let own_object = dict.obj_id().is_some();
    let plain_jpeg = matches!(stream.filters().as_slice(), [Filter::DctDecode]) && !["DecodeParms", "DP"].iter().any(|key| dict.contains_key(key));
    let own_alpha = ["SMask", "SMaskInData"].iter().any(|key| dict.contains_key(key)) || dict.get::<Stream<'_>>(b"Mask").is_some();
    let space = dict.get::<Object<'_>>(b"ColorSpace").or_else(|| dict.get::<Object<'_>>(b"CS"));
    if !own_object || !plain_jpeg || own_alpha || indexed(space) {
        return None;
    }
    let Cow::Borrowed(raw) = stream.raw_data() else {
        return None;
    };
    let info = jpeg_info(raw)?;
    if !matches!(info.coding_process, CodingProcess::DctSequential) || !matches!(info.pixel_format, PixelFormat::L8 | PixelFormat::RGB24) {
        return None;
    }
    placed(file, raw)
}

fn placed(file: &[u8], part: &[u8]) -> Option<Slot> {
    let start = part.as_ptr().addr().checked_sub(file.as_ptr().addr())?;
    let end = start.checked_add(part.len())?;
    (end <= file.len()).then_some(Slot { start, end })
}

fn indexed(space: Option<Object<'_>>) -> bool {
    fn named(family: Option<Object<'_>>) -> bool {
        matches!(family, Some(Object::Name(name)) if matches!(name.as_ref(), b"Indexed" | b"I"))
    }
    match space {
        Some(Object::Array(array)) => named(array.iter::<Object<'_>>().next()),
        other => named(other),
    }
}

fn components(space: Option<Object<'_>>) -> (u64, bool) {
    let unknown = (UNKNOWN_COMPONENTS, true);
    match space {
        Some(Object::Name(name)) => match name.as_ref() {
            b"DeviceGray" | b"CalGray" | b"G" => (1, false),
            b"DeviceRGB" | b"CalRGB" | b"RGB" => (3, false),
            b"Lab" => (3, true),
            b"DeviceCMYK" | b"CMYK" => (4, true),
            _ => unknown,
        },
        Some(Object::Array(array)) => {
            let mut parts = array.iter::<Object<'_>>();
            let Some(Object::Name(family)) = parts.next() else {
                return unknown;
            };
            match family.as_ref() {
                b"CalGray" => (1, false),
                b"CalRGB" => (3, false),
                b"Lab" => (3, true),
                b"Indexed" | b"I" | b"Separation" => (1, true),
                b"ICCBased" => match parts.next() {
                    Some(Object::Stream(profile)) => profile.dict().get::<u8>(b"N").map_or(unknown, |count| (u64::from(count), true)),
                    _ => unknown,
                },
                b"DeviceN" => match parts.next() {
                    Some(Object::Array(names)) => (u64::try_from(names.raw_iter().count()).unwrap_or(UNKNOWN_COMPONENTS).max(1), true),
                    _ => unknown,
                },
                _ => unknown,
            }
        }
        _ => unknown,
    }
}

impl<'a> Device<'a> for Measuring<'_> {
    fn draw_path(&mut self, path: &BezPath, props: DrawProps<'a>, mode: &DrawMode) {
        let sides = match mode {
            DrawMode::Invisible => return,
            DrawMode::Fill(_) => 1.0,
            DrawMode::Stroke(_) => 2.0,
            DrawMode::FillAndStroke(..) => 3.0,
        };
        self.masked(props.soft_mask.as_ref());
        let (segments, length) = traced(path, props.transform);
        self.largest_path = self.largest_path.max(segments);
        let reach = props.transform.transform_rect_bbox(path.bounding_box());
        self.spread(reach.y0, reach.y1, Lines { segments: segments as f64 * sides, length: length * sides });
    }

    fn draw_glyph_run(&mut self, run: &GlyphRun<'_, 'a>, props: DrawProps<'a>, mode: &DrawMode) {
        if matches!(mode, DrawMode::Invisible) {
            return;
        }
        self.masked(props.soft_mask.as_ref());
        for glyph in run.glyphs() {
            let placed = props.transform * glyph.transform();
            let [a, b, _, _, _, y] = placed.as_coeffs();
            let em = a.hypot(b) * GLYPH_EM_UNITS;
            self.spread(y - em, y, Lines { segments: GLYPH_SEGMENTS, length: em * GLYPH_OUTLINE_EMS });
        }
    }

    fn draw_image(&mut self, image: Image<'a, '_>, props: ImageDrawProps<'a>) {
        self.masked(props.soft_mask.as_ref());
        let (width, height) = (image.width(), image.height());
        let (decoded_bits, slot) = match &image {
            Image::Raster(raster) => (decoded_bits(raster.stream(), false), slot_of(raster.stream(), self.file)),
            Image::Stencil(stencil) => (decoded_bits(stencil.stream(), true), None),
        };
        let (across, down) = x_y_advances(&props.transform);
        let reach = props.transform.transform_rect_bbox(kurbo::Rect::new(0.0, 0.0, f64::from(width), f64::from(height)));
        self.pictures.push(Picture {
            width,
            height,
            reach: Rect { x0: reach.x0 as f32, y0: reach.y0 as f32, x1: reach.x1 as f32, y1: reach.y1 as f32 },
            drawn_width: (across.length() * f64::from(width)) as f32,
            drawn_height: (down.length() * f64::from(height)) as f32,
            decoded_bits,
            slot,
        });
    }

    fn push_clip_path(&mut self, _: &ClipPath) {}

    fn push_clip_rect(&mut self, _: &kurbo::Rect) {}

    fn pop_clip(&mut self) {}

    fn push_transparency_group(&mut self, _: f32, mask: Option<SoftMask<'a>>, _: BlendMode, _: bool, _: bool) {
        self.masked(mask.as_ref());
    }

    fn pop_transparency_group(&mut self) {}
}
