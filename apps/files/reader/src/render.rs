use hayro::hayro_interpret::InterpreterSettings;
use hayro::hayro_syntax::page::Page;
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::{PixmapSettings, RenderCache, RenderSettings};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::{ExtendedColorType, ImageEncoder, ImageError, RgbImage, imageops};

const MAX_SIDE: u32 = 16_000;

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
    let (width, height) = (u32::from(drawn.width()), u32::from(drawn.height()));
    let rgb: Vec<u8> = drawn.data_as_u8_slice().as_chunks::<4>().0.iter().flat_map(|[red, green, blue, _]| [*red, *green, *blue]).collect();
    RgbImage::from_raw(width, height, rgb).map(|pixels| Raster { pixels })
}

impl Raster {
    pub fn decode(bytes: &[u8]) -> Result<Self, ImageError> {
        image::load_from_memory(bytes).map(|picture| Self { pixels: picture.into_rgb8() })
    }

    pub fn width(&self) -> u32 {
        self.pixels.width()
    }

    pub fn height(&self) -> u32 {
        self.pixels.height()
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
