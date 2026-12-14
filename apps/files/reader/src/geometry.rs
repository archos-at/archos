use serde::Serialize;

pub const SMALLEST_PART: f32 = 24.0;
const SHARE_SLACK: f32 = 1e-6;
const GROWN_BY: f32 = 1e-3;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Rect {
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
}

impl Rect {
    pub const EMPTY: Self = Self { x0: f32::MAX, y0: f32::MAX, x1: f32::MIN, y1: f32::MIN };

    pub fn around(points: impl IntoIterator<Item = (f32, f32)>) -> Self {
        points.into_iter().fold(Self::EMPTY, |rect, (x, y)| Self { x0: rect.x0.min(x), y0: rect.y0.min(y), x1: rect.x1.max(x), y1: rect.y1.max(y) })
    }

    pub fn union(self, other: Self) -> Self {
        Self { x0: self.x0.min(other.x0), y0: self.y0.min(other.y0), x1: self.x1.max(other.x1), y1: self.y1.max(other.y1) }
    }

    pub fn width(self) -> f32 {
        (self.x1 - self.x0).max(0.0)
    }

    pub fn height(self) -> f32 {
        (self.y1 - self.y0).max(0.0)
    }

    pub fn area(self) -> f32 {
        self.width() * self.height()
    }

    pub fn centre(self) -> (f32, f32) {
        ((self.x0 + self.x1) / 2.0, (self.y0 + self.y1) / 2.0)
    }

    pub fn holds(self, x: f32, y: f32) -> bool {
        x >= self.x0 && x < self.x1 && y >= self.y0 && y < self.y1
    }

    pub fn shares(x: f32, y: f32, width: f32, height: f32) -> Option<Self> {
        let within = |start: f32, size: f32| (0.0..=1.0).contains(&start) && size > 0.0 && start + size <= 1.0 + SHARE_SLACK;
        (within(x, width) && within(y, height)).then(|| Self { x0: x, y0: y, x1: (x + width).min(1.0), y1: (y + height).min(1.0) })
    }

    pub fn on_page(self, width: f32, height: f32) -> Self {
        let (x0, x1) = grown(self.x0 * width, self.x1 * width, width);
        let (y0, y1) = grown(self.y0 * height, self.y1 * height, height);
        Self { x0, y0, x1, y1 }
    }

    pub fn widened_on(self, width: f32, height: f32) -> bool {
        let shown = self.on_page(width, height);
        shown.width() > self.width() * width + GROWN_BY || shown.height() > self.height() * height + GROWN_BY
    }

    pub fn clipped_to(self, frame: Self) -> Self {
        Self { x0: self.x0.max(frame.x0), y0: self.y0.max(frame.y0), x1: self.x1.min(frame.x1), y1: self.y1.min(frame.y1) }
    }
}

fn grown(start: f32, end: f32, whole: f32) -> (f32, f32) {
    if whole <= SMALLEST_PART {
        return (0.0, whole);
    }
    if end - start >= SMALLEST_PART {
        return (start, end);
    }
    let from = ((start + end - SMALLEST_PART) / 2.0).clamp(0.0, whole - SMALLEST_PART);
    (from, from + SMALLEST_PART)
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Turned {
    cos: f32,
    sin: f32,
}

impl Turned {
    pub(crate) fn by(degrees: i16) -> Self {
        let (sin, cos) = f32::from(degrees).to_radians().sin_cos();
        Self { cos, sin }
    }

    pub(crate) fn local(self, x: f32, y: f32) -> (f32, f32) {
        (x * self.cos + y * self.sin, -x * self.sin + y * self.cos)
    }

    pub(crate) fn page(self, u: f32, v: f32) -> (f32, f32) {
        (u * self.cos - v * self.sin, u * self.sin + v * self.cos)
    }
}

#[derive(Debug)]
pub(crate) struct Groups {
    parent: Vec<usize>,
}

impl Groups {
    pub(crate) fn of(count: usize) -> Self {
        Self { parent: (0..count).collect() }
    }

    pub(crate) fn root(&mut self, member: usize) -> usize {
        let mut top = member;
        while let Some(&above) = self.parent.get(top).filter(|above| **above != top) {
            top = above;
        }
        let mut walked = member;
        while let Some(slot) = self.parent.get_mut(walked).filter(|slot| **slot != top) {
            walked = std::mem::replace(slot, top);
        }
        top
    }

    pub(crate) fn join(&mut self, member: usize, into: usize) {
        let (member, into) = (self.root(member), self.root(into));
        if let Some(slot) = self.parent.get_mut(member) {
            *slot = into;
        }
    }
}
