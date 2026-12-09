use reader::{LARGEST_CONTENT, MOST_PAGES, OpenError, PageError, Pdf};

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
