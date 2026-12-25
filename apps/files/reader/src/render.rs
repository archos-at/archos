use crate::footprint::{Footprint, SHRINKS, Shrunk};
use crate::geometry::Rect;
use hayro::hayro_interpret::{InterpreterSettings, TransformExt};
use hayro::hayro_syntax::page::Page;
use hayro::kurbo::Affine;
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::vello_cpu::{Pixmap, RasterizerSettings, RenderContext, Resources, TargetInit};
use hayro::{RenderCache, RenderSettings};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::metadata::Orientation;
use image::{DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageError, ImageReader, RgbImage, imageops};
use jpeg_decoder::{CodingProcess, Decoder, PixelFormat};
use std::io::Cursor;

const MAX_SIDE: u32 = 16_000;
const FINEST: f32 = 1200.0 / 72.0;
const RGB_BYTES_PER_PIXEL: u64 = 3;
const FITTING_BYTES_PER_PIXEL: u64 = 16;
const SCALED_BYTES_PER_PIXEL: u64 = 6;
const COEFFICIENT_BYTES_PER_SAMPLE: u64 = 2;
const SHRUNK_QUALITIES: [u8; 5] = [90, 70, 50, 30, 10];
const MOST_PIXELS_LEFT_WHOLE: u64 = 1 << 20;

#[derive(Debug, Clone)]
pub struct Raster {
    pixels: RgbImage,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Canvas {
    pub(crate) region: Rect,
    pub(crate) scale: f32,
    pub(crate) width: u16,
    pub(crate) height: u16,
}

impl Canvas {
    pub(crate) fn whole(width: f32, height: f32, long_side: u32) -> Option<Self> {
        let longest = width.max(height);
        if longest <= 0.0 || long_side == 0 || long_side > MAX_SIDE {
            return None;
        }
        let scale = long_side as f32 / longest;
        let side = |points: f32| ((points * scale) as u16).max(1);
        Some(Self { region: Rect { x0: 0.0, y0: 0.0, x1: width, y1: height }, scale, width: side(width), height: side(height) })
    }

    pub(crate) fn part(width: f32, height: f32, shares: Rect, long_side: u32) -> Option<Self> {
        let region = shares.on_page(width, height);
        let longest = region.width().max(region.height());
        if longest <= 0.0 || long_side == 0 || long_side > MAX_SIDE {
            return None;
        }
        let scale = (long_side as f32 / longest).min(FINEST);
        let side = |points: f32| (points * scale).round().clamp(1.0, MAX_SIDE as f32) as u16;
        Some(Self { region, scale, width: side(region.width()), height: side(region.height()) })
    }
}

pub(crate) fn shrunk_in(file: &mut [u8], shrunk: &[Shrunk]) {
    for picture in shrunk {
        if let Some(slot) = file.get_mut(picture.slot.start..picture.slot.end) {
            shrunk_in_place(slot, picture.by);
        }
    }
}

fn shrunk_in_place(slot: &mut [u8], by: u32) {
    let smaller = match SHRINKS.into_iter().filter(|coarser| *coarser >= by).find_map(|by| smaller_jpeg(slot, by)) {
        Some(smaller) => smaller,
        None if left_whole(slot) => return,
        None => Vec::new(),
    };
    let (head, tail) = slot.split_at_mut(smaller.len());
    head.copy_from_slice(&smaller);
    tail.fill(0);
}

fn left_whole(bytes: &[u8]) -> bool {
    let mut decoder = Decoder::new(bytes);
    decoder.read_info().is_ok() && decoder.info().is_some_and(|info| pixels(info.width.into(), info.height.into()) <= MOST_PIXELS_LEFT_WHOLE)
}

fn smaller_jpeg(bytes: &[u8], by: u32) -> Option<Vec<u8>> {
    let by = u16::try_from(by).ok()?;
    let mut decoder = Decoder::new(bytes);
    decoder.read_info().ok()?;
    let info = decoder.info()?;
    let colour = match info.pixel_format {
        PixelFormat::L8 => ExtendedColorType::L8,
        PixelFormat::RGB24 => ExtendedColorType::Rgb8,
        _ => return None,
    };
    let (width, height) = (info.width.div_ceil(by), info.height.div_ceil(by));
    if decoder.scale(width, height).ok()? != (width, height) {
        return None;
    }
    let samples = decoder.decode().ok()?;
    SHRUNK_QUALITIES.into_iter().find_map(|quality| {
        let mut out = Vec::new();
        JpegEncoder::new_with_quality(&mut out, quality).write_image(&samples, u32::from(width), u32::from(height), colour).ok()?;
        (out.len() <= bytes.len()).then_some(out)
    })
}

pub(crate) fn drawn(page: &Page<'_>, footprint: &Footprint, canvas: Canvas) -> Option<Raster> {
    let band_height = canvas.height.div_ceil(footprint.plan(canvas).bands.max(1));
    let cache = RenderCache::new();
    let mut rgb = Vec::with_capacity(usize::from(canvas.width) * usize::from(canvas.height) * 3);
    let mut top = 0;
    while top < canvas.height {
        let rows = band_height.min(canvas.height - top);
        let moved = Affine::translate((-f64::from(canvas.region.x0 * canvas.scale), -f64::from(canvas.region.y0 * canvas.scale) - f64::from(top)));
        let placed = moved * Affine::scale(f64::from(canvas.scale)) * page.initial_transform(true).to_kurbo();
        let mut context = RenderContext::new(canvas.width, rows);
        hayro::render_into(page, &cache, &InterpreterSettings::default(), &RenderSettings::default(), &mut context, placed);
        context.flush();
        let mut band = Pixmap::new(context.width(), context.height());
        context.render_with(&mut band, &mut Resources::default(), RasterizerSettings { target_init: TargetInit::Clear(WHITE), ..Default::default() });
        drop(context);
        rgb.extend(band.data_as_u8_slice().as_chunks::<4>().0.iter().flat_map(|[red, green, blue, _]| [*red, *green, *blue]));
        top += rows;
    }
    RgbImage::from_raw(u32::from(canvas.width), u32::from(canvas.height), rgb).map(|pixels| Raster { pixels })
}

fn whole_side(width: u32, height: u32, part: Option<Rect>, long_side: u32) -> u32 {
    let Some(shares) = part else {
        return long_side;
    };
    let shown = (shares.width() * width as f32).max(shares.height() * height as f32);
    if shown <= 0.0 {
        return long_side;
    }
    (width.max(height) as f32 * long_side as f32 / shown).ceil() as u32
}

fn scaled(decoder: &mut Decoder<&[u8]>, needed: u32) -> Option<(u16, u16)> {
    decoder.read_info().ok()?;
    let info = decoder.info()?;
    if !matches!(info.pixel_format, PixelFormat::L8 | PixelFormat::RGB24) {
        return None;
    }
    let (width, height) = (u32::from(info.width), u32::from(info.height));
    let longest = width.max(height);
    if longest == 0 || needed >= longest {
        return None;
    }
    let side = |stored: u32| u16::try_from((u64::from(stored) * u64::from(needed)).div_ceil(u64::from(longest)).max(1)).ok();
    decoder.scale(side(width)?, side(height)?).ok()
}

fn scaled_jpeg(bytes: &[u8], needed: u32) -> Option<RgbImage> {
    let mut decoder = Decoder::new(bytes);
    let (width, height) = scaled(&mut decoder, needed)?;
    let samples = decoder.decode().ok()?;
    let rgb = match decoder.info()?.pixel_format {
        PixelFormat::RGB24 => samples,
        PixelFormat::L8 => samples.iter().flat_map(|grey| [*grey; 3]).collect(),
        _ => return None,
    };
    RgbImage::from_raw(u32::from(width), u32::from(height), rgb)
}

fn pixels(width: u32, height: u32) -> u64 {
    u64::from(width) * u64::from(height)
}

fn fitted_bytes(width: u32, height: u32, long_side: u32) -> u64 {
    let longest = width.max(height);
    if longest <= long_side || longest == 0 {
        return pixels(width, height).saturating_mul(RGB_BYTES_PER_PIXEL);
    }
    let scaled = |side: u32| (u64::from(side) * u64::from(long_side) / u64::from(longest)).max(1);
    let (to_width, to_height) = (scaled(width), scaled(height));
    u64::from(width)
        .saturating_mul(to_height)
        .saturating_mul(FITTING_BYTES_PER_PIXEL)
        .saturating_add(to_width.saturating_mul(to_height).saturating_mul(RGB_BYTES_PER_PIXEL))
}

fn taken(decoder: &mut impl ImageDecoder) -> Orientation {
    decoder.orientation().unwrap_or(Orientation::NoTransforms)
}

fn upright((width, height): (u32, u32), taken: Orientation) -> (u32, u32) {
    match taken {
        Orientation::Rotate90 | Orientation::Rotate270 | Orientation::Rotate90FlipH | Orientation::Rotate270FlipH => (height, width),
        Orientation::NoTransforms | Orientation::Rotate180 | Orientation::FlipHorizontal | Orientation::FlipVertical => (width, height),
    }
}

impl Raster {
    pub fn decode(bytes: &[u8]) -> Result<Self, ImageError> {
        let (_, taken) = Self::seen(bytes)?;
        image::load_from_memory(bytes).map(|picture| Self::turned(picture.into_rgb8(), taken))
    }

    fn turned(pixels: RgbImage, taken: Orientation) -> Self {
        let mut picture = DynamicImage::ImageRgb8(pixels);
        picture.apply_orientation(taken);
        Self { pixels: picture.into_rgb8() }
    }

    fn seen(bytes: &[u8]) -> Result<((u32, u32), Orientation), ImageError> {
        let mut decoder = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?.into_decoder()?;
        let taken = taken(&mut decoder);
        Ok((upright(decoder.dimensions(), taken), taken))
    }

    pub fn decode_fitted(bytes: &[u8], part: Option<Rect>, long_side: u32) -> Result<Self, ImageError> {
        let ((width, height), taken) = Self::seen(bytes)?;
        let picture = match scaled_jpeg(bytes, whole_side(width, height, part, long_side)) {
            Some(pixels) => Self::turned(pixels, taken),
            None => Self::decode(bytes)?,
        };
        Ok(match part {
            Some(shares) => picture.part(shares).fitted(long_side),
            None => picture.fitted(long_side),
        })
    }

    pub fn drawing_bytes(bytes: &[u8], part: Option<Rect>, long_side: u32) -> Result<u64, ImageError> {
        let mut decoder = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?.into_decoder()?;
        let taken = taken(&mut decoder);
        let (width, height) = upright(decoder.dimensions(), taken);
        let native = u64::from(decoder.color_type().bytes_per_pixel());
        let mut jpeg = Decoder::new(bytes);
        let (decoded, (decoded_width, decoded_height)) = match scaled(&mut jpeg, whole_side(width, height, part, long_side)) {
            Some((scaled_width, scaled_height)) => {
                let progressive = jpeg.info().is_none_or(|info| !matches!(info.coding_process, CodingProcess::DctSequential));
                let coefficients = if progressive { pixels(width, height).saturating_mul(native * COEFFICIENT_BYTES_PER_SAMPLE) } else { 0 };
                let (scaled_width, scaled_height) = upright((u32::from(scaled_width), u32::from(scaled_height)), taken);
                (pixels(scaled_width, scaled_height).saturating_mul(SCALED_BYTES_PER_PIXEL).saturating_add(coefficients), (scaled_width, scaled_height))
            }
            None => (pixels(width, height).saturating_mul(native + RGB_BYTES_PER_PIXEL), (width, height)),
        };
        let turning = if taken == Orientation::NoTransforms { 0 } else { pixels(decoded_width, decoded_height).saturating_mul(RGB_BYTES_PER_PIXEL) };
        let cut = part.map_or(0, |shares| {
            let shown = shares.on_page(decoded_width as f32, decoded_height as f32);
            ((f64::from(shown.width()) * f64::from(shown.height())) as u64).saturating_mul(RGB_BYTES_PER_PIXEL)
        });
        let fitting = match part {
            Some(_) => Self::fitting_bytes(decoded_width.max(decoded_height), long_side),
            None => fitted_bytes(decoded_width, decoded_height, long_side),
        };
        Ok(decoded.saturating_add(turning).saturating_add(cut).saturating_add(fitting))
    }

    pub fn fitting_bytes(from_long_side: u32, to_long_side: u32) -> u64 {
        let to = u64::from(to_long_side.min(from_long_side));
        (u64::from(from_long_side) * to).saturating_mul(FITTING_BYTES_PER_PIXEL).saturating_add((to * to).saturating_mul(RGB_BYTES_PER_PIXEL))
    }

    pub fn dimensions(bytes: &[u8]) -> Result<(u32, u32), ImageError> {
        Self::seen(bytes).map(|(dimensions, _)| dimensions)
    }

    pub fn width(&self) -> u32 {
        self.pixels.width()
    }

    pub fn height(&self) -> u32 {
        self.pixels.height()
    }

    pub fn part(&self, shares: Rect) -> Self {
        let shown = shares.on_page(self.width() as f32, self.height() as f32);
        let (x, y) = (shown.x0.round() as u32, shown.y0.round() as u32);
        let width = (shown.width().round() as u32).min(self.width().saturating_sub(x)).max(1);
        let height = (shown.height().round() as u32).min(self.height().saturating_sub(y)).max(1);
        Self { pixels: imageops::crop_imm(&self.pixels, x, y, width, height).to_image() }
    }

    pub fn fitted(&self, long_side: u32) -> Self {
        let longest = self.width().max(self.height());
        if longest <= long_side || longest == 0 {
            return self.clone();
        }
        let scaled = |side: u32| (u64::from(side) * u64::from(long_side) / u64::from(longest)).max(1) as u32;
        Self { pixels: imageops::resize(&self.pixels, scaled(self.width()), scaled(self.height()), imageops::FilterType::Triangle) }
    }

    pub fn jpeg(&self, quality: u8) -> Result<Vec<u8>, ImageError> {
        let mut out = Vec::new();
        JpegEncoder::new_with_quality(&mut out, quality).write_image(&self.pixels, self.width(), self.height(), ExtendedColorType::Rgb8)?;
        Ok(out)
    }

    pub fn png(&self) -> Result<Vec<u8>, ImageError> {
        let mut out = Vec::new();
        PngEncoder::new(&mut out).write_image(&self.pixels, self.width(), self.height(), ExtendedColorType::Rgb8)?;
        Ok(out)
    }
}
