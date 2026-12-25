use flate2::Compression;
use flate2::write::ZlibEncoder;
use image::codecs::jpeg::JpegEncoder;
use image::{GenericImageView, Luma, Rgb, RgbImage};
use std::io::Write;
use std::marker::PhantomData;

pub fn of(pages: &[(&str, usize)]) -> Vec<u8> {
    let contents: Vec<String> = pages
        .iter()
        .map(|(text, strokes)| {
            let lines: Vec<String> = text.lines().map(|line| format!("({line}) Tj T*")).collect();
            let drawn: Vec<String> = (0..*strokes).map(|stroke| format!("{} 100 m {} 600 l S", 60 + stroke % 500, 61 + stroke % 500)).collect();
            format!("BT /F1 12 Tf 14 TL 72 720 Td {} ET {}", lines.join(" "), drawn.join(" "))
        })
        .collect();
    of_contents(&contents)
}

pub fn of_contents(pages: &[String]) -> Vec<u8> {
    let kids: Vec<String> = (0..pages.len()).map(|at| format!("{} 0 R", 4 + 2 * at)).collect();
    let mut objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        format!("<< /Type /Pages /Kids [{}] /Count {} >>", kids.join(" "), pages.len()),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_owned(),
    ];
    for (at, content) in pages.iter().enumerate() {
        objects.push(format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {} 0 R >>", 5 + 2 * at));
        objects.push(format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()));
    }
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

const A4: (f32, f32) = (595.0, 842.0);
const PATH_SEGMENTS: usize = 500;
const STEP: f32 = 8.0;

#[derive(Debug, Clone, PartialEq)]
pub struct Sheet {
    width: f32,
    height: f32,
    content: Vec<u8>,
    pictures: Vec<Vec<u8>>,
}

impl Sheet {
    pub fn text(lines: usize) -> Self {
        let shown: Vec<String> = (0..lines).map(|line| format!("(Grundriss Erdgeschoss Zeile {line} Massstab 1:100) Tj T*")).collect();
        let content = format!("BT /F1 11 Tf 14 TL 56 780 Td {} ET", shown.join(" "));
        Self { width: A4.0, height: A4.1, content: content.into_bytes(), pictures: Vec::new() }
    }

    pub fn scan(pixels: (u32, u32), page: (f32, f32), colour: bool) -> Result<Self, image::ImageError> {
        let space = if colour { "/DeviceRGB" } else { "/DeviceGray" };
        Ok(Self::photo(&jpeg(pixels.0, pixels.1, colour)?, pixels, page, space))
    }

    pub fn white_keyed(jpeg: &[u8], pixels: (u32, u32), page: (f32, f32)) -> Self {
        Self::photo(jpeg, pixels, page, "/DeviceRGB /Mask [255 255 255 255 255 255]")
    }

    pub fn drawn_at(mut self, matrix: [f32; 6]) -> Self {
        let [a, b, c, d, e, f] = matrix;
        self.content = format!("q {a} {b} {c} {d} {e} {f} cm /P0 Do Q").into_bytes();
        self
    }

    fn photo(jpeg: &[u8], pixels: (u32, u32), page: (f32, f32), look: &str) -> Self {
        let picture = stream(
            &format!("/Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace {look} /BitsPerComponent 8 /Filter /DCTDecode", pixels.0, pixels.1),
            jpeg,
        );
        Self::pictured(page, picture)
    }

    pub fn bilevel_scan(pixels: (u32, u32), page: (f32, f32)) -> std::io::Result<Self> {
        let row_bytes = pixels.0.div_ceil(8) as usize;
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
        let mut row = vec![0_u8; row_bytes];
        for y in 0..pixels.1 {
            for (at, byte) in row.iter_mut().enumerate() {
                *byte = if (y / 40 + at as u32 / 5).is_multiple_of(7) { 0x00 } else { 0xFF ^ (y as u8 & 0x11) };
            }
            encoder.write_all(&row)?;
        }
        let picture = stream(
            &format!(
                "/Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode",
                pixels.0, pixels.1
            ),
            &encoder.finish()?,
        );
        Ok(Self::pictured(page, picture))
    }

    pub fn lines(segments: usize, page: (f32, f32)) -> Self {
        let paths = segments.div_ceil(PATH_SEGMENTS).max(1);
        let gap = page.1 / (paths + 1) as f32;
        let mut content = String::from("0.2 w ");
        for path in 0..paths {
            let (mut x, y) = (10.0_f32, gap * (path + 1) as f32);
            content.push_str(&format!("{x:.1} {y:.1} m "));
            for segment in 0..PATH_SEGMENTS {
                x = 10.0 + (x - 10.0 + STEP) % (page.0 - 20.0);
                let rise = if segment % 2 == 0 { gap * 0.8 } else { 0.0 };
                content.push_str(&format!("{x:.1} {:.1} l ", y + rise));
            }
            content.push_str("S\n");
        }
        Self { width: page.0, height: page.1, content: content.into_bytes(), pictures: Vec::new() }
    }

    fn pictured(page: (f32, f32), picture: Vec<u8>) -> Self {
        let content = format!("q {} 0 0 {} 0 0 cm /P0 Do Q", page.0, page.1);
        Self { width: page.0, height: page.1, content: content.into_bytes(), pictures: vec![picture] }
    }
}

pub fn document(sheets: &[Sheet]) -> std::io::Result<Vec<u8>> {
    let mut placed = Vec::with_capacity(sheets.len());
    let mut next = 4;
    for sheet in sheets {
        placed.push(next);
        next += 2 + sheet.pictures.len();
    }
    let kids: Vec<String> = placed.iter().map(|page| format!("{page} 0 R")).collect();
    let mut objects = vec![
        b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
        format!("<< /Type /Pages /Kids [{}] /Count {} >>", kids.join(" "), sheets.len()).into_bytes(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_vec(),
    ];
    for (sheet, page) in sheets.iter().zip(placed) {
        let pictures: Vec<String> = (0..sheet.pictures.len()).map(|at| format!("/P{at} {} 0 R", page + 2 + at)).collect();
        objects.push(
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {} {}] /Resources << /Font << /F1 3 0 R >> /XObject << {} >> >> /Contents {} 0 R >>",
                sheet.width,
                sheet.height,
                pictures.join(" "),
                page + 1
            )
            .into_bytes(),
        );
        objects.push(stream("/Filter /FlateDecode", &deflated(&sheet.content)?));
        objects.extend(sheet.pictures.iter().cloned());
    }
    Ok(written(&objects))
}

pub fn jpeg(width: u32, height: u32, colour: bool) -> Result<Vec<u8>, image::ImageError> {
    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut out, 75);
    if colour {
        encoder.encode_image(&Paper::<Rgb<u8>> { width, height, ink: PhantomData })?;
    } else {
        encoder.encode_image(&Paper::<Luma<u8>> { width, height, ink: PhantomData })?;
    }
    Ok(out)
}

pub fn gradient(width: u32, height: u32) -> Result<Vec<u8>, image::ImageError> {
    let across = |at: u32, of: u32| u8::try_from(u64::from(at) * 255 / u64::from(of.max(1))).unwrap_or(u8::MAX);
    let picture = RgbImage::from_fn(width, height, |x, y| Rgb([across(x, width), across(y, height), 128]));
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, 90).encode_image(&picture)?;
    Ok(out)
}

#[derive(Debug, Clone, Copy)]
struct Paper<P> {
    width: u32,
    height: u32,
    ink: PhantomData<P>,
}

fn shade(x: u32, y: u32) -> u8 {
    if x % 97 < 2 || y % 89 < 2 { 20 } else { 200_u32.wrapping_add((x / 13) ^ (y / 11)) as u8 }
}

impl GenericImageView for Paper<Rgb<u8>> {
    type Pixel = Rgb<u8>;

    fn dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    fn get_pixel(&self, x: u32, y: u32) -> Rgb<u8> {
        let ink = shade(x, y);
        Rgb([ink, ink.wrapping_add(60), 255 - ink])
    }
}

impl GenericImageView for Paper<Luma<u8>> {
    type Pixel = Luma<u8>;

    fn dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    fn get_pixel(&self, x: u32, y: u32) -> Luma<u8> {
        Luma([shade(x, y)])
    }
}

fn deflated(bytes: &[u8]) -> std::io::Result<Vec<u8>> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(bytes)?;
    encoder.finish()
}

fn stream(dict: &str, data: &[u8]) -> Vec<u8> {
    let mut object = format!("<< {dict} /Length {} >>\nstream\n", data.len()).into_bytes();
    object.extend_from_slice(data);
    object.extend_from_slice(b"\nendstream");
    object
}

fn written(objects: &[Vec<u8>]) -> Vec<u8> {
    let mut pdf = b"%PDF-1.7\n".to_vec();
    let mut offsets = Vec::with_capacity(objects.len());
    for (at, object) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.extend_from_slice(format!("{} 0 obj\n", at + 1).as_bytes());
        pdf.extend_from_slice(object);
        pdf.extend_from_slice(b"\nendobj\n");
    }
    let table_at = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).as_bytes());
    for offset in offsets {
        pdf.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
    }
    pdf.extend_from_slice(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{table_at}\n%%EOF\n", objects.len() + 1).as_bytes());
    pdf
}
