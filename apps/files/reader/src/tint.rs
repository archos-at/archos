use serde::Serialize;
use std::ops::Range;

const CHROMA: u8 = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
pub struct Colour(pub [u8; 3]);

impl Colour {
    pub(crate) fn chromatic(rgb: [u8; 3]) -> Option<Self> {
        let (low, high) = (rgb.iter().min().copied().unwrap_or(0), rgb.iter().max().copied().unwrap_or(0));
        (high - low >= CHROMA).then_some(Self(rgb))
    }

    pub fn hue(self) -> f32 {
        let [r, g, b] = self.0.map(f32::from);
        let (high, low) = (r.max(g).max(b), r.min(g).min(b));
        let chroma = (high - low).max(f32::EPSILON);
        let sixth = if high == r {
            ((g - b) / chroma).rem_euclid(6.0)
        } else if high == g {
            (b - r) / chroma + 2.0
        } else {
            (r - g) / chroma + 4.0
        };
        sixth * 60.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Tint {
    pub start: usize,
    pub end: usize,
    pub colour: Colour,
}

pub fn extend(tints: &mut Vec<Tint>, text: &str, span: Range<usize>, colour: Option<Colour>) {
    let Some(colour) = colour.filter(|_| span.start < span.end) else { return };
    let joins = |last: &Tint| last.colour == colour && text.get(last.end..span.start).is_some_and(|gap| gap.chars().all(char::is_whitespace));
    match tints.last_mut() {
        Some(last) if joins(last) => last.end = span.end,
        _ => tints.push(Tint { start: span.start, end: span.end, colour }),
    }
}

pub(crate) fn cut_to(tints: &mut Vec<Tint>, length: usize) {
    tints.retain(|tint| tint.start < length);
    for tint in tints.iter_mut() {
        tint.end = tint.end.min(length);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BLUE: Colour = Colour([0, 0, 255]);

    #[test]
    fn grey_is_no_colour_and_blue_and_green_have_their_hue() {
        assert_eq!(Colour::chromatic([40, 40, 40]), None);
        assert_eq!(Colour::chromatic([0, 0, 255]).map(Colour::hue), Some(240.0));
        assert_eq!(Colour::chromatic([0, 153, 0]).map(Colour::hue), Some(120.0));
    }

    #[test]
    fn a_run_goes_on_over_a_space_and_stops_at_another_colour() {
        let text = "ab cd ef";
        let mut tints = Vec::new();
        extend(&mut tints, text, 0..2, Some(BLUE));
        extend(&mut tints, text, 3..5, Some(BLUE));
        extend(&mut tints, text, 6..8, Some(Colour([0, 153, 0])));
        assert_eq!(tints.iter().map(|tint| tint.start..tint.end).collect::<Vec<_>>(), [0..5, 6..8]);
    }
}
