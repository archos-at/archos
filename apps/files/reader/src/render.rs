use crate::geometry::Rect;
use hayro::hayro_interpret::{InterpreterSettings, TransformExt};
use hayro::hayro_syntax::page::Page;
use hayro::kurbo::Affine;
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::vello_cpu::{Pixmap, RasterizerSettings, RenderContext, Resources, TargetInit};
use hayro::{PixmapSettings, RenderCache, RenderSettings};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::{ExtendedColorType, ImageEncoder, ImageError, ImageReader, RgbImage, imageops};
use std::io::Cursor;

const MAX_SIDE: u32 = 16_000;
const FINEST: f32 = 1200.0 / 72.0;

#[derive(Debug, Clone)]
pub struct Raster {
    pixels: RgbImage,
}

pub(crate) fn render(page: &Page<'_>, long_side: u32) -> Option<Raster> {
    let (width, height) = page.render_dimensions();
    let longest = width.max(height);
    if longest <= 0.0 || long_side == 0 || long_side > MAX_SIDE {
        return None;
    }
    let scale = long_side as f32 / longest;
    let drawn = hayro::render(
        page,
        &RenderCache::new(),
        &InterpreterSettings::default(),
        &RenderSettings::default(),
        &PixmapSettings { x_scale: scale, y_scale: scale, bg_color: WHITE },
    );
    raster(&drawn)
}

pub(crate) fn render_part(page: &Page<'_>, shares: Rect, long_side: u32) -> Option<Raster> {
    let (width, height) = page.render_dimensions();
    let part = shares.on_page(width, height);
    let longest = part.width().max(part.height());
    if longest <= 0.0 || long_side == 0 || long_side > MAX_SIDE {
        return None;
    }
    let scale = (long_side as f32 / longest).min(FINEST);
    let side = |points: f32| (points * scale).round().clamp(1.0, MAX_SIDE as f32) as u16;
    let mut context = RenderContext::new(side(part.width()), side(part.height()));
    let moved = Affine::translate((-f64::from(part.x0 * scale), -f64::from(part.y0 * scale)));
    let placed = moved * Affine::scale(f64::from(scale)) * page.initial_transform(true).to_kurbo();
    hayro::render_into(page, &RenderCache::new(), &InterpreterSettings::default(), &RenderSettings::default(), &mut context, placed);
    context.flush();
    let mut drawn = Pixmap::new(context.width(), context.height());
    context.render_with(&mut drawn, &mut Resources::default(), RasterizerSettings { target_init: TargetInit::Clear(WHITE), ..Default::default() });
    raster(&drawn)
}

fn raster(drawn: &Pixmap) -> Option<Raster> {
    let (width, height) = (u32::from(drawn.width()), u32::from(drawn.height()));
    let rgb: Vec<u8> = drawn.data_as_u8_slice().as_chunks::<4>().0.iter().flat_map(|[red, green, blue, _]| [*red, *green, *blue]).collect();
    RgbImage::from_raw(width, height, rgb).map(|pixels| Raster { pixels })
}

impl Raster {
    pub fn decode(bytes: &[u8]) -> Result<Self, ImageError> {
        image::load_from_memory(bytes).map(|picture| Self { pixels: picture.into_rgb8() })
    }

    pub fn dimensions(bytes: &[u8]) -> Result<(u32, u32), ImageError> {
        ImageReader::new(Cursor::new(bytes)).with_guessed_format()?.into_dimensions()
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
