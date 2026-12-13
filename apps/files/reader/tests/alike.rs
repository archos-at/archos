use reader::alike::{Match, Search, Sheet, alike};
use reader::{Linework, Rect, Stroke};

type Segment = ((f32, f32), (f32, f32));

const HOOK: [Segment; 5] =
    [((0.0, 0.0), (20.0, 0.0)), ((20.0, 0.0), (20.0, 8.0)), ((0.0, 0.0), (0.0, 14.0)), ((0.0, 14.0), (6.0, 14.0)), ((20.0, 8.0), (12.0, 12.0))];
const SQUARE: [Segment; 4] = [((0.0, 0.0), (20.0, 0.0)), ((20.0, 0.0), (20.0, 20.0)), ((20.0, 20.0), (0.0, 20.0)), ((0.0, 20.0), (0.0, 0.0))];
const HOOK_CENTRE: (f32, f32) = (10.0, 7.0);
const STRAY: Segment = ((121.0, 115.0), (124.5, 118.5));
const MARKED: Rect = Rect { x0: 95.0, y0: 95.0, x1: 125.0, y1: 119.0 };

#[derive(Clone, Copy)]
struct Placed {
    at: (f32, f32),
    turn: f32,
    mirrored: bool,
    scale: f32,
}

impl Placed {
    const fn new(at: (f32, f32), turn: f32, mirrored: bool) -> Self {
        Self { at, turn, mirrored, scale: 1.0 }
    }

    fn point(self, (x, y): (f32, f32)) -> (f32, f32) {
        let y = if self.mirrored { -y } else { y };
        let (sin, cos) = self.turn.to_radians().sin_cos();
        (self.at.0 + self.scale * (x * cos - y * sin), self.at.1 + self.scale * (x * sin + y * cos))
    }

    fn strokes(self, shape: &[Segment]) -> Vec<Stroke> {
        shape.iter().map(|(from, to)| stroke(self.point(*from), self.point(*to))).collect()
    }
}

const HOOKS: [Placed; 6] = [
    Placed::new((100.0, 100.0), 0.0, false),
    Placed::new((300.0, 100.0), 90.0, false),
    Placed::new((500.0, 120.0), 180.0, false),
    Placed::new((150.0, 400.0), 37.0, false),
    Placed::new((400.0, 400.0), 0.0, true),
    Placed::new((600.0, 420.0), -145.0, true),
];
const LARGER_HOOK: Placed = Placed { at: (650.0, 150.0), turn: 20.0, mirrored: false, scale: 1.5 };

fn stroke(from: (f32, f32), to: (f32, f32)) -> Stroke {
    Stroke { x0: from.0, y0: from.1, x1: to.0, y1: to.1, width: 0.5, shade: 0.0, dashed: false, filled: false, layer: None }
}

fn drawing() -> Linework {
    let mut strokes: Vec<Stroke> = HOOKS.iter().flat_map(|hook| hook.strokes(&HOOK)).collect();
    strokes.extend(LARGER_HOOK.strokes(&HOOK));
    strokes.extend(Placed::new((250.0, 250.0), 0.0, false).strokes(&SQUARE));
    strokes.extend(Placed::new((450.0, 250.0), 30.0, false).strokes(&SQUARE));
    strokes.push(stroke(STRAY.0, STRAY.1));
    strokes.push(stroke((0.0, 104.0), (800.0, 104.0)));
    strokes.push(stroke((110.0, 0.0), (110.0, 600.0)));
    strokes.extend((0..40).map(|row| stroke((700.0, 300.0 + 3.0 * row as f32), (780.0, 300.0 + 3.0 * row as f32))));
    Linework { width: 800.0, height: 600.0, layers: Vec::new(), strokes }
}

fn found_at(found: &[Match], hook: Placed) -> Option<&Match> {
    let centre = hook.point(HOOK_CENTRE);
    found.iter().find(|one| {
        let (x, y) = one.bounds.centre();
        (x - centre.0).hypot(y - centre.1) < 1.0
    })
}

fn same_turn(found: f32, placed: f32) -> bool {
    (found - placed).rem_euclid(360.0).min((placed - found).rem_euclid(360.0)) < 0.5
}

#[test]
fn every_moved_turned_and_mirrored_copy_is_found_and_nothing_else() {
    let found = alike(&drawing(), MARKED);
    assert_eq!(found.len(), HOOKS.len(), "{found:#?}");
    for hook in HOOKS {
        let one = found_at(&found, hook);
        assert!(one.is_some_and(|one| one.score > 0.99), "no full match for the hook at {:?}", hook.at);
        assert!(one.is_some_and(|one| one.mirrored == hook.mirrored), "mirror flag of the hook at {:?}", hook.at);
        assert!(one.is_some_and(|one| same_turn(one.turn, hook.turn)), "turn of the hook at {:?}: {one:?}", hook.at);
    }
}

#[test]
fn a_copy_of_another_size_is_found_only_when_sizes_may_differ() {
    let sheet = Sheet::of(&drawing());
    let any_size = Search { smallest: 0.5, largest: 2.0, least_score: 0.9, ..Search::default() };
    let found = sheet.alike(MARKED, &any_size);
    assert_eq!(found.len(), HOOKS.len() + 1, "{found:#?}");
    assert!(found_at(&found, LARGER_HOOK).is_some_and(|one| (one.scale - LARGER_HOOK.scale).abs() < 0.01 && one.score > 0.99));
}

#[test]
fn an_empty_box_finds_nothing() {
    assert!(alike(&drawing(), Rect { x0: 720.0, y0: 20.0, x1: 760.0, y1: 60.0 }).is_empty());
}
