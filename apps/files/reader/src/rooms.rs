use crate::geometry::Rect;
use crate::pdf::{Linework, Stroke};
use crate::{Block, Line, Page};
use image::{GrayImage, ImageBuffer, Luma};
use imageproc::contours::{BorderType, find_contours};
use imageproc::distance_transform::Norm;
use imageproc::drawing::draw_line_segment_mut;
use imageproc::geometry::approximate_polygon_dp;
use imageproc::morphology::close;
use imageproc::point::Point;
use imageproc::region_labelling::{Connectivity, connected_components};
use serde::Serialize;
use std::collections::HashMap;

const METRES_PER_POINT: f32 = 0.0254 / 72.0;
const MAX_CELLS: f32 = 12_000_000.0;
const MAX_CELLS_PER_POINT: f32 = 4.0;
const MAX_ROOM_SHARE: f32 = 0.25;
const MAX_STAGES: usize = 128;
const AGREES_WITHIN: f32 = 0.03;
const AGREES_WITHIN_M2: f32 = 0.1;
const NOTED_SCALE_LEAD: f32 = 1.0;
const MIN_ROOMS_FOR_SCALE: f32 = 3.0;
const MAX_GROUP: usize = 6;
const FAINT: f32 = 0.85;
const DARK: f32 = 0.25;
const WALL_PEN_SHARE: f32 = 0.05;
const WALL_PEN_SLACK: f32 = 0.8;
const THIN_POINTS: f32 = 1.0;
const POCKET: f32 = 0.5;
const DOOR_METRES: f32 = 1.3;
const WALL_METRES: f32 = 0.6;
const NAME_REACH: f32 = 2.5;
const LEADER_STARTS_WITHIN: f32 = 1.5;
const LEADER_LEAVES_BY: f32 = 4.0;
const LEADER_END_CLEAR: f32 = 0.5;
const LEADER_DOT: f32 = 2.5;
const JOINED_POINTS: f32 = 0.05;
const DASH_GAP_POINTS: f32 = 3.0;
const DASH_POINTS: f32 = 15.0;
const CURVE_TURNS: std::ops::RangeInclusive<f32> = 1.0..=35.0;
const OUTLINE_TOLERANCE: f64 = 1.5;
const WALL_LAYERS: [&str; 6] = ["wand", "wänd", "wall", "mauer", "stütze", "column"];
const NOTE_LAYERS: [&str; 12] = ["maß", "bemass", "dimension", "achse", "axis", "raster", "grid", "text", "schnitt", "etikett", "raum", "room"];
const FREE: Luma<u8> = Luma([255]);
const WEAK: Luma<u8> = Luma([160]);
const DOOR: Luma<u8> = Luma([90]);
const STRONG: Luma<u8> = Luma([0]);
const GAP: Luma<u8> = Luma([200]);
const SHUT: Luma<u8> = Luma([100]);

type Labels = ImageBuffer<Luma<u32>, Vec<u32>>;

#[derive(Debug, Clone, Serialize)]
pub struct Room {
    pub name: Option<String>,
    pub printed_m2: f32,
    pub stamp: Rect,
    pub outline: Option<Outline>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Outline {
    pub points: Vec<(f32, f32)>,
    pub measured_m2: f32,
    pub printed_m2: f32,
    pub stamps: usize,
    pub tried: usize,
    pub weakest: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct Rooms {
    pub rooms: Vec<Room>,
    pub scale: Option<f32>,
    pub scale_noted: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Stamp {
    pub name: Option<String>,
    pub printed_m2: f32,
    pub bounds: Rect,
    pub points_at: Option<(f32, f32)>,
}

impl Room {
    pub fn agrees(&self) -> bool {
        self.outline.as_ref().is_some_and(|outline| agrees(outline.measured_m2, outline.printed_m2))
    }
}

fn agrees(measured_m2: f32, printed_m2: f32) -> bool {
    (measured_m2 - printed_m2).abs() <= (AGREES_WITHIN * printed_m2).max(AGREES_WITHIN_M2)
}

pub fn find(page: &Page, linework: &Linework) -> Rooms {
    let (stamps, noted) = (stamps(page, linework), scale_noted(page));
    let rough = noted.or_else(|| Sheet::drawn(linework, None).rooms(stamps.clone(), None, None).scale);
    Sheet::drawn(linework, rough).rooms(stamps, None, noted)
}

#[derive(Debug, Clone, Copy)]
struct Region {
    cells: u32,
    faces: u32,
    reach: [u32; 4],
}

impl Region {
    const NONE: Self = Self { cells: 0, faces: 0, reach: [u32::MAX, u32::MAX, 0, 0] };

    fn size(self) -> f32 {
        self.cells as f32 + self.faces as f32 / 2.0
    }
}

#[derive(Debug)]
pub struct Sheet {
    cells_per_point: f32,
    ink: GrayImage,
    labels: Labels,
    regions: Vec<Region>,
    beside: Vec<Vec<(u32, u32)>>,
    walled: Vec<Region>,
    walled_in: Vec<u32>,
}

#[derive(Debug, Clone, Copy)]
enum Shape {
    Walled(u32),
    Grown(usize),
}

#[derive(Debug, Clone, Copy)]
struct Candidate {
    shape: Shape,
    size: f32,
    printed_m2: f32,
    stamps: usize,
    weakest: f32,
}

#[derive(Debug)]
struct Ladder {
    members: Vec<u32>,
    steps: Vec<Candidate>,
}

type Printed = HashMap<u32, (f32, usize)>;

impl Sheet {
    pub fn drawn(linework: &Linework, rough_scale: Option<f32>) -> Self {
        let cells_per_point = (MAX_CELLS / (linework.width * linework.height).max(1.0)).sqrt().min(MAX_CELLS_PER_POINT);
        let wide = (linework.width * cells_per_point).ceil() as u32 + 2;
        let high = (linework.height * cells_per_point).ceil() as u32 + 2;
        let mut ink = GrayImage::from_pixel(wide, high, FREE);
        let stops = Stops::of(linework);
        for strength in [WEAK, STRONG] {
            for (_, stroke) in linework.strokes.iter().enumerate().filter(|(index, stroke)| stops.strength(*index, stroke) == Some(strength)) {
                draw(&mut ink, stroke, cells_per_point, strength);
            }
        }
        if let Some(scale) = rough_scale {
            let cells = |metres: f32| (metres / (scale * METRES_PER_POINT) * cells_per_point) as usize;
            let walls = ink.clone();
            for across in [true, false] {
                let gaps = between(&walls, across, cells(DOOR_METRES), GAP, |cell| cell != STRONG, |cell| cell == STRONG);
                let doors = between(&gaps, !across, cells(WALL_METRES), SHUT, |cell| cell == GAP, |cell| cell == FREE || cell == WEAK);
                for (cell, door) in ink.pixels_mut().zip(doors.pixels()) {
                    if *door == SHUT {
                        *cell = DOOR;
                    }
                }
            }
        }
        let parted = |stops: fn(Luma<u8>) -> bool| {
            connected_components(&GrayImage::from_fn(wide, high, |x, y| if stops(*ink.get_pixel(x, y)) { STRONG } else { FREE }), Connectivity::Four, STRONG)
        };
        let (labels, rooms) = (parted(|cell| cell != FREE), parted(|cell| cell == STRONG || cell == DOOR));
        let thin = (THIN_POINTS * cells_per_point).ceil() as u32;
        let (regions, shared) = surveyed(&labels, &ink, thin);
        let (walled, _) = surveyed(&rooms, &ink, 0);
        let mut beside = vec![Vec::new(); regions.len()];
        for ((one, other), faces) in shared {
            for (from, to) in [(one, other), (other, one)] {
                if let Some(beside) = beside.get_mut(from as usize) {
                    beside.push((to, faces));
                }
            }
        }
        let mut walled_in = vec![0; regions.len()];
        for (label, room) in labels.pixels().zip(rooms.pixels()) {
            if let Some(within) = walled_in.get_mut(label.0[0] as usize) {
                *within = room.0[0];
            }
        }
        Self { cells_per_point, ink, labels, regions, beside, walled, walled_in }
    }

    pub fn seen(&self) -> (&GrayImage, f32) {
        (&self.ink, self.cells_per_point)
    }

    pub fn rooms(&self, stamps: Vec<Stamp>, scale: Option<f32>, scale_noted: Option<f32>) -> Rooms {
        let seeds: Vec<Option<u32>> = stamps
            .iter()
            .map(|stamp| {
                self.region_under(stamp.points_at.map_or(stamp.bounds, |(x, y)| Rect {
                    x0: x - LEADER_DOT,
                    y0: y - LEADER_DOT,
                    x1: x + LEADER_DOT,
                    y1: y + LEADER_DOT,
                }))
            })
            .collect();
        let (mut printed, mut printed_in_walls) = (Printed::new(), Printed::new());
        for (stamp, seed) in stamps.iter().zip(&seeds).filter_map(|(stamp, seed)| seed.map(|seed| (stamp, seed))) {
            for within in [printed.entry(seed).or_default(), printed_in_walls.entry(self.room_of(seed)).or_default()] {
                *within = (within.0 + stamp.printed_m2, within.1 + 1);
            }
        }
        let ladders: HashMap<u32, Ladder> = printed.keys().map(|seed| (*seed, self.ladder(*seed, &printed, &printed_in_walls))).collect();
        let scale = scale.or_else(|| self.scale_agreed(ladders.values().collect(), scale_noted));
        let outlined = |scale: f32, ladder: &Ladder| {
            let off = |step: &Candidate| (self.square_metres(step.size, scale) / step.printed_m2 - 1.0).abs();
            let fits = ladder.steps.iter().position(|step| self.agrees(step, scale));
            let nearest = ladder.steps.iter().map(off).enumerate().min_by(|a, b| a.1.total_cmp(&b.1)).map(|(nearest, _)| nearest);
            let step = ladder.steps.get(fits.or(nearest)?)?;
            let points = match step.shape {
                Shape::Walled(room) => self.outline(|label| self.room_of(label) == room, self.walled.get(room as usize)?.reach),
                Shape::Grown(count) => self.outline_of(ladder.members.get(..count)?),
            }?;
            let tried = fits.map_or(ladder.steps.len(), |at| at + 1);
            Some(Outline {
                points,
                measured_m2: self.square_metres(step.size, scale),
                printed_m2: step.printed_m2,
                stamps: step.stamps,
                tried,
                weakest: step.weakest,
            })
        };
        let room = |(stamp, seed): (Stamp, Option<u32>)| {
            let outline = scale.zip(seed.and_then(|seed| ladders.get(&seed))).and_then(|(scale, ladder)| outlined(scale, ladder));
            Room { name: stamp.name, printed_m2: stamp.printed_m2, stamp: stamp.bounds, outline }
        };
        Rooms { rooms: stamps.into_iter().zip(seeds).map(room).collect(), scale, scale_noted }
    }

    pub fn fill(&self, x: f32, y: f32, scale: f32) -> Option<Outline> {
        let ladder = self.ladder(self.region_under(Rect { x0: x, y0: y, x1: x, y1: y })?, &Printed::new(), &Printed::new());
        let step = ladder.steps.first()?;
        let points = match step.shape {
            Shape::Walled(room) => self.outline(|label| self.room_of(label) == room, self.walled.get(room as usize)?.reach),
            Shape::Grown(count) => self.outline_of(ladder.members.get(..count)?),
        }?;
        let measured_m2 = self.square_metres(step.size, scale);
        Some(Outline { points, measured_m2, printed_m2: measured_m2, stamps: 0, tried: 1, weakest: step.weakest })
    }

    fn room_of(&self, label: u32) -> u32 {
        self.walled_in.get(label as usize).copied().unwrap_or(0)
    }

    fn agrees(&self, step: &Candidate, scale: f32) -> bool {
        agrees(self.square_metres(step.size, scale), step.printed_m2)
    }

    fn scale_agreed(&self, ladders: Vec<&Ladder>, noted: Option<f32>) -> Option<f32> {
        let implied = |step: &Candidate| (step.printed_m2 / step.size).sqrt() * self.cells_per_point / METRES_PER_POINT;
        let backing = |scale: f32| {
            ladders.iter().filter_map(|ladder| ladder.steps.iter().find(|step| self.agrees(step, scale))).map(|step| 1.0 / step.stamps as f32).sum::<f32>()
        };
        let mut backed: Vec<(f32, f32)> = ladders.iter().flat_map(|ladder| &ladder.steps).map(implied).map(|scale| (backing(scale), scale)).collect();
        backed.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.total_cmp(&b.1)));
        let most = backed.first().map_or(0.0, |(rooms, _)| *rooms);
        if most < MIN_ROOMS_FOR_SCALE || noted.is_some_and(|noted| backing(noted) + NOTED_SCALE_LEAD >= most) {
            return noted;
        }
        let best: Vec<f32> = backed.iter().take_while(|(rooms, _)| *rooms >= most).map(|(_, scale)| *scale).collect();
        best.get(best.len() / 2).copied()
    }

    fn square_metres(&self, cells: f32, scale: f32) -> f32 {
        cells * (scale * METRES_PER_POINT / self.cells_per_point).powi(2)
    }

    fn region_under(&self, stamp: Rect) -> Option<u32> {
        let (wide, high) = self.labels.dimensions();
        let cell = |point: f32, most: u32| ((point * self.cells_per_point).max(0.0) as u32).min(most - 1);
        let mut seen: HashMap<u32, u32> = HashMap::new();
        for y in cell(stamp.y0, high)..=cell(stamp.y1, high) {
            for x in cell(stamp.x0, wide)..=cell(stamp.x1, wide) {
                let Luma([label]) = *self.labels.get_pixel(x, y);
                if label != 0 {
                    *seen.entry(label).or_default() += 1;
                }
            }
        }
        seen.into_iter().max_by_key(|(label, cells)| (*cells, *label)).map(|(label, _)| label)
    }

    fn ladder(&self, seed: u32, printed: &Printed, printed_in_walls: &Printed) -> Ladder {
        let region = |label: u32| self.regions.get(label as usize).copied().unwrap_or(Region::NONE);
        let most = MAX_ROOM_SHARE * self.labels.width() as f32 * self.labels.height() as f32;
        let (own, room) = (printed.get(&seed).copied().unwrap_or_default(), self.room_of(seed));
        let whole = printed_in_walls.get(&room).copied().unwrap_or(own);
        let walled = |(printed_m2, stamps): (f32, usize)| {
            let size = self.walled.get(room as usize).map(|room| room.size()).filter(|size| *size <= most)?;
            Some(Candidate { shape: Shape::Walled(room), size, printed_m2, stamps, weakest: 1.0 })
        };
        let mut ladder = Ladder { members: Vec::new(), steps: walled(own).filter(|_| whole.1 == own.1).into_iter().collect() };
        let mut touching: HashMap<u32, u32> = HashMap::new();
        let (mut next, mut border, mut size, mut weakest, mut pocketed) = (Some((1.0_f32, seed)), 0_u32, 0.0, 1.0_f32, true);
        while let Some((share, label)) = next {
            size += region(label).size();
            if size > most {
                break;
            }
            (weakest, pocketed) = (weakest.min(share), pocketed && share >= POCKET);
            border = border + region(label).faces - 2 * touching.remove(&label).unwrap_or(0);
            ladder.members.push(label);
            for (other, faces) in self.beside.get(label as usize).into_iter().flatten() {
                if !ladder.members.contains(other) && !printed.contains_key(other) {
                    *touching.entry(*other).or_default() += faces;
                }
            }
            let share = |(label, faces): (&u32, &u32)| *faces as f32 / region(*label).faces.min(border).max(1) as f32;
            next = touching
                .iter()
                .map(|touch| (share(touch), *touch.0))
                .filter(|_| ladder.members.len() < MAX_STAGES)
                .max_by(|a, b| a.0.total_cmp(&b.0).then(b.1.cmp(&a.1)));
            let settled = next.is_none_or(|(share, _)| share < weakest);
            if settled && !(pocketed && next.is_some_and(|(share, _)| share >= POCKET)) {
                ladder.steps.push(Candidate { shape: Shape::Grown(ladder.members.len()), size, printed_m2: own.0, stamps: own.1, weakest });
            }
        }
        ladder.steps.extend(walled(whole).filter(|_| whole.1 > own.1 && whole.1 <= MAX_GROUP));
        ladder
    }

    fn outline_of(&self, members: &[u32]) -> Option<Vec<(f32, f32)>> {
        let reach = members.iter().filter_map(|label| self.regions.get(*label as usize)).fold(Region::NONE.reach, |all, region| {
            [all[0].min(region.reach[0]), all[1].min(region.reach[1]), all[2].max(region.reach[2]), all[3].max(region.reach[3])]
        });
        self.outline(|label| members.contains(&label), reach)
    }

    fn outline(&self, inside: impl Fn(u32) -> bool, reach: [u32; 4]) -> Option<Vec<(f32, f32)>> {
        let [x0, y0, x1, y1] = reach;
        let thin = (THIN_POINTS * self.cells_per_point).ceil() as u32;
        let (across, down) = (x1.checked_sub(x0)? + 1, y1.checked_sub(y0)? + 1);
        let mask = GrayImage::from_fn(across + 2 * thin + 2, down + 2 * thin + 2, |x, y| {
            let at = x.checked_sub(thin + 1).zip(y.checked_sub(thin + 1)).filter(|(x, y)| *x < across && *y < down);
            let label = at.map_or(0, |(x, y)| self.labels.get_pixel(x0 + x, y0 + y).0[0]);
            if label != 0 && inside(label) { FREE } else { STRONG }
        });
        let border = find_contours::<i32>(&close(&mask, Norm::LInf, thin as u8))
            .into_iter()
            .filter(|contour| contour.border_type == BorderType::Outer && contour.parent.is_none())
            .max_by_key(|contour| contour.points.len())?
            .points;
        let placed = |corner: &Point<i32>| {
            let at = |offset: i32, start: u32| (offset as f32 + start as f32 - thin as f32 - 0.5) / self.cells_per_point;
            (at(corner.x, x0), at(corner.y, y0))
        };
        Some(approximate_polygon_dp(&border, OUTLINE_TOLERANCE, true).iter().map(placed).collect())
    }
}

fn surveyed(labels: &Labels, ink: &GrayImage, thin: u32) -> (Vec<Region>, HashMap<(u32, u32), u32>) {
    let (wide, high) = labels.dimensions();
    let count = labels.pixels().map(|Luma([label])| *label).max().unwrap_or(0) as usize + 1;
    let mut regions = vec![Region::NONE; count];
    for (x, y, Luma([label])) in labels.enumerate_pixels() {
        if let Some(region) = regions.get_mut(*label as usize) {
            region.cells += 1;
            region.reach = [region.reach[0].min(x), region.reach[1].min(y), region.reach[2].max(x), region.reach[3].max(y)];
        }
    }
    let mut shared: HashMap<(u32, u32), u32> = HashMap::new();
    for line in lines(wide, high, true).chain(lines(wide, high, false)) {
        let (mut last, mut run, mut walled) = (0_u32, 0_u32, false);
        for (x, y) in line {
            let Luma([label]) = *labels.get_pixel(x, y);
            if label == 0 {
                run += 1;
                walled |= *ink.get_pixel(x, y) == STRONG;
                continue;
            }
            if run > 0 {
                for side in [last, label] {
                    if let Some(region) = regions.get_mut(side as usize) {
                        region.faces += 1;
                    }
                }
                if last != 0 && last != label && !walled && run <= thin {
                    *shared.entry((last.min(label), last.max(label))).or_default() += 1;
                }
            }
            (last, run, walled) = (label, 0, false);
        }
        if let Some(region) = regions.get_mut(last as usize).filter(|_| run > 0) {
            region.faces += 1;
        }
    }
    (regions, shared)
}

fn lines(wide: u32, high: u32, across: bool) -> impl Iterator<Item = impl Iterator<Item = (u32, u32)>> {
    let (count, length) = if across { (high, wide) } else { (wide, high) };
    (0..count).map(move |line| (0..length).map(move |step| if across { (step, line) } else { (line, step) }))
}

fn between(image: &GrayImage, across: bool, longest: usize, mark: Luma<u8>, runs: impl Fn(Luma<u8>) -> bool, ends: impl Fn(Luma<u8>) -> bool) -> GrayImage {
    let mut marked = image.clone();
    let mut run = Vec::new();
    for line in lines(image.width(), image.height(), across) {
        let mut opened = false;
        run.clear();
        for (x, y) in line {
            let cell = *image.get_pixel(x, y);
            if runs(cell) {
                run.push((x, y));
                continue;
            }
            if opened && ends(cell) && !run.is_empty() && run.len() <= longest {
                run.iter().for_each(|(x, y)| marked.put_pixel(*x, *y, mark));
            }
            opened = ends(cell);
            run.clear();
        }
    }
    marked
}

struct Stops<'a> {
    layers: &'a [String],
    wall_pen: f32,
    curved: Vec<bool>,
}

impl<'a> Stops<'a> {
    fn of(linework: &'a Linework) -> Self {
        let length = |stroke: &Stroke| (stroke.x1 - stroke.x0).hypot(stroke.y1 - stroke.y0);
        let mut pens: Vec<(f32, f32)> =
            linework.strokes.iter().filter(|stroke| !stroke.filled && stroke.shade <= DARK).map(|stroke| (stroke.width, length(stroke))).collect();
        pens.sort_by(|a, b| b.0.total_cmp(&a.0));
        let all: f32 = pens.iter().map(|(_, length)| length).sum();
        let mut heavier = 0.0;
        let wall_pen = pens.iter().find(|(_, length)| {
            heavier += length;
            heavier >= WALL_PEN_SHARE * all
        });
        let follows = |from: &Stroke, to: &Stroke| {
            let (ax, ay, bx, by) = (from.x1 - from.x0, from.y1 - from.y0, to.x1 - to.x0, to.y1 - to.y0);
            let gap = (from.x1 - to.x0).hypot(from.y1 - to.y0);
            (gap <= DASH_GAP_POINTS).then(|| ((ax * by - ay * bx).atan2(ax * bx + ay * by).to_degrees(), gap > JOINED_POINTS))
        };
        let mut curved = vec![false; linework.strokes.len()];
        for (at, three) in linework.strokes.windows(3).enumerate() {
            if let [first, second, third] = three
                && let Some(((one, gap), (other, other_gap))) = follows(first, second).zip(follows(second, third))
            {
                let bent = one * other > 0.0 && CURVE_TURNS.contains(&one.abs()) && CURVE_TURNS.contains(&other.abs());
                let broken = (gap || other_gap) && one.abs().max(other.abs()) <= *CURVE_TURNS.end() && three.iter().all(|piece| length(piece) <= DASH_POINTS);
                if bent || broken {
                    curved.iter_mut().skip(at).take(3).for_each(|curved| *curved = true);
                }
            }
        }
        Self { layers: &linework.layers, wall_pen: wall_pen.map_or(f32::MAX, |(width, _)| *width), curved }
    }

    fn strength(&self, index: usize, stroke: &Stroke) -> Option<Luma<u8>> {
        let layer = stroke.layer.and_then(|index| self.layers.get(usize::from(index))).map(|name| name.to_lowercase());
        let named = |words: &[&str]| layer.as_ref().is_some_and(|name| words.iter().any(|word| name.contains(word)));
        if stroke.shade > FAINT || named(&NOTE_LAYERS) {
            return None;
        }
        let heavy = stroke.width > 0.0 && stroke.width >= WALL_PEN_SLACK * self.wall_pen;
        let wall = if layer.is_some() { named(&WALL_LAYERS) } else { heavy || stroke.filled };
        let straight = self.curved.get(index) != Some(&true);
        Some(if wall && straight && stroke.shade <= DARK && !stroke.dashed { STRONG } else { WEAK })
    }
}

fn draw(ink: &mut GrayImage, stroke: &Stroke, cells_per_point: f32, strength: Luma<u8>) {
    let (x0, y0, x1, y1) = (stroke.x0 * cells_per_point, stroke.y0 * cells_per_point, stroke.x1 * cells_per_point, stroke.y1 * cells_per_point);
    let cap = stroke.width * cells_per_point / 2.0 / (x1 - x0).hypot(y1 - y0).max(f32::MIN_POSITIVE);
    let (dx, dy) = ((x1 - x0) * cap.min(1.0), (y1 - y0) * cap.min(1.0));
    draw_line_segment_mut(ink, (x0 - dx, y0 - dy), (x1 + dx, y1 + dy), strength);
}

fn area_printed(text: &str) -> Option<f32> {
    let lower = text.to_lowercase();
    ["m²", "m2", "qm"].into_iter().find_map(|unit| {
        let (before, after) = lower.split_once(unit)?;
        if after.chars().next().is_some_and(char::is_alphanumeric) || before.contains(['=', '>', '%']) {
            return None;
        }
        let number: String = before.trim_end().chars().rev().take_while(|c| c.is_ascii_digit() || *c == ',' || *c == '.').collect();
        let number: String = number.chars().rev().collect();
        number.replace(',', ".").parse::<f32>().ok().filter(|value| *value > 0.5)
    })
}

fn names_a_room(text: &str) -> bool {
    area_printed(text).is_none() && text.chars().filter(|c| c.is_alphabetic()).count() >= 2 && !text.contains([':', '=', '%']) && !text.contains("m³")
}

fn led_from(block: Rect, size: f32, strokes: &[Stroke]) -> Option<(f32, f32)> {
    let grown = |by: f32| Rect { x0: block.x0 - by * size, y0: block.y0 - by * size, x1: block.x1 + by * size, y1: block.y1 + by * size };
    let (near, beyond) = (grown(LEADER_STARTS_WITHIN), grown(LEADER_LEAVES_BY));
    let away = |stroke: &Stroke, (x, y): (f32, f32)| {
        let (dx, dy) = (stroke.x1 - stroke.x0, stroke.y1 - stroke.y0);
        let along = (((x - stroke.x0) * dx + (y - stroke.y0) * dy) / (dx * dx + dy * dy).max(f32::MIN_POSITIVE)).clamp(0.0, 1.0);
        (stroke.x0 + along * dx - x).hypot(stroke.y0 + along * dy - y)
    };
    let tiny = |stroke: &Stroke, (x, y): (f32, f32)| (stroke.x0 - x).hypot(stroke.y0 - y).max((stroke.x1 - x).hypot(stroke.y1 - y)) <= LEADER_DOT;
    let ends_in_dot = |end: (f32, f32)| {
        let touching = strokes.iter().filter(|stroke| away(stroke, end) <= LEADER_END_CLEAR);
        touching.clone().filter(|stroke| !tiny(stroke, end)).count() == 1 && touching.filter(|stroke| stroke.filled).count() >= 2
    };
    strokes
        .iter()
        .filter(|stroke| !stroke.dashed && !stroke.filled)
        .flat_map(|stroke| [((stroke.x0, stroke.y0), (stroke.x1, stroke.y1)), ((stroke.x1, stroke.y1), (stroke.x0, stroke.y0))])
        .filter(|(from, to)| near.holds(from.0, from.1) && !beyond.holds(to.0, to.1))
        .filter(|(_, to)| ends_in_dot(*to))
        .max_by(|a, b| (a.0.0 - a.1.0).hypot(a.0.1 - a.1.1).total_cmp(&(b.0.0 - b.1.0).hypot(b.0.1 - b.1.1)))
        .map(|(_, to)| to)
}

pub fn stamps(page: &Page, linework: &Linework) -> Vec<Stamp> {
    let lines: Vec<(usize, i16, &Line)> = page
        .blocks
        .iter()
        .enumerate()
        .filter_map(|(block, content)| match content {
            Block::Text(text) => Some(text.lines.iter().map(move |line| (block, text.turn, line))),
            Block::Table(_) => None,
        })
        .flatten()
        .collect();
    let mut stamps = Vec::new();
    for (block, turn, line) in &lines {
        let Some(printed_m2) = area_printed(&line.text) else { continue };
        let apart = |other: &Line| {
            let gap = |low: f32, high: f32, other_low: f32, other_high: f32| (other_low - high).max(low - other_high).max(0.0);
            gap(line.bounds.x0, line.bounds.x1, other.bounds.x0, other.bounds.x1).hypot(gap(line.bounds.y0, line.bounds.y1, other.bounds.y0, other.bounds.y1))
        };
        let weight = |(other_block, _, other): &&(usize, i16, &Line)| {
            (other.bold, other_block == block, (other.size * 2.0).round() as i32, -(apart(other) * 4.0) as i32)
        };
        let named = lines
            .iter()
            .filter(|(_, other_turn, other)| other_turn == turn && names_a_room(&other.text) && apart(other) <= NAME_REACH * line.size)
            .max_by_key(weight);
        let title: Vec<&Line> = match named {
            Some((named_block, _, best)) if named_block == block => {
                lines.iter().filter(|(other, _, part)| other == block && part.bold == best.bold && names_a_room(&part.text)).map(|(_, _, part)| *part).collect()
            }
            Some((_, _, best)) => vec![*best],
            None => Vec::new(),
        };
        let mut name = line
            .text
            .to_lowercase()
            .find(|c: char| c.is_ascii_digit())
            .and_then(|at| line.text.get(..at))
            .map(|before| before.trim().to_owned())
            .filter(|before| names_a_room(before));
        if !title.is_empty() {
            name = Some(title.iter().map(|part| part.text.as_str()).collect::<Vec<_>>().join(" "));
        }
        let bounds = title.iter().fold(line.bounds, |bounds, part| bounds.union(part.bounds));
        let table = match page.blocks.get(*block) {
            Some(Block::Text(text)) => text.bounds.union(bounds),
            _ => bounds,
        };
        stamps.push(Stamp { name, printed_m2, bounds, points_at: led_from(table, line.size, &linework.strokes) });
    }
    stamps
}

pub fn scale_noted(page: &Page) -> Option<f32> {
    let text = page.text();
    let mut seen: HashMap<u32, u32> = HashMap::new();
    let mut before = ' ';
    let mut rest = text.chars();
    while let Some(here) = rest.next() {
        let starts = here == '1' && !before.is_ascii_digit();
        before = here;
        if !starts {
            continue;
        }
        let mut ahead = rest.clone().skip_while(|c| *c == ' ');
        if ahead.next() != Some(':') {
            continue;
        }
        let digits: String = ahead.skip_while(|c| *c == ' ').take_while(char::is_ascii_digit).collect();
        if let Ok(ratio) = digits.parse::<u32>()
            && (5..=5000).contains(&ratio)
        {
            *seen.entry(ratio).or_default() += 1;
        }
    }
    seen.into_iter().max_by_key(|(ratio, count)| (*count, std::cmp::Reverse(*ratio))).map(|(ratio, _)| ratio as f32)
}
