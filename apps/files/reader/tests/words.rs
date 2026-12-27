use reader::{PageError, Pdf, Raster, Rect, SMALLEST_PART, Word};

type Outcome = Result<(), Box<dyn std::error::Error>>;

const A1: (f32, f32) = (2384.0, 1684.0);
const A4: (f32, f32) = (595.0, 842.0);
const A0: (f32, f32) = (2384.0, 3370.0);

fn pdf(size: (f32, f32), rotate: u16, content: &str) -> Vec<u8> {
    pdf_with(size, &format!("/Rotate {rotate}"), content)
}

fn pdf_with(size: (f32, f32), entries: &str, content: &str) -> Vec<u8> {
    written(&[
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [4 0 R] /Count 1 >>".to_owned(),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_owned(),
        format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {} {}] {entries} /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>", size.0, size.1),
        stream(content),
    ])
}

fn stream(content: &str) -> String {
    format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len())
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

fn text(x: f32, y: f32, size: f32, text: &str) -> String {
    format!("BT /F1 {size} Tf {x} {y} Td ({text}) Tj ET")
}

fn sheet() -> Vec<u8> {
    let printed =
        [text(1000.0, 800.0, 10.0, "2,38"), text(1020.0, 804.0, 6.0, "5"), text(1400.0, 800.0, 10.0, "Wohnen 23,45 m2"), text(200.0, 100.0, 14.0, "M 1:100")];
    pdf(A1, 0, &printed.join(" "))
}

fn red_corner(size: (f32, f32), rotate: u16) -> Vec<u8> {
    pdf(size, rotate, &format!("1 0 0 rg 0 {} {} {} re f", size.1 * 0.75, size.0 * 0.25, size.1 * 0.25))
}

fn shares(x: f32, y: f32, width: f32, height: f32) -> Result<Rect, &'static str> {
    Rect::shares(x, y, width, height).ok_or("no part of a page")
}

fn around(word: &Word, reach: f32) -> Result<Rect, &'static str> {
    shares((word.x - reach) / A1.0, (word.y - reach) / A1.1, 2.0 * reach / A1.0, 2.0 * reach / A1.1)
}

fn texts(words: &[Word]) -> Vec<&str> {
    words.iter().map(|word| word.text.as_str()).collect()
}

fn pixel(jpeg: &[u8], x: u32, y: u32) -> Result<[u8; 3], image::ImageError> {
    Ok(image::load_from_memory(jpeg)?.into_rgb8().get_pixel(x, y).0)
}

fn red(pixel: [u8; 3]) -> bool {
    pixel[0] > 200 && pixel[1] < 60 && pixel[2] < 60
}

fn white(pixel: [u8; 3]) -> bool {
    pixel.iter().all(|shade| *shade > 200)
}

#[test]
fn a_page_answers_every_printed_figure_with_the_place_of_its_centre() -> Outcome {
    let words = Pdf::open(sheet())?.words(1, None)?;
    assert_eq!((words.width, words.height, words.printed, words.widened), (A1.0, A1.1, 3, false));
    let mut read = texts(&words.words);
    read.sort_unstable();
    assert_eq!(read, ["2,38⁵", "M 1:100", "Wohnen 23,45 m2"]);
    let figure = words.words.iter().find(|word| word.text == "2,38⁵").ok_or("the figure is missing")?;
    assert!((figure.x - 1010.0).abs() < 4.0 && (figure.y - (A1.1 - 803.0)).abs() < 4.0, "{figure:?}");
    assert_eq!((figure.size, figure.turn), (10.0, 0));
    Ok(())
}

#[test]
fn a_part_answers_the_figures_whose_centre_lies_in_it_and_counts_the_whole_page() -> Outcome {
    let pdf = Pdf::open(sheet())?;
    let whole = pdf.words(1, None)?;
    let figure = whole.words.iter().find(|word| word.text == "2,38⁵").ok_or("the figure is missing")?;
    let near = pdf.words(1, Some(around(figure, 60.0)?))?;
    assert_eq!((texts(&near.words), near.printed, near.widened), (vec!["2,38⁵"], 3, false));
    let cutting = shares(950.0 / A1.0, (A1.1 - 830.0) / A1.1, 470.0 / A1.0, 50.0 / A1.1)?;
    assert_eq!(texts(&pdf.words(1, Some(cutting))?.words), ["2,38⁵"], "a figure the edge cuts is left out whole");
    let empty = pdf.words(1, Some(shares(0.0, 0.0, 0.05, 0.05)?))?;
    assert_eq!((empty.words.len(), empty.printed), (0, 3));
    Ok(())
}

#[test]
fn a_part_smaller_than_the_smallest_is_widened_about_its_centre_for_words_and_picture_alike() -> Outcome {
    let pdf = Pdf::open(sheet())?;
    let whole = pdf.words(1, None)?;
    let figure = whole.words.iter().find(|word| word.text == "2,38⁵").ok_or("the figure is missing")?;
    let tiny = shares(figure.x / A1.0, figure.y / A1.1 - 0.004, 0.0005, 0.0005)?;
    let near = pdf.words(1, Some(tiny))?;
    assert_eq!((texts(&near.words), near.widened), (vec!["2,38⁵"], true));
    let shown = tiny.on_page(A1.0, A1.1);
    assert_eq!((shown.width(), shown.height()), (SMALLEST_PART, SMALLEST_PART));
    let drawn = pdf.render_part(1, tiny, 2048)?;
    assert_eq!((drawn.width(), drawn.height()), (400, 400), "the smallest part is drawn at 1200 dots per inch, never finer");
    Ok(())
}

#[test]
fn a_page_names_its_user_unit_so_its_sheet_is_measured_true() -> Outcome {
    assert_eq!(Pdf::open(sheet())?.words(1, None)?.unit, 1.0);
    let large = Pdf::open(pdf_with(A1, "/UserUnit 2.5", &text(100.0, 100.0, 10.0, "A")))?.words(1, None)?;
    assert_eq!((large.width, large.unit), (A1.0, 2.5));
    Ok(())
}

#[test]
fn a_word_names_its_direction_clockwise_from_left_to_right_as_shown() -> Outcome {
    let upward = "BT /F1 10 Tf 0 1 -1 0 500 500 Tm (Schnitt) Tj ET";
    let words = Pdf::open(pdf(A4, 0, upward))?.words(1, None)?;
    assert_eq!(words.words.iter().map(|word| (word.text.as_str(), word.turn)).collect::<Vec<_>>(), [("Schnitt", 270)]);
    Ok(())
}

#[test]
fn a_page_without_a_text_layer_answers_no_words() -> Outcome {
    let words = Pdf::open(red_corner(A4, 0))?.words(1, None)?;
    assert_eq!((words.printed, words.words.len()), (0, 0));
    Ok(())
}

#[test]
fn a_turned_page_is_measured_and_cut_as_it_is_shown() -> Outcome {
    let pdf = Pdf::open(pdf(A1, 90, &text(100.0, 100.0, 10.0, "A")))?;
    let words = pdf.words(1, None)?;
    assert_eq!((words.width, words.height), (A1.1, A1.0));
    let drawn = Pdf::open(red_corner(A4, 90))?.render_part(1, shares(0.0, 0.0, 0.5, 0.25)?, 1024)?;
    assert!(drawn.width() > drawn.height(), "half the width of the turned page by a quarter of its height is a wide box");
    Ok(())
}

#[test]
fn a_part_of_a_turned_page_is_cut_from_the_page_as_it_is_shown() -> Outcome {
    for (rotate, x, y) in [(90, 0.75, 0.0), (180, 0.75, 0.75), (270, 0.0, 0.75)] {
        let pdf = Pdf::open(red_corner(A4, rotate))?;
        let shown = pdf.render_part(1, shares(x, y, 0.25, 0.25)?, 512)?;
        assert!(red(pixel(&shown.jpeg(90)?, shown.width() / 2, shown.height() / 2)?), "turned by {rotate}");
        let stored = pdf.render_part(1, shares(0.0, 0.0, 0.25, 0.25)?, 512)?;
        assert!(white(pixel(&stored.jpeg(90)?, stored.width() / 2, stored.height() / 2)?), "turned by {rotate}");
    }
    Ok(())
}

#[test]
fn a_part_is_drawn_as_that_corner_of_the_whole_page() -> Outcome {
    let pdf = Pdf::open(red_corner(A4, 0))?;
    let corner = pdf.render_part(1, shares(0.0, 0.0, 0.25, 0.25)?, 1024)?;
    assert_eq!(corner.width().max(corner.height()), 1024);
    let jpeg = corner.jpeg(90)?;
    assert!(red(pixel(&jpeg, corner.width() / 2, corner.height() / 2)?));
    let beside = pdf.render_part(1, shares(0.5, 0.0, 0.25, 0.25)?, 1024)?;
    assert!(white(pixel(&beside.jpeg(90)?, beside.width() / 2, beside.height() / 2)?));
    let across = pdf.render_part(1, shares(0.125, 0.125, 0.25, 0.25)?, 1024)?;
    let jpeg = across.jpeg(90)?;
    assert!(red(pixel(&jpeg, across.width() / 4, across.height() / 4)?), "the top left of the box still lies on the square");
    assert!(white(pixel(&jpeg, across.width() * 3 / 4, across.height() * 3 / 4)?), "its bottom right lies beside it");
    Ok(())
}

#[test]
fn a_part_of_a_large_sheet_fills_the_asked_long_side_and_a_missing_page_is_named() -> Outcome {
    let sheet = Pdf::open(red_corner(A0, 0))?;
    let drawn = sheet.render_part(1, shares(0.4, 0.4, 0.05, 0.05)?, 2048)?;
    assert_eq!(drawn.width().max(drawn.height()), 2048);
    assert_eq!(sheet.render_part(3, shares(0.0, 0.0, 0.5, 0.5)?, 512).err(), Some(PageError::OutOfRange(3)));
    assert_eq!(sheet.words(3, None).err(), Some(PageError::OutOfRange(3)));
    Ok(())
}

#[test]
fn a_part_of_a_picture_is_cut_from_its_pixels_and_widened_like_a_page() -> Outcome {
    let mut pixels = image::RgbImage::from_pixel(400, 200, image::Rgb([255, 255, 255]));
    for (x, y) in (0..100).flat_map(|x| (0..50).map(move |y| (x, y))) {
        pixels.put_pixel(x, y, image::Rgb([255, 0, 0]));
    }
    let mut png = Vec::new();
    image::DynamicImage::ImageRgb8(pixels).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)?;
    let picture = Raster::decode(&png)?;
    let corner = picture.part(shares(0.0, 0.0, 0.25, 0.25)?);
    assert_eq!((corner.width(), corner.height()), (100, 50));
    assert!(red(pixel(&corner.jpeg(90)?, 50, 25)?));
    let beside = picture.part(shares(0.5, 0.5, 0.25, 0.25)?);
    assert!(white(pixel(&beside.jpeg(90)?, 50, 25)?));
    let tiny = picture.part(shares(0.5, 0.5, 0.001, 0.001)?);
    assert_eq!((tiny.width(), tiny.height()), (24, 24));
    Ok(())
}

#[test]
fn a_part_lies_within_the_page_or_is_none() {
    assert!(Rect::shares(0.9, 0.1, 0.2, 0.2).is_none());
    assert!(Rect::shares(0.1, 0.1, 0.0, 0.2).is_none());
    assert!(Rect::shares(-0.1, 0.1, 0.2, 0.2).is_none());
    assert!(Rect::shares(f32::NAN, 0.1, 0.2, 0.2).is_none());
    assert_eq!(Rect::shares(0.75, 0.75, 0.25, 0.25), Some(Rect { x0: 0.75, y0: 0.75, x1: 1.0, y1: 1.0 }));
}

#[test]
fn a_control_character_a_font_maps_its_glyph_to_is_no_text_and_a_glyph_of_nothing_else_counts_unmapped() -> Outcome {
    let to_unicode = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def /CMapType 2 def
1 begincodespacerange <00> <FF> endcodespacerange
3 beginbfchar <41> <0003> <42> <0042> <43> <00430000> endbfchar
endcmap CMapName currentdict /CMap defineresource pop end end";
    let pdf = written(&[
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [4 0 R] /Count 1 >>".to_owned(),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>".to_owned(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>".to_owned(),
        stream(&text(100.0, 700.0, 12.0, "ABC")),
        stream(to_unicode),
    ]);
    let page = Pdf::open(pdf)?.page(1)?;
    assert_eq!(page.text(), "BC");
    assert_eq!((page.ink.glyphs, page.ink.unmapped_glyphs), (2, 1));
    Ok(())
}
