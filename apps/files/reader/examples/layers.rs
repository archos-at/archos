use reader::{Pdf, rooms};
use std::collections::BTreeMap;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let path = args.next().ok_or("usage: layers <file.pdf> <page> [keep=a,b | drop=a,b]")?;
    let number: u32 = args.next().ok_or("page number missing")?.parse()?;
    let pdf = Pdf::open(std::fs::read(&path)?)?;
    let mut linework = pdf.linework(number)?;
    let Some(choice) = args.next() else {
        let mut drawn: BTreeMap<Option<u16>, usize> = BTreeMap::new();
        for stroke in &linework.strokes {
            *drawn.entry(stroke.layer).or_default() += 1;
        }
        for (layer, strokes) in drawn {
            let name = layer.and_then(|index| linework.layers.get(usize::from(index))).map_or("(no layer)", String::as_str);
            println!("{strokes:>8}  {name}");
        }
        return Ok(());
    };
    let (keep, words) = choice.split_once('=').map(|(mode, words)| (mode == "keep", words)).ok_or("keep=… or drop=…")?;
    let words: Vec<&str> = words.split(',').collect();
    let layers = linework.layers.clone();
    linework.strokes.retain(|stroke| {
        let name = stroke.layer.and_then(|index| layers.get(usize::from(index))).map_or("", String::as_str);
        words.iter().any(|word| name.contains(word)) == keep
    });
    let found = rooms::find(&pdf.page(number)?, &linework);
    let agree = found.rooms.iter().filter(|room| room.agrees()).count();
    println!("{choice}: strokes {} stamps {} agree {} scale {:?} noted {:?}", linework.strokes.len(), found.rooms.len(), agree, found.scale, found.scale_noted);
    Ok(())
}
