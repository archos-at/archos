use image::{Rgb, RgbImage, imageops};
use imageproc::drawing::draw_line_segment_mut;
use reader::{Pdf, Rect, rooms};
use std::time::Instant;

const PICTURE_SIDE: u32 = 3000;
const CLOSE_UP_SIDE: u32 = 2000;
const AGREES: Rgb<u8> = Rgb([0, 160, 60]);
const DIFFERS: Rgb<u8> = Rgb([220, 30, 30]);
const STAMP: Rgb<u8> = Rgb([40, 90, 230]);

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let (flags, places): (Vec<String>, Vec<String>) = std::env::args().skip(1).partition(|arg| arg.starts_with("--"));
    let mut args = places.into_iter();
    let path = args.next().ok_or("usage: rooms <file.pdf> <page> [out-prefix] [x0,y0,x1,y1] [--no-layers]")?;
    let number: u32 = args.next().ok_or("page number missing")?.parse()?;
    let target = args.next();
    let close_up = args.next().map(|text| text.split(',').map(str::parse).collect::<Result<Vec<f32>, _>>()).transpose()?;
    let pdf = Pdf::open(std::fs::read(&path)?)?;
    let started = Instant::now();
    let page = pdf.page(number)?;
    let mut linework = pdf.linework(number)?;
    if flags.iter().any(|flag| flag == "--no-layers") {
        linework.strokes.iter_mut().for_each(|stroke| stroke.layer = None);
    }
    let read = started.elapsed().as_secs_f32();
    let stamps = rooms::stamps(&page, &linework);
    let noted = rooms::scale_noted(&page);
    let rough = noted.or_else(|| rooms::Sheet::drawn(&linework, None).rooms(stamps.clone(), None, None).scale);
    let sheet = rooms::Sheet::drawn(&linework, rough);
    let found = sheet.rooms(stamps.clone(), None, noted);
    let seconds = started.elapsed().as_secs_f32();
    let mut areas: Vec<(usize, f32)> = stamps.iter().map(|stamp| stamp.printed_m2).enumerate().collect();
    areas.sort_by(|a, b| a.1.total_cmp(&b.1));
    let mut swapped = stamps.clone();
    for ((index, _), (_, other)) in areas.iter().zip(areas.iter().cycle().skip(areas.len() / 2)) {
        if let Some(stamp) = swapped.get_mut(*index) {
            stamp.printed_m2 = *other;
        }
    }
    let control = sheet.rooms(swapped, found.scale, found.scale_noted);
    let tried: Vec<usize> = found.rooms.iter().filter_map(|room| room.outline.as_ref()).map(|outline| outline.tried).collect();
    println!(
        "{}",
        serde_json::json!({
            "page": number,
            "stamps": found.rooms.len(),
            "led": stamps.iter().filter(|stamp| stamp.points_at.is_some()).count(),
            "outlined": found.rooms.iter().filter(|room| room.outline.is_some()).count(),
            "agree": found.rooms.iter().filter(|room| room.agrees()).count(),
            "agree_alone": found.rooms.iter().filter(|room| room.agrees() && room.outline.as_ref().is_some_and(|outline| outline.stamps == 1)).count(),
            "control_agree": control.rooms.iter().filter(|room| room.agrees()).count(),
            "tried_mean": tried.iter().sum::<usize>() as f32 / tried.len().max(1) as f32,
            "tried_most": tried.iter().max(),
            "scale": found.scale,
            "scale_noted": found.scale_noted,
            "strokes": linework.strokes.len(),
            "read_s": read,
            "rooms_s": seconds - read,
        })
    );
    for (index, room) in found.rooms.iter().enumerate() {
        let measured = room.outline.as_ref().map(|outline| outline.measured_m2 * room.printed_m2 / outline.printed_m2);
        let shared = room.outline.as_ref().map_or(1, |outline| outline.stamps);
        let mark = if room.agrees() { "ok " } else { "-- " };
        let (x, y) = room.stamp.centre();
        println!(
            "{mark}{index:>3} {:>8.2} {:>9} tried {:>3} weakest {:.2} shared {shared} at {x:>5.0},{y:>5.0} {}{}",
            room.printed_m2,
            measured.map_or("none".to_owned(), |m2| format!("{m2:.2}")),
            room.outline.as_ref().map_or(0, |outline| outline.tried),
            room.outline.as_ref().map_or(0.0, |outline| outline.weakest),
            room.name.as_deref().unwrap_or(""),
            control.rooms.get(index).filter(|room| room.agrees()).and_then(|room| room.outline.as_ref()).map_or(String::new(), |outline| format!(
                "   CONTROL agrees: {:.2} of {:.2} stamps {} tried {} weakest {:.2}",
                outline.measured_m2, outline.printed_m2, outline.stamps, outline.tried, outline.weakest
            ))
        );
    }
    let Some(target) = target else { return Ok(()) };
    std::fs::write(format!("{target}.json"), serde_json::to_vec(&found)?)?;
    let whole = Rect { x0: 0.0, y0: 0.0, x1: page.width, y1: page.height };
    let shown = close_up.as_deref().and_then(|edges| <[f32; 4]>::try_from(edges).ok()).map_or(whole, |[x0, y0, x1, y1]| Rect { x0, y0, x1, y1 });
    let wanted = if close_up.is_some() { CLOSE_UP_SIDE } else { PICTURE_SIDE };
    let side = (wanted as f32 * page.width.max(page.height) / shown.width().max(shown.height())).min(16_000.0) as u32;
    let rendered = image::load_from_memory(&pdf.render(number, side)?.png()?)?.into_rgb8();
    let zoom = rendered.width() as f32 / page.width;
    let cell = |point: f32| (point * zoom).max(0.0) as u32;
    let mut picture = imageops::crop_imm(&rendered, cell(shown.x0), cell(shown.y0), cell(shown.width()), cell(shown.height())).to_image();
    let placed = |x: f32, y: f32| ((x - shown.x0) * zoom, (y - shown.y0) * zoom);
    for room in &found.rooms {
        let stamp = room.stamp;
        ring(&mut picture, &[placed(stamp.x0, stamp.y0), placed(stamp.x1, stamp.y0), placed(stamp.x1, stamp.y1), placed(stamp.x0, stamp.y1)], STAMP, 0);
        if let Some((x, y)) = stamps.iter().find(|stamp| stamp.bounds == room.stamp).and_then(|stamp| stamp.points_at) {
            let (centre_x, centre_y) = room.stamp.centre();
            ring(&mut picture, &[placed(centre_x, centre_y), placed(x, y)], STAMP, 1);
        }
        let Some(outline) = &room.outline else { continue };
        let corners: Vec<(f32, f32)> = outline.points.iter().map(|(x, y)| placed(*x, *y)).collect();
        ring(&mut picture, &corners, if room.agrees() { AGREES } else { DIFFERS }, 1);
    }
    picture.save(format!("{target}.png"))?;
    let (ink, cells_per_point) = sheet.seen();
    let cell = |point: f32| (point * cells_per_point).max(0.0) as u32;
    let seen = imageops::crop_imm(ink, cell(shown.x0), cell(shown.y0), cell(shown.width()), cell(shown.height())).to_image();
    let grow = (wanted as f32 / seen.width().max(seen.height()) as f32).max(1.0);
    imageops::resize(&seen, (seen.width() as f32 * grow) as u32, (seen.height() as f32 * grow) as u32, imageops::FilterType::Nearest)
        .save(format!("{target}-seen.png"))?;
    Ok(())
}

fn ring(picture: &mut RgbImage, corners: &[(f32, f32)], colour: Rgb<u8>, weight: i8) {
    for (from, to) in corners.iter().zip(corners.iter().cycle().skip(1)) {
        for shift in -weight..=weight {
            let moved = |point: &(f32, f32)| (point.0 + f32::from(shift), point.1 + f32::from(shift));
            draw_line_segment_mut(picture, moved(from), moved(to), colour);
        }
    }
}
