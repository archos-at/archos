use image::imageops::{self, FilterType};
use image::{Rgb, RgbImage};
use imageproc::drawing::{draw_hollow_rect_mut, draw_line_segment_mut};
use imageproc::rect::Rect as Frame;
use reader::alike::{Match, Search, Sheet};
use reader::{Linework, Pdf, Rect};
use std::time::Instant;

type Failure = Box<dyn std::error::Error>;

const USAGE: &str = "usage:
  alike render <file.pdf> <page> <long-side-px> <page.png>
  alike crop <page.png> <page-width-pt> <x0> <y0> <x1> <y1> <out.png>
  alike find <file.pdf> <page> <page.png|-> <x0> <y0> <x1> <y1> <out-prefix> [least=0.6] [tolerance=0.3] [smallest=1] [largest=1] [shown=0.8] [layer=<name>]
boxes are in page points, origin top left";
const CROP_SIDE: u32 = 1200;
const GRIDS: [f32; 5] = [10.0, 50.0, 100.0, 500.0, 1000.0];
const MOST_GRID_LINES: f32 = 12.0;
const FINE_SHARE: f32 = 5.0;
const TILE: u32 = 180;
const COLUMNS: u32 = 10;
const MOST_TILES: usize = 300;
const CONTEXT: f32 = 2.2;
const SURE: Rgb<u8> = Rgb([0, 160, 60]);
const UNSURE: Rgb<u8> = Rgb([235, 130, 0]);
const BELOW: Rgb<u8> = Rgb([220, 30, 30]);
const MARKED: Rgb<u8> = Rgb([30, 90, 230]);
const FINE: Rgb<u8> = Rgb([190, 215, 255]);
const COARSE: Rgb<u8> = Rgb([90, 140, 255]);

fn main() -> Result<(), Failure> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = args.iter().map(String::as_str).collect();
    match words.as_slice() {
        ["render", file, page, long_side, out] => render(file, page.parse()?, long_side.parse()?, out),
        ["crop", picture, width, x0, y0, x1, y1, out] => crop(picture, width.parse()?, rect(x0, y0, x1, y1)?, out),
        ["find", file, page, picture, x0, y0, x1, y1, prefix, options @ ..] => find(file, page.parse()?, picture, rect(x0, y0, x1, y1)?, prefix, options),
        _ => Err(USAGE.into()),
    }
}

fn rect(x0: &str, y0: &str, x1: &str, y1: &str) -> Result<Rect, Failure> {
    Ok(Rect { x0: x0.parse()?, y0: y0.parse()?, x1: x1.parse()?, y1: y1.parse()? })
}

fn render(file: &str, page: u32, long_side: u32, out: &str) -> Result<(), Failure> {
    let pdf = Pdf::open(std::fs::read(file)?)?;
    let started = Instant::now();
    let linework = pdf.linework(page)?;
    let read = started.elapsed().as_secs_f32();
    std::fs::write(out, pdf.render(page, long_side)?.png()?)?;
    println!(
        "{}",
        serde_json::json!({
            "page": page,
            "width_pt": linework.width,
            "height_pt": linework.height,
            "strokes": linework.strokes.len(),
            "layers": linework.layers.len(),
            "linework_s": read,
            "render_s": started.elapsed().as_secs_f32() - read,
        })
    );
    Ok(())
}

fn crop(picture: &str, page_width: f32, part: Rect, out: &str) -> Result<(), Failure> {
    let page = image::open(picture)?.into_rgb8();
    let per_point = page.width() as f32 / page_width;
    let mut cut = cut_out(&page, part, per_point, CROP_SIDE);
    let (wide, high) = (cut.width() as f32, cut.height() as f32);
    let zoom = wide / part.width().max(1.0);
    let span = part.width().max(part.height());
    let coarse = GRIDS.into_iter().find(|step| span / step <= MOST_GRID_LINES).unwrap_or(span);
    println!("grid lines every {} pt, strong every {coarse} pt", coarse / FINE_SHARE);
    for (step, colour) in [(coarse / FINE_SHARE, FINE), (coarse, COARSE)] {
        let mut x = (part.x0 / step).ceil() * step;
        while x < part.x1 {
            let at = (x - part.x0) * zoom;
            draw_line_segment_mut(&mut cut, (at, 0.0), (at, high), colour);
            x += step;
        }
        let mut y = (part.y0 / step).ceil() * step;
        while y < part.y1 {
            let at = (y - part.y0) * zoom;
            draw_line_segment_mut(&mut cut, (0.0, at), (wide, at), colour);
            y += step;
        }
    }
    cut.save(out)?;
    Ok(())
}

fn cut_out(page: &RgbImage, part: Rect, per_point: f32, long_side: u32) -> RgbImage {
    let left = (part.x0 * per_point).max(0.0) as u32;
    let top = (part.y0 * per_point).max(0.0) as u32;
    let width = ((part.width() * per_point) as u32).clamp(1, page.width().saturating_sub(left).max(1));
    let height = ((part.height() * per_point) as u32).clamp(1, page.height().saturating_sub(top).max(1));
    let cut = imageops::crop_imm(page, left, top, width, height).to_image();
    let zoom = long_side as f32 / width.max(height) as f32;
    imageops::resize(&cut, ((width as f32 * zoom) as u32).max(1), ((height as f32 * zoom) as u32).max(1), FilterType::Triangle)
}

fn option(options: &[&str], name: &str, otherwise: f32) -> Result<f32, Failure> {
    let given = options.iter().find_map(|option| option.strip_prefix(name).and_then(|rest| rest.strip_prefix('=')));
    Ok(given.map(str::parse).transpose()?.unwrap_or(otherwise))
}

fn of_layer(mut linework: Linework, options: &[&str]) -> Result<Linework, Failure> {
    if let Some(name) = options.iter().find_map(|option| option.strip_prefix("layer=")) {
        let wanted = linework.layers.iter().position(|layer| layer == name).ok_or("the page has no such layer")?;
        linework.strokes.retain(|stroke| stroke.layer.map(usize::from) == Some(wanted));
    }
    Ok(linework)
}

fn find(file: &str, page: u32, picture: &str, marked: Rect, prefix: &str, options: &[&str]) -> Result<(), Failure> {
    let usual = Search::default();
    let search = Search {
        tolerance: option(options, "tolerance", usual.tolerance)?,
        least_score: option(options, "least", usual.least_score)?,
        smallest: option(options, "smallest", usual.smallest)?,
        largest: option(options, "largest", usual.largest)?,
    };
    let shown = option(options, "shown", 0.8)?;
    let pdf = Pdf::open(std::fs::read(file)?)?;
    let started = Instant::now();
    let linework = of_layer(pdf.linework(page)?, options)?;
    let read = started.elapsed().as_secs_f32();
    let sheet = Sheet::of(&linework);
    let indexed = started.elapsed().as_secs_f32();
    let found = sheet.alike(marked, &search);
    let searched = started.elapsed().as_secs_f32();
    let pattern: Vec<_> = linework.strokes.iter().filter(|stroke| inside(marked, stroke.x0, stroke.y0) && inside(marked, stroke.x1, stroke.y1)).collect();
    println!(
        "{}",
        serde_json::json!({
            "page": page,
            "strokes": linework.strokes.len(),
            "pattern_strokes": pattern.len(),
            "found": found.len(),
            "at_least_shown": found.iter().filter(|one| one.score >= shown).count(),
            "linework_ms": read * 1000.0,
            "index_ms": (indexed - read) * 1000.0,
            "search_ms": (searched - indexed) * 1000.0,
        })
    );
    for (number, one) in found.iter().enumerate() {
        println!("{number:>3} {}", serde_json::to_string(one)?);
    }
    std::fs::write(format!("{prefix}.json"), serde_json::to_string_pretty(&found)?)?;
    if picture != "-" {
        draw(picture, &linework, marked, &found, shown, prefix)?;
    }
    Ok(())
}

fn inside(frame: Rect, x: f32, y: f32) -> bool {
    x >= frame.x0 && x <= frame.x1 && y >= frame.y0 && y <= frame.y1
}

fn colour_of(score: f32, shown: f32) -> Rgb<u8> {
    if score >= 0.9_f32.max(shown) {
        SURE
    } else if score >= shown {
        UNSURE
    } else {
        BELOW
    }
}

fn framed(picture: &mut RgbImage, bounds: Rect, per_point: f32, grow: i32, weight: i32, colour: Rgb<u8>) {
    for ring in 0..weight {
        let reach = grow + ring;
        let width = (bounds.width() * per_point) as i32 + 2 * reach;
        let height = (bounds.height() * per_point) as i32 + 2 * reach;
        let frame = Frame::at((bounds.x0 * per_point) as i32 - reach, (bounds.y0 * per_point) as i32 - reach);
        draw_hollow_rect_mut(picture, frame.of_size(width.max(1) as u32, height.max(1) as u32), colour);
    }
}

fn draw(picture: &str, linework: &Linework, marked: Rect, found: &[Match], shown: f32, prefix: &str) -> Result<(), Failure> {
    let clean = image::open(picture)?.into_rgb8();
    let per_point = clean.width() as f32 / linework.width;
    let mut page = clean.clone();
    for one in found.iter().filter(|one| one.score >= shown) {
        framed(&mut page, one.bounds, per_point, 6, 4, colour_of(one.score, shown));
    }
    framed(&mut page, marked, per_point, 12, 3, MARKED);
    page.save(format!("{prefix}-page.jpg"))?;

    let mut pattern = cut_out(&clean, marked, per_point, CROP_SIDE / 2);
    let zoom = pattern.width() as f32 / marked.width().max(1.0);
    for stroke in linework.strokes.iter().filter(|stroke| inside(marked, stroke.x0, stroke.y0) && inside(marked, stroke.x1, stroke.y1)) {
        let from = ((stroke.x0 - marked.x0) * zoom, (stroke.y0 - marked.y0) * zoom);
        let to = ((stroke.x1 - marked.x0) * zoom, (stroke.y1 - marked.y0) * zoom);
        draw_line_segment_mut(&mut pattern, from, to, BELOW);
    }
    pattern.save(format!("{prefix}-marked.png"))?;

    let tiles = found.len().min(MOST_TILES) as u32;
    let rows = tiles.div_ceil(COLUMNS).max(1);
    let mut board = RgbImage::from_pixel(COLUMNS * TILE, rows * TILE, Rgb([255, 255, 255]));
    for (number, one) in found.iter().take(MOST_TILES).enumerate() {
        let (x, y) = one.bounds.centre();
        let half = one.bounds.width().max(one.bounds.height()) * CONTEXT / 2.0;
        let around = Rect { x0: (x - half).max(0.0), y0: (y - half).max(0.0), x1: x + half, y1: y + half };
        let mut tile = cut_out(&clean, around, per_point, TILE);
        let within = Rect { x0: one.bounds.x0 - around.x0, y0: one.bounds.y0 - around.y0, x1: one.bounds.x1 - around.x0, y1: one.bounds.y1 - around.y0 };
        framed(&mut tile, within, TILE as f32 / (2.0 * half), 2, 2, colour_of(one.score, shown));
        let (column, row) = (number as u32 % COLUMNS, number as u32 / COLUMNS);
        imageops::replace(&mut board, &tile, i64::from(column * TILE), i64::from(row * TILE));
    }
    board.save(format!("{prefix}-matches.png"))?;
    Ok(())
}
