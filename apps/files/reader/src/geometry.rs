use serde::Serialize;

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

    pub fn clipped_to(self, frame: Self) -> Self {
        Self { x0: self.x0.max(frame.x0), y0: self.y0.max(frame.y0), x1: self.x1.min(frame.x1), y1: self.y1.min(frame.y1) }
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Turned {
    cos: f32,
    sin: f32,
}

impl Turned {
    pub fn by(degrees: i16) -> Self {
        let (sin, cos) = f32::from(degrees).to_radians().sin_cos();
        Self { cos, sin }
    }

    pub fn local(self, x: f32, y: f32) -> (f32, f32) {
        (x * self.cos + y * self.sin, -x * self.sin + y * self.cos)
    }

    pub fn page(self, u: f32, v: f32) -> (f32, f32) {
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
