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

pub fn within(tints: &[Tint], span: &Range<usize>, shift: usize) -> Vec<Tint> {
    let inside = tints.iter().filter(|tint| tint.start < span.end && tint.end > span.start);
    inside
        .map(|tint| Tint { start: tint.start.max(span.start) - span.start + shift, end: tint.end.min(span.end) - span.start + shift, colour: tint.colour })
        .collect()
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Tinted {
    pub text: String,
    pub tints: Vec<Tint>,
}

impl Tinted {
    pub fn plain(text: &str) -> Self {
        Self { text: text.to_owned(), tints: Vec::new() }
    }

    pub fn of(text: &str, tints: &[Tint], span: Range<usize>) -> Self {
        Self { text: text.get(span.clone()).unwrap_or_default().to_owned(), tints: within(tints, &span, 0) }
    }

    pub fn push_str(&mut self, text: &str) {
        self.text.push_str(text);
    }

    pub fn push(&mut self, other: &Self) {
        let shift = self.text.len();
        self.text.push_str(&other.text);
        for tint in &other.tints {
            extend(&mut self.tints, &self.text, tint.start + shift..tint.end + shift, Some(tint.colour));
        }
    }

    pub fn joined<'a>(parts: impl IntoIterator<Item = &'a Self>, separator: &str) -> Self {
        let mut joined = Self::default();
        for (at, part) in parts.into_iter().enumerate() {
            if at > 0 {
                joined.push_str(separator);
            }
            joined.push(part);
        }
        joined
    }

    pub fn truncate(&mut self, length: usize) {
        self.text.truncate(length);
        cut_to(&mut self.tints, length);
    }

    pub fn trimmed(&self) -> Self {
        let start = self.text.len() - self.text.trim_start().len();
        Self::of(&self.text, &self.tints, start..self.text.trim_end().len().max(start))
    }

    pub fn replaced(&self, from: char, to: &str) -> Self {
        let mut out = Self::default();
        for (at, found) in self.text.char_indices() {
            let written = if found == from { to } else { &self.text[at..at + found.len_utf8()] };
            let colour = self.tints.iter().find(|tint| tint.start <= at && at < tint.end).map(|tint| tint.colour);
            let start = out.text.len();
            out.text.push_str(written);
            extend(&mut out.tints, &out.text, start..out.text.len(), colour);
        }
        out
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
    fn a_tinted_text_keeps_its_runs_where_it_is_joined_cut_and_escaped() {
        let runs = |tinted: &Tinted| tinted.tints.iter().map(|tint| (tint.start, tint.end)).collect::<Vec<_>>();
        let blue = Tinted { text: "a|b".to_owned(), tints: vec![Tint { start: 2, end: 3, colour: BLUE }] };
        let escaped = blue.replaced('|', "\\|");
        assert_eq!((escaped.text.as_str(), runs(&escaped)), ("a\\|b", vec![(3, 4)]));
        assert_eq!(runs(&Tinted::joined([&Tinted::plain("x"), &blue], " | ")), [(6, 7)]);
        let trimmed = Tinted { text: "  ab  ".to_owned(), tints: vec![Tint { start: 2, end: 4, colour: BLUE }] }.trimmed();
        assert_eq!((trimmed.text.as_str(), runs(&trimmed)), ("ab", vec![(0, 2)]));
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
