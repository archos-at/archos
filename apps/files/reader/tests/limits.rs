use reader::{Footprint, KEPT_CONTENT, LARGEST_CONTENT, MOST_PAGES, OpenError, PageError, Pdf};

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

fn pictured() -> Vec<u8> {
    written(&[
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>".to_owned(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 2384 3370] /Resources << /XObject << /Scan 5 0 R /Sheet 6 0 R >> >> >>".to_owned(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Grey 8 0 R >> >> >>".to_owned(),
        image(10_000, 14_000, "/ColorSpace /DeviceRGB"),
        "<< /Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /XObject << /Mask 7 0 R /Again 6 0 R >> >> /Length 0 >>\nstream\n\nendstream"
            .to_owned(),
        image(25_000, 25_000, "/ImageMask true"),
        image(1_000, 1_000, "/ColorSpace [/ICCBased 9 0 R]"),
        "<< /N 1 /Length 0 >>\nstream\n\nendstream".to_owned(),
    ])
}

#[test]
fn a_page_is_measured_by_its_largest_picture_decoded_whole_before_it_is_drawn() -> Outcome {
    let pdf = Pdf::open(pictured())?;
    let sheet = pdf.footprint(1)?;
    assert_eq!(sheet.largest_picture, 25_000 * 25_000 * 2, "a mask inside a form, which names itself again, is the largest");
    assert_eq!(sheet.drawn_pixels(2048), 2048 * 1449, "an A0 sheet drawn 2048 pixels high");
    assert_eq!(sheet.drawing_bytes(2048), 2048 * 1449 * 12 + 25_000 * 25_000 * 2);
    assert_eq!(pdf.footprint(2)?.largest_picture, 1_000 * 1_000 * 2, "a grey picture is decoded without colours");
    assert!(sheet.largest_picture > 10_000 * 14_000 * 4, "a colour scan is decoded in place, and the larger mask still counts");
    assert_eq!(pdf.footprint(3).err(), Some(PageError::OutOfRange(3)));
    assert_eq!(Footprint::picture(4_000, 3_000).largest_picture, 4_000 * 3_000 * 4);
    Ok(())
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
