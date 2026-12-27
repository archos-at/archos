use image::codecs::jpeg::JpegEncoder;
use image::{Rgb, RgbImage};
use reader::{Pdf, Raster, Rect};
use testing::pdf::jpeg;

type Outcome = Result<(), Box<dyn std::error::Error>>;

const A3_LANDSCAPE: (f32, f32) = (1191.0, 842.0);

struct Placed {
    pixels: (u32, u32),
    at: (f32, f32),
    size: (f32, f32),
    cropped_by: f32,
}

impl Placed {
    fn drawn(&self, name: &str) -> String {
        let (x, y, width, height) = (self.at.0, self.at.1, self.size.0, self.size.1);
        let crop = self.cropped_by;
        let framed = if crop > 0.0 { format!("{} {} {} {} re W n ", x + crop, y + crop, width - 2.0 * crop, height - 2.0 * crop) } else { String::new() };
        format!("q {framed}{width} 0 0 {height} {x} {y} cm /{name} Do Q ")
    }

    fn object(&self) -> String {
        let (width, height) = self.pixels;
        let grey = "x".repeat(usize::try_from(width * height).unwrap_or_default());
        format!(
            "<< /Type /XObject /Subtype /Image /Width {width} /Height {height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Length {} >>\nstream\n{grey}\nendstream",
            grey.len()
        )
    }
}

fn sheet(size: (f32, f32), placed: &[Placed]) -> Vec<u8> {
    let names: Vec<String> = (0..placed.len()).map(|at| format!("P{at}")).collect();
    let content: String = placed.iter().zip(&names).map(|(picture, name)| picture.drawn(name)).collect();
    let resources: Vec<String> = names.iter().enumerate().map(|(at, name)| format!("/{name} {} 0 R", 5 + at)).collect();
    let mut objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_owned(),
        format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {} {}] /Resources << /XObject << {} >> >> /Contents 4 0 R >>",
            size.0,
            size.1,
            resources.join(" ")
        ),
        format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()),
    ];
    objects.extend(placed.iter().map(Placed::object));
    written(&objects)
}

fn written(objects: &[String]) -> Vec<u8> {
    let mut pdf = "%PDF-1.4\n".to_owned();
    let mut offsets = Vec::new();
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

#[test]
fn photos_cropped_one_point_inside_their_frames_count_with_the_area_they_show() -> Outcome {
    let board = sheet(
        A3_LANDSCAPE,
        &[
            Placed { pixels: (120, 72), at: (22.7, 327.5), size: (408.2, 243.6), cropped_by: 1.0 },
            Placed { pixels: (190, 84), at: (594.1, 331.9), size: (534.2, 234.6), cropped_by: 1.0 },
        ],
    );
    let page = Pdf::open(board)?.page(1)?;
    let shown = (408.2 - 2.0) * (243.6 - 2.0) + (534.2 - 2.0) * (234.6 - 2.0);
    assert_eq!(page.ink.pictures, 2);
    assert!((page.ink.picture_cover - shown / (A3_LANDSCAPE.0 * A3_LANDSCAPE.1)).abs() < 0.005, "{}", page.ink.picture_cover);
    assert_eq!(page.ink.largest_picture_long_side, 190);
    Ok(())
}

#[test]
fn a_scan_placed_larger_than_its_page_counts_with_the_part_the_page_shows() -> Outcome {
    let page_size = (585.0, 408.0);
    let scan = sheet(page_size, &[Placed { pixels: (76, 114), at: (81.8, 49.7), size: (1820.4, 2737.0), cropped_by: 0.0 }]);
    let page = Pdf::open(scan)?.page(1)?;
    let shown = (page_size.0 - 81.8) * (page_size.1 - 49.7) / (page_size.0 * page_size.1);
    assert_eq!(page.ink.pictures, 1);
    assert!((page.ink.picture_cover - shown).abs() < 0.005, "{}", page.ink.picture_cover);
    assert_eq!(page.ink.largest_picture_long_side, 114);
    Ok(())
}

#[test]
fn a_picture_its_clip_hides_whole_does_not_count() -> Outcome {
    let hidden = Placed { pixels: (40, 30), at: (100.0, 100.0), size: (200.0, 150.0), cropped_by: 0.0 };
    let content = format!("q 600 600 10 10 re W n {}Q", hidden.drawn("P0"));
    let objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_owned(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 842] /Resources << /XObject << /P0 5 0 R >> >> /Contents 4 0 R >>".to_owned(),
        format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()),
        hidden.object(),
    ];
    let page = Pdf::open(written(&objects))?.page(1)?;
    assert_eq!((page.ink.pictures, page.ink.picture_cover), (0, 0.0));
    Ok(())
}

fn photo_taken(turned: u8) -> Result<Vec<u8>, image::ImageError> {
    let corner = RgbImage::from_fn(320, 160, |x, y| if x < 160 && y < 80 { Rgb([20, 20, 20]) } else { Rgb([230, 230, 230]) });
    let mut plain = Vec::new();
    JpegEncoder::new_with_quality(&mut plain, 95).encode_image(&corner)?;
    let tag = [b"Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0".as_slice(), &[turned, 0, 0, 0, 0, 0, 0, 0]].concat();
    let length = u16::try_from(tag.len() + 2).unwrap_or_default().to_be_bytes();
    let (start, rest) = plain.split_at(2);
    Ok([start, &[0xFF, 0xE1], &length, &tag, rest].concat())
}

fn dark(picture: &Raster) -> Result<[bool; 4], image::ImageError> {
    let pixels = image::load_from_memory(&picture.png()?)?.into_rgb8();
    let (right, bottom) = (pixels.width() * 3 / 4, pixels.height() * 3 / 4);
    let (left, top) = (pixels.width() / 4, pixels.height() / 4);
    Ok([(left, top), (right, top), (left, bottom), (right, bottom)].map(|(x, y)| pixels.get_pixel(x, y).0.iter().all(|value| *value < 128)))
}

#[test]
fn a_photo_taken_with_the_camera_turned_is_shown_upright() -> Outcome {
    let (top_left, top_right) = ([true, false, false, false], [false, true, false, false]);
    let (bottom_left, bottom_right) = ([false, false, true, false], [false, false, false, true]);
    for (turned, size, corner) in [
        (1, (320, 160), top_left),
        (2, (320, 160), top_right),
        (3, (320, 160), bottom_right),
        (4, (320, 160), bottom_left),
        (5, (160, 320), top_left),
        (6, (160, 320), top_right),
        (7, (160, 320), bottom_right),
        (8, (160, 320), bottom_left),
    ] {
        let bytes = photo_taken(turned)?;
        assert_eq!(Raster::dimensions(&bytes)?, size, "orientation {turned}");
        for long_side in [320, 80] {
            let picture = Raster::decode_fitted(&bytes, None, long_side)?;
            assert_eq!((picture.width(), picture.height()), (size.0 * long_side / 320, size.1 * long_side / 320), "orientation {turned}");
            assert_eq!(dark(&picture)?, corner, "orientation {turned} at {long_side} pixels");
        }
    }
    Ok(())
}

#[test]
fn a_part_of_a_turned_photo_is_cut_from_the_upright_picture() -> Outcome {
    let bytes = photo_taken(6)?;
    let upper_right = Rect::shares(0.5, 0.0, 0.5, 0.5);
    let part = Raster::decode_fitted(&bytes, upper_right, 80)?;
    assert_eq!((part.width(), part.height()), (40, 80));
    assert_eq!(dark(&part)?, [true; 4]);
    assert!(Raster::drawing_bytes(&bytes, upper_right, 80)? > Raster::drawing_bytes(&jpeg(320, 160, true)?, upper_right, 80)?);
    Ok(())
}
