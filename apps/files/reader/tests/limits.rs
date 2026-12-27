use hayro::hayro_interpret::InterpreterSettings;
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::{PixmapSettings, RenderCache, RenderSettings};
use image::codecs::jpeg::JpegEncoder;
use image::{Rgb, RgbImage, imageops};
use reader::{KEPT_CONTENT, LARGEST_CONTENT, MOST_PAGES, OpenError, PageError, Pdf};
use testing::bulk::{self, READ_LONG_SIDE};
use testing::pdf::{Sheet, document, gradient, jpeg};

type Outcome = Result<(), Box<dyn std::error::Error>>;

fn written(objects: &[String]) -> Vec<u8> {
    let mut pdf = "%PDF-1.4\n".to_owned();
    let mut offsets = Vec::with_capacity(objects.len());
    for (at, object) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.push_str(&format!("{} 0 obj\n{object}\nendobj\n", at + 1));
    }
    let table_at = pdf.len();
    pdf.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1));
    for offset in offsets {
        pdf.push_str(&format!("{offset:010} 00000 n \n"));
    }
    pdf.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{table_at}\n%%EOF\n", objects.len() + 1));
    pdf.into_bytes()
}

fn pages(count: usize, content: &str) -> Vec<u8> {
    let kids: Vec<String> = (0..count).map(|page| format!("{} 0 R", page + 4)).collect();
    let mut objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        format!("<< /Type /Pages /Kids [{}] /Count {count} >>", kids.join(" ")),
        format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()),
    ];
    objects.extend((0..count).map(|_| "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 3 0 R >>".to_owned()));
    written(&objects)
}

#[test]
fn a_pdf_of_more_pages_than_any_file_may_have_is_refused_when_opened() -> Outcome {
    assert_eq!(Pdf::open(pages(MOST_PAGES + 1, "")).err(), Some(OpenError::TooManyPages(MOST_PAGES + 1)));
    assert_eq!(Pdf::open(pages(3, ""))?.page_count(), 3);
    Ok(())
}

#[test]
fn a_page_of_more_drawing_instructions_than_any_page_may_hold_is_not_read_or_drawn() -> Outcome {
    let endless = " ".repeat(LARGEST_CONTENT + 1);
    let pdf = Pdf::open(pages(1, &endless))?;
    assert_eq!(pdf.page(1).err(), Some(PageError::TooMuchContent(1)));
    assert_eq!(pdf.render(1, 200).err(), Some(PageError::TooMuchContent(1)));
    assert!(pdf.pages().iter().all(|page| page.as_ref().err() == Some(&PageError::TooMuchContent(1))));
    assert!(Pdf::open(pages(1, "0 0 m 10 10 l S"))?.page(1).is_ok());
    Ok(())
}

fn image(width: u32, height: u32, look: &str) -> String {
    format!("<< /Type /XObject /Subtype /Image /Width {width} /Height {height} {look} /BitsPerComponent 8 /Length 0 >>\nstream\n\nendstream")
}

fn scanned(looks: &[&str]) -> Vec<u8> {
    let content = "q 2384 0 0 3370 0 0 cm /Scan Do Q";
    let kids: Vec<String> = (0..looks.len()).map(|page| format!("{} 0 R", 4 + page * 2)).collect();
    let mut objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        format!("<< /Type /Pages /Kids [{}] /Count {} >>", kids.join(" "), looks.len()),
        format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()),
    ];
    for (page, look) in looks.iter().enumerate() {
        let picture = 5 + page * 2;
        objects.push(format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 2384 3370] /Resources << /XObject << /Scan {picture} 0 R >> >> /Contents 3 0 R >>"));
        objects.push(image(10_000, 14_000, look));
    }
    written(&objects)
}

#[test]
fn a_page_is_measured_by_the_pictures_it_draws_decoded_whole_before_it_is_drawn() -> Outcome {
    let pdf = Pdf::open(scanned(&["/ColorSpace /DeviceRGB", "/ColorSpace /DeviceGray", "/ColorSpace /DeviceCMYK"]))?;
    let (colour, grey, cmyk) = (pdf.footprint(1)?.drawing(2048), pdf.footprint(2)?.drawing(2048), pdf.footprint(3)?.drawing(2048));
    assert!(colour > 10_000 * 14_000 * 3, "a colour scan decodes to three bytes a pixel before the renderer scales it: {colour}");
    assert!(grey < colour, "a grey scan decodes without colours: {grey} against {colour}");
    assert!(cmyk > colour, "a CMYK scan is converted to RGB beside its own samples: {cmyk} against {colour}");
    let blank = Pdf::open(pages(1, ""))?.footprint(1)?;
    assert!(blank.drawing(2048) < colour / 10, "a page with nothing on it claims its canvas: {}", blank.drawing(2048));
    assert_eq!(blank.bands(2048), 1);
    assert_eq!(pdf.footprint(4).err(), Some(PageError::OutOfRange(4)));
    Ok(())
}

#[test]
fn a_colour_key_is_measured_by_the_samples_the_renderer_unpacks_to_find_it() -> Outcome {
    let pdf = Pdf::open(scanned(&["/ColorSpace /DeviceRGB", "/ColorSpace /DeviceRGB /Mask [250 255 250 255 250 255]"]))?;
    let (plain, keyed) = (pdf.footprint(1)?.drawing(2048), pdf.footprint(2)?.drawing(2048));
    let unpacked = 10_000 * 14_000 * (3 * 2 + 1);
    assert!(keyed >= plain + unpacked, "a colour key unpacks every sample to two bytes and keeps a mask beside them: {keyed} against {plain}");
    Ok(())
}

#[test]
fn a_sheet_of_heavy_linework_is_drawn_in_bands_into_the_same_picture() -> Outcome {
    let bytes = document(&[bulk::cad_drawing()])?;
    let pdf = Pdf::open(bytes.clone())?;
    let footprint = pdf.footprint(1)?;
    assert!(footprint.bands(READ_LONG_SIDE) > 1, "{footprint:?}");
    let banded = image::load_from_memory(&pdf.render_measured(1, &footprint, None, READ_LONG_SIDE)?.png()?)?.into_rgb8();
    let (differing, shared) = differing_from_whole(bytes, &banded, READ_LONG_SIDE, 8)?;
    assert!(differing * 1000 <= shared, "{differing} of {shared} pixels differ from the page drawn whole");
    Ok(())
}

#[test]
fn a_photo_far_finer_than_it_is_drawn_is_decoded_at_the_size_it_is_drawn_and_looks_the_same() -> Outcome {
    const A3_LANDSCAPE: (f32, f32) = (1191.0, 842.0);
    const PIXELS: (u32, u32) = (6_000, 4_000);
    const LONG_SIDE: u32 = 1024;
    let bytes = document(&[Sheet::white_keyed(&gradient(PIXELS.0, PIXELS.1)?, PIXELS, A3_LANDSCAPE)])?;
    let pdf = Pdf::open(bytes.clone())?;
    let footprint = pdf.footprint(1)?;
    let whole = u64::from(PIXELS.0) * u64::from(PIXELS.1) * 3;
    assert!(footprint.drawing(LONG_SIDE) < whole, "a quarter of the photo covers the page at this size: {} of {whole} bytes", footprint.drawing(LONG_SIDE));
    let drawn = image::load_from_memory(&pdf.render_measured(1, &footprint, None, LONG_SIDE)?.png()?)?.into_rgb8();
    let (differing, shared) = differing_from_whole(bytes, &drawn, LONG_SIDE, 12)?;
    assert!(differing * 100 <= shared, "{differing} of {shared} pixels differ from the page drawn from the whole photo");
    let blank = drawn.pixels().filter(|pixel| pixel.0.iter().all(|value| *value > 240)).count();
    let pixels = u64::from(drawn.width()) * u64::from(drawn.height());
    assert!(u64::try_from(blank)? * 10 < pixels, "the photo is drawn, not left out: {blank} of {pixels} pixels are blank");
    Ok(())
}

fn grainy(width: u32, height: u32, quality: u8) -> Result<Vec<u8>, image::ImageError> {
    let mut seed = 0x2545_F491_u32;
    let grains = RgbImage::from_fn(width / 4, height / 4, |_, _| {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        Rgb([90 + (seed % 60) as u8; 3])
    });
    let photo = imageops::resize(&grains, width, height, imageops::FilterType::Triangle);
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, quality).encode_image(&photo)?;
    Ok(out)
}

fn blank_share(drawn: &RgbImage) -> f64 {
    let blank = drawn.pixels().filter(|pixel| pixel.0.iter().all(|value| *value > 240)).count();
    blank as f64 / drawn.pixels().len() as f64
}

#[test]
fn a_photo_kept_in_few_bytes_is_drawn_when_a_smaller_copy_at_full_quality_needs_more() -> Outcome {
    const A3_LANDSCAPE: (f32, f32) = (1191.0, 842.0);
    const LONG_SIDE: u32 = 1024;
    for (pixels, quality) in [((2_400, 1_600), 12), ((64, 48), 1)] {
        let photo = grainy(pixels.0, pixels.1, quality)?;
        let half = image::load_from_memory(&photo)?.resize_exact(pixels.0 / 2, pixels.1 / 2, imageops::FilterType::Triangle);
        let mut copied = Vec::new();
        JpegEncoder::new_with_quality(&mut copied, 90).encode_image(&half)?;
        assert!(copied.len() > photo.len(), "half the pixels at full quality are to need more than the {} bytes of the photo: {}", photo.len(), copied.len());
        let shown = (pixels.0 as f32 / 2_400.0 * A3_LANDSCAPE.0, pixels.1 as f32 / 1_600.0 * A3_LANDSCAPE.1);
        let sheet = Sheet::white_keyed(&photo, pixels, A3_LANDSCAPE).drawn_at([shown.0, 0.0, 0.0, shown.1, 0.0, A3_LANDSCAPE.1 - shown.1]);
        let pdf = Pdf::open(document(&[sheet])?)?;
        let drawn = image::load_from_memory(&pdf.render_measured(1, &pdf.footprint(1)?, None, LONG_SIDE)?.png()?)?.into_rgb8();
        let photo_on_page = imageops::crop_imm(&drawn, 0, 0, drawn.width() * pixels.0 / 2_400, drawn.height() * pixels.1 / 1_600).to_image();
        assert!(blank_share(&photo_on_page) < 0.1, "the photo of {pixels:?} pixels is left out: {} of its place is blank", blank_share(&photo_on_page));
    }
    Ok(())
}

#[test]
fn a_photo_drawn_far_larger_than_its_page_is_decoded_at_a_fraction_of_its_pixels_that_any_pod_holds() -> Outcome {
    const A3_LANDSCAPE: (f32, f32) = (1191.0, 842.0);
    const SIDE: u16 = 12_000;
    let mut header = jpeg(16, 16, true)?;
    let frame = header.windows(2).position(|marker| *marker == [0xFF, 0xC0]).ok_or("the JPEG has no baseline frame")?;
    let [high, low] = SIDE.to_be_bytes();
    header.get_mut(frame + 5..frame + 9).ok_or("the frame header is cut short")?.copy_from_slice(&[high, low, high, low]);
    let pixels = (u32::from(SIDE), u32::from(SIDE));
    let sheet = Sheet::white_keyed(&header, pixels, A3_LANDSCAPE).drawn_at([11_910.0, 0.0, 0.0, 11_910.0, -5_000.0, -3_000.0]);
    let footprint = Pdf::open(document(&[sheet])?)?.footprint(1)?;
    let whole = u64::from(SIDE) * u64::from(SIDE) * 3;
    assert!(footprint.drawing(READ_LONG_SIDE) < whole / 2, "{} bytes against {whole} for the photo decoded whole", footprint.drawing(READ_LONG_SIDE));
    Ok(())
}

fn differing_from_whole(bytes: Vec<u8>, drawn: &RgbImage, long_side: u32, by: u8) -> Result<(u64, u64), Box<dyn std::error::Error>> {
    let parsed = hayro::hayro_syntax::Pdf::new(bytes).map_err(|error| format!("{error:?}"))?;
    let page = parsed.pages().first().ok_or("the PDF has no page")?;
    let (width, height) = page.render_dimensions();
    let scale = long_side as f32 / width.max(height);
    let settings = PixmapSettings { x_scale: scale, y_scale: scale, bg_color: WHITE };
    let whole = hayro::render(page, &RenderCache::new(), &InterpreterSettings::default(), &RenderSettings::default(), &settings);
    let (shared_width, shared_height) = (drawn.width().min(u32::from(whole.width())), drawn.height().min(u32::from(whole.height())));
    let whole_width = usize::from(whole.width());
    let whole_pixels = whole.data_as_u8_slice().as_chunks::<4>().0;
    let mut differing = 0_u64;
    for y in 0..shared_height {
        for x in 0..shared_width {
            let [red, green, blue] = drawn.get_pixel(x, y).0;
            let at = y as usize * whole_width + x as usize;
            let [whole_red, whole_green, whole_blue, _] = whole_pixels.get(at).copied().ok_or("the whole page is smaller than it says")?;
            if red.abs_diff(whole_red).max(green.abs_diff(whole_green)).max(blue.abs_diff(whole_blue)) > by {
                differing += 1;
            }
        }
    }
    Ok((differing, u64::from(shared_width) * u64::from(shared_height)))
}

#[test]
fn pages_holding_more_drawing_instructions_than_are_kept_at_once_are_still_each_read() -> Outcome {
    let large = " ".repeat(KEPT_CONTENT / 2 + 1);
    let read = Pdf::open(pages(5, &format!("0 0 m 10 10 l S{large}")))?.pages();
    assert_eq!(
        read.iter().map(|page| page.as_ref().map(|page| (page.number, page.ink.segments)).ok()).collect::<Vec<_>>(),
        (1..=5).map(|number| Some((number, 1))).collect::<Vec<_>>()
    );
    Ok(())
}
