use reader::Pdf;
use std::time::Instant;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let path = args.get(1).ok_or("usage: read <file.pdf> [pages.json]")?;
    let started = Instant::now();
    let pdf = Pdf::open(std::fs::read(path)?)?;
    let pages = pdf.pages();
    let seconds = started.elapsed().as_secs_f64();
    let read: Vec<&reader::Page> = pages.iter().flatten().collect();
    let count = |pick: fn(&reader::Block) -> usize| read.iter().flat_map(|page| &page.blocks).map(pick).sum::<usize>();
    println!(
        "{{\"pages\":{},\"failed\":{},\"glyphs\":{},\"hidden\":{},\"unmapped\":{},\"segments\":{},\"pictures\":{},\"blocks\":{},\"lines\":{},\"tables\":{},\"cells\":{},\"seconds\":{seconds:.4}}}",
        pages.len(),
        pages.len() - read.len(),
        read.iter().map(|page| page.ink.glyphs).sum::<u32>(),
        read.iter().map(|page| page.ink.hidden_glyphs).sum::<u32>(),
        read.iter().map(|page| page.ink.unmapped_glyphs).sum::<u32>(),
        read.iter().map(|page| page.ink.segments).sum::<u32>(),
        read.iter().map(|page| page.ink.pictures).sum::<u32>(),
        count(|_| 1),
        count(|block| match block {
            reader::Block::Text(text) => text.lines.len(),
            reader::Block::Table(_) => 0,
        }),
        count(|block| usize::from(matches!(block, reader::Block::Table(_)))),
        count(|block| match block {
            reader::Block::Table(table) => table.rows.iter().flatten().flatten().count(),
            reader::Block::Text(_) => 0,
        }),
    );
    if let Some(target) = args.get(2) {
        std::fs::write(target, serde_json::to_string(&read)?)?;
        let text: Vec<String> = read.iter().map(|page| format!("\u{c}page {}\n{}", page.number, page.text())).collect();
        std::fs::write(format!("{target}.txt"), text.join("\n"))?;
    }
    Ok(())
}
