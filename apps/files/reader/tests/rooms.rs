use reader::rooms::{Sheet, Stamp};
use reader::{Linework, Rect, Stroke};

const SCALE: f32 = 100.0;
const METRES_PER_POINT: f32 = 0.0254 / 72.0;
const ROOM: Rect = Rect { x0: 80.0, y0: 80.0, x1: 280.0, y1: 200.0 };
const DOOR: (f32, f32) = (150.0, 175.0);

fn wall(x0: f32, y0: f32, x1: f32, y1: f32) -> Stroke {
    Stroke { x0, y0, x1, y1, width: 1.0, shade: 0.0, dashed: false, filled: false, layer: None }
}

fn drawn() -> Linework {
    let Rect { x0, y0, x1, y1 } = ROOM;
    let strokes = vec![
        wall(x0, y0, x1, y0),
        wall(x1, y0, x1, y1),
        wall(x1, y1, DOOR.1, y1),
        wall(DOOR.0, y1, x0, y1),
        wall(x0, y1, x0, y0),
        wall(20.0, 20.0, 380.0, 20.0),
        wall(380.0, 20.0, 380.0, 320.0),
        wall(380.0, 320.0, 20.0, 320.0),
        wall(20.0, 320.0, 20.0, 20.0),
        Stroke { width: 0.1, ..wall(160.0, y0 - 30.0, 160.0, y1 + 30.0) },
    ];
    Linework { width: 400.0, height: 340.0, strokes, layers: Vec::new() }
}

fn square_metres(room: Rect) -> f32 {
    room.width() * room.height() * (SCALE * METRES_PER_POINT).powi(2)
}

fn within(measured: f32, expected: f32) -> bool {
    (measured / expected - 1.0).abs() < 0.005
}

#[test]
fn a_stamped_rectangle_with_a_door_measures_its_drawn_area() {
    let stamp = |printed_m2| Stamp { name: None, printed_m2, bounds: Rect { x0: 100.0, y0: 120.0, x1: 140.0, y1: 140.0 }, points_at: None };
    let sheet = Sheet::drawn(&drawn(), Some(SCALE));
    let right = sheet.rooms(vec![stamp(square_metres(ROOM))], Some(SCALE), None);
    let measured = right.rooms.first().and_then(|room| room.outline.as_ref()).map(|outline| outline.measured_m2);
    assert!(measured.is_some_and(|measured| within(measured, square_metres(ROOM))), "measured {measured:?}, drawn {}", square_metres(ROOM));
    assert!(right.rooms.iter().all(reader::rooms::Room::agrees));
    let wrong = sheet.rooms(vec![stamp(square_metres(ROOM) * 1.2)], Some(SCALE), None);
    assert!(!wrong.rooms.iter().any(reader::rooms::Room::agrees));
}

#[test]
fn a_click_fills_the_same_room_and_stops_at_its_walls() {
    let sheet = Sheet::drawn(&drawn(), Some(SCALE));
    let outline = sheet.fill(250.0, 120.0, SCALE);
    let measured = outline.as_ref().map(|outline| outline.measured_m2);
    assert!(measured.is_some_and(|measured| within(measured, square_metres(ROOM))), "measured {measured:?}, drawn {}", square_metres(ROOM));
    let reach = outline.map(|outline| {
        outline
            .points
            .iter()
            .fold(Rect { x0: f32::MAX, y0: f32::MAX, x1: f32::MIN, y1: f32::MIN }, |reach, (x, y)| reach.union(Rect { x0: *x, y0: *y, x1: *x, y1: *y }))
    });
    assert!(
        reach.is_some_and(|reach| (reach.x0 - ROOM.x0).abs() < 2.0
            && (reach.x1 - ROOM.x1).abs() < 2.0
            && (reach.y0 - ROOM.y0).abs() < 2.0
            && (reach.y1 - ROOM.y1).abs() < 2.0),
        "reach {reach:?}"
    );
}
