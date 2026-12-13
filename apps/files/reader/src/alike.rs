use crate::{Linework, Rect};
use hayro::kurbo::{self, Affine, Line, Point, Vec2};
use rstar::primitives::Line as Indexed;
use rstar::{AABB, RTree};
use serde::Serialize;
use std::cmp::Reverse;

const ANCHORS: usize = 3;
const ANCHOR_SHARE: f64 = 0.3;
const SLANT: f64 = 0.35;
const SAMPLE_EVERY: f64 = 1.0;
const STRETCH: f64 = 1.5;
const PROBES: usize = 4;
const THERE: f64 = 0.5;
const SAME: f64 = 0.8;
const SCORE_STEPS: f64 = 1000.0;
const TURN_STEPS: f64 = 10.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Search {
    pub tolerance: f32,
    pub least_score: f32,
    pub smallest: f32,
    pub largest: f32,
}

impl Default for Search {
    fn default() -> Self {
        Self { tolerance: 0.3, least_score: 0.6, smallest: 1.0, largest: 1.0 }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Match {
    pub bounds: Rect,
    pub turn: f32,
    pub mirrored: bool,
    pub scale: f32,
    pub score: f32,
}

#[derive(Debug)]
pub struct Sheet {
    lines: RTree<Indexed<(f64, f64)>>,
    by_length: Vec<Line>,
}

struct Symbol {
    longest_first: Vec<Line>,
    length: f64,
    bounds: kurbo::Rect,
}

pub fn alike(linework: &Linework, marked: Rect) -> Vec<Match> {
    Sheet::of(linework).alike(marked, &Search::default())
}

impl Symbol {
    fn of(mut lines: Vec<Line>) -> Option<Self> {
        lines.sort_by(|a, b| b.length().total_cmp(&a.length()));
        let bounds = lines.iter().map(|line| kurbo::Rect::from_points(line.p0, line.p1)).reduce(|all, one| all.union(one))?;
        Some(Self { length: lines.iter().map(|line| line.length()).sum(), longest_first: lines, bounds })
    }

    fn found(&self, placed: Affine, score: f64) -> Match {
        let bounds = placed.transform_rect_bbox(self.bounds);
        Match {
            bounds: Rect { x0: bounds.x0 as f32, y0: bounds.y0 as f32, x1: bounds.x1 as f32, y1: bounds.y1 as f32 },
            turn: turn_of(placed) as f32,
            mirrored: placed.determinant() < 0.0,
            scale: placed.determinant().abs().sqrt() as f32,
            score: score as f32,
        }
    }
}

impl Sheet {
    pub fn of(linework: &Linework) -> Self {
        let mut by_length: Vec<Line> = linework
            .strokes
            .iter()
            .map(|stroke| Line::new((f64::from(stroke.x0), f64::from(stroke.y0)), (f64::from(stroke.x1), f64::from(stroke.y1))))
            .filter(|line| line.length() > 0.0)
            .collect();
        by_length.sort_by(|a, b| a.length().total_cmp(&b.length()));
        let lines = by_length.iter().map(|line| Indexed::new((line.p0.x, line.p0.y), (line.p1.x, line.p1.y))).collect();
        Self { lines: RTree::bulk_load(lines), by_length }
    }

    pub fn alike(&self, marked: Rect, search: &Search) -> Vec<Match> {
        let corner = |x: f32, y: f32| (f64::from(x), f64::from(y));
        let frame = AABB::from_corners(corner(marked.x0, marked.y0), corner(marked.x1, marked.y1));
        let inside = self.lines.locate_in_envelope(frame).map(|line| Line::new(Point::from(line.from), Point::from(line.to)));
        let Some(marked) = Symbol::of(inside.collect()) else {
            return Vec::new();
        };
        let places = self.places(&marked, search);
        let (symbol, places) = match self.shared(&marked, &places, search) {
            Some(shared) => {
                let places = self.places(&shared, search);
                (shared, places)
            }
            None => (marked, places),
        };
        places.into_iter().map(|(placed, score)| symbol.found(placed, score)).collect()
    }

    fn places(&self, symbol: &Symbol, search: &Search) -> Vec<(Affine, f64)> {
        let mut found = Vec::new();
        for anchor in self.anchors(symbol, search) {
            for onto in self.rivals(anchor.length(), search) {
                for onto in [*onto, onto.reversed()] {
                    for mirrored in [false, true] {
                        let placed = placement(anchor, onto, mirrored, search);
                        if !self.plausible(symbol, anchor, placed, search) {
                            continue;
                        }
                        if let Some(score) = self.score(symbol, placed, search) {
                            found.push((placed, score));
                        }
                    }
                }
            }
        }
        distinct(found, symbol, search)
    }

    fn shared(&self, marked: &Symbol, places: &[(Affine, f64)], search: &Search) -> Option<Symbol> {
        let same: Vec<Affine> = places.iter().filter(|(_, score)| *score >= SAME).map(|(placed, _)| *placed).collect();
        let there = |line: &Line, placed: &Affine| self.covered(*placed * *line, f64::from(search.tolerance)) >= THERE;
        let in_most = |line: &Line| same.iter().filter(|placed| there(line, placed)).count() as f64 >= THERE * same.len() as f64;
        let lines: Vec<Line> = marked.longest_first.iter().copied().filter(in_most).collect();
        (lines.len() < marked.longest_first.len()).then(|| Symbol::of(lines)).flatten()
    }

    fn rivals(&self, length: f64, search: &Search) -> &[Line] {
        let tolerance = f64::from(search.tolerance);
        let from = self.by_length.partition_point(|line| line.length() < length * f64::from(search.smallest) - tolerance);
        let to = self.by_length.partition_point(|line| line.length() <= length * f64::from(search.largest) + tolerance);
        self.by_length.get(from..to).unwrap_or_default()
    }

    fn anchors(&self, symbol: &Symbol, search: &Search) -> Vec<Line> {
        let longest = symbol.longest_first.first().map_or(0.0, |line| line.length());
        let mut rarest_first: Vec<(usize, Line)> = symbol
            .longest_first
            .iter()
            .take_while(|line| line.length() >= ANCHOR_SHARE * longest)
            .map(|line| (self.rivals(line.length(), search).len(), *line))
            .collect();
        rarest_first.sort_by_key(|(rivals, _)| *rivals);
        rarest_first.dedup_by(|(_, a), (_, b)| (a.length() - b.length()).abs() <= f64::from(search.tolerance));
        rarest_first.into_iter().take(ANCHORS).map(|(_, line)| line).collect()
    }

    fn plausible(&self, symbol: &Symbol, anchor: Line, placed: Affine, search: &Search) -> bool {
        let (mut there, mut all) = (0.0, 0.0);
        for line in symbol.longest_first.iter().filter(|line| **line != anchor).take(PROBES) {
            let stroke = placed * *line;
            all += line.length();
            if self.partnered(stroke.midpoint(), stroke, f64::from(search.tolerance)) {
                there += line.length();
            }
        }
        there >= THERE * all
    }

    fn score(&self, symbol: &Symbol, placed: Affine, search: &Search) -> Option<f64> {
        let may_miss = (1.0 - f64::from(search.least_score)) * symbol.length;
        let mut missed = 0.0;
        for line in &symbol.longest_first {
            missed += line.length() * (1.0 - self.covered(placed * *line, f64::from(search.tolerance)));
            if missed > may_miss {
                return None;
            }
        }
        Some(1.0 - missed / symbol.length)
    }

    fn covered(&self, stroke: Line, tolerance: f64) -> f64 {
        let samples = (stroke.length() / SAMPLE_EVERY).ceil().max(1.0);
        let met =
            (0..samples as u32).filter(|sample| self.partnered(stroke.p0.lerp(stroke.p1, (f64::from(*sample) + 0.5) / samples), stroke, tolerance)).count();
        met as f64 / samples
    }

    fn partnered(&self, at: Point, stroke: Line, tolerance: f64) -> bool {
        self.lines
            .locate_within_distance((at.x, at.y), tolerance * tolerance)
            .any(|near| stands_for(Point::from(near.to) - Point::from(near.from), stroke.p1 - stroke.p0, tolerance))
    }
}

fn stands_for(partner: Vec2, stroke: Vec2, tolerance: f64) -> bool {
    let (partner_long, stroke_long) = (partner.hypot(), stroke.hypot());
    let along = partner_long <= tolerance || stroke_long <= tolerance || partner.cross(stroke).abs() <= SLANT * partner_long * stroke_long;
    along && partner_long <= STRETCH * stroke_long + 2.0 * tolerance
}

fn placement(anchor: Line, onto: Line, mirrored: bool, search: &Search) -> Affine {
    let flip = if mirrored { Affine::FLIP_Y } else { Affine::IDENTITY };
    let (from, to) = ((flip * anchor.p1) - (flip * anchor.p0), onto.p1 - onto.p0);
    let scale = (to.hypot() / from.hypot()).clamp(f64::from(search.smallest), f64::from(search.largest));
    Affine::translate(onto.p0.to_vec2()) * Affine::rotate(to.atan2() - from.atan2()) * Affine::scale(scale) * flip * Affine::translate(-anchor.p0.to_vec2())
}

fn turn_of(placed: Affine) -> f64 {
    let [a, b, ..] = placed.as_coeffs();
    b.atan2(a).to_degrees()
}

fn distinct(mut found: Vec<(Affine, f64)>, symbol: &Symbol, search: &Search) -> Vec<(Affine, f64)> {
    found.sort_by_key(|(placed, score)| {
        (Reverse((score * SCORE_STEPS).round() as i64), placed.determinant() < 0.0, (turn_of(*placed).abs() * TURN_STEPS).round() as i64)
    });
    let apart = (symbol.bounds.width().min(symbol.bounds.height()) / 2.0).max(2.0 * f64::from(search.tolerance));
    let centre = |placed: &Affine| *placed * symbol.bounds.center();
    let mut kept: Vec<(Affine, f64)> = Vec::new();
    for (placed, score) in found {
        let reach = apart * placed.determinant().abs().sqrt();
        if kept.iter().all(|(other, _)| centre(other).distance(centre(&placed)) > reach) {
            kept.push((placed, score));
        }
    }
    kept
}
