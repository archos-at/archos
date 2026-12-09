use crate::bulk::Failure;
use hayro::hayro_interpret::InterpreterSettings;
use hayro::hayro_syntax::{Pdf, PdfData};
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::{PixmapSettings, RenderCache, RenderSettings};
use image::codecs::jpeg::JpegEncoder;
use image::{ExtendedColorType, ImageEncoder, RgbImage, imageops};

pub fn parsed(bytes: impl Into<PdfData>) -> Result<Pdf, Failure> {
    Pdf::new(bytes).map_err(|error| format!("{error:?}").into())
}

pub fn drawn(pdf: &Pdf, number: u32, long_side: u32) -> Result<RgbImage, Failure> {
    let index = usize::try_from(number)?.checked_sub(1).ok_or("pages are counted from 1")?;
    let page = pdf.pages().get(index).ok_or("the PDF has no such page")?;
    let (width, height) = page.render_dimensions();
    let scale = long_side as f32 / width.max(height);
    let settings = PixmapSettings { x_scale: scale, y_scale: scale, bg_color: WHITE };
    let pixmap = hayro::render(page, &RenderCache::new(), &InterpreterSettings::default(), &RenderSettings::default(), &settings);
    let rgb = pixmap.data_as_u8_slice().as_chunks::<4>().0.iter().flat_map(|[red, green, blue, _]| [*red, *green, *blue]).collect();
    Ok(RgbImage::from_raw(u32::from(pixmap.width()), u32::from(pixmap.height()), rgb).ok_or("the drawn page holds no pixels")?)
}

pub fn fitted(drawn: &RgbImage, long_side: u32) -> RgbImage {
    let longest = drawn.width().max(drawn.height());
    if longest <= long_side || longest == 0 {
        return drawn.clone();
    }
    let scaled = |side: u32| (u64::from(side) * u64::from(long_side) / u64::from(longest)).max(1) as u32;
    imageops::resize(drawn, scaled(drawn.width()), scaled(drawn.height()), imageops::FilterType::Triangle)
}

pub fn jpeg(drawn: &RgbImage, quality: u8) -> Result<Vec<u8>, Failure> {
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, quality).write_image(drawn, drawn.width(), drawn.height(), ExtendedColorType::Rgb8)?;
    Ok(out)
}
