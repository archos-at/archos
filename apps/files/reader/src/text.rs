use crate::geometry::{Groups, Rect, Turned};
use crate::pdf::Glyph;
use crate::tint::{self, Tint};
use crate::{Line, TextBlock};
use std::collections::BTreeMap;

const SAME_ROW: f32 = 0.4;
const ROW_SIZES: f32 = 3.0;
const WORD_GAP: f32 = 0.22;
const PIECE_GAP: f32 = 2.0;
const FIGURE_GAP: f32 = 0.8;
const RAISED_DIGIT_SIZE: f32 = 0.85;
const RAISED_DIGIT_BY: std::ops::RangeInclusive<f32> = 0.15..=0.9;
const POWERED_UNITS: &[&str] = &["m", "cm", "mm", "dm", "km"];
const DOUBLE_STRUCK: f32 = 0.15;
const ASCENT: f32 = 0.8;
const DESCENT: f32 = 0.22;
const NEXT_LINE_MIN: f32 = 0.5;
const NEXT_LINE_MAX: f32 = 1.9;
const SAME_SIZE: f32 = 1.2;
const BOLD_SHARE: f32 = 0.5;
const RAISED_SIZE: f32 = 1.05;
const RAISED_BY: f32 = 0.7;
const SUNK_SIZE: std::ops::RangeInclusive<f32> = 0.5..=0.85;
const SUNK_BY: f32 = 0.5;
const BESIDE: f32 = 0.35;
const OWN_SLOT: f32 = 0.2;
const LABEL_WIDTH: f32 = 6.0;
const LABEL_GAP: f32 = 8.0;

#[derive(Debug, Clone)]
pub(crate) struct Fragment {
    pub(crate) text: String,
    pub(crate) turn: i16,
    pub(crate) u0: f32,
    pub(crate) u1: f32,
    pub(crate) v: f32,
    pub(crate) size: f32,
    pub(crate) bold: bool,
    pub(crate) bounds: Rect,
    pub(crate) tints: Vec<Tint>,
}

impl Fragment {
    fn labels(&self, other: &Self) -> bool {
        let size = self.size.max(other.size);
        let gap = other.u0 - self.u1;
        (other.v - self.v).abs() <= SAME_ROW * size && self.u1 - self.u0 <= LABEL_WIDTH * size && (0.0..=LABEL_GAP * size).contains(&gap)
    }
}

struct Local {
    u: f32,
    v: f32,
    glyph: Glyph,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Cut {
    Phrases,
    Figures,
}

pub(crate) fn fragments(glyphs: Vec<Glyph>) -> Vec<Fragment> {
    cut(glyphs, Cut::Phrases)
}

pub(crate) fn figures(glyphs: Vec<Glyph>) -> Vec<Fragment> {
    cut(glyphs, Cut::Figures)
}

fn cut(glyphs: Vec<Glyph>, into: Cut) -> Vec<Fragment> {
    let mut by_turn: BTreeMap<i16, Vec<Local>> = BTreeMap::new();
    for glyph in glyphs {
        let (u, v) = Turned::by(glyph.turn).local(glyph.x, glyph.y);
        by_turn.entry(glyph.turn).or_default().push(Local { u, v, glyph });
    }
    let mut out = Vec::new();
    for (turn, mut group) in by_turn {
        group.sort_by(|a, b| a.v.total_cmp(&b.v));
        let mut rows: Vec<Vec<Local>> = Vec::new();
        let mut row_v = f32::MIN;
        let mut row_size = 0.0f32;
        for local in group {
            let (smaller, larger) = (row_size.min(local.glyph.size), row_size.max(local.glyph.size));
            if rows.is_empty() || larger > ROW_SIZES * smaller || local.v - row_v > SAME_ROW * larger {
                row_v = local.v;
                row_size = local.glyph.size;
                rows.push(Vec::new());
            }
            row_size = row_size.max(local.glyph.size);
            if let Some(row) = rows.last_mut() {
                row.push(local);
            }
        }
        for mut row in risen(lowered(rows)) {
            row.sort_by(|a, b| a.u.total_cmp(&b.u));
            pieces(turn, row, into, &mut out);
        }
    }
    out
}

impl Local {
    fn end(&self) -> f32 {
        self.u + self.glyph.advance
    }

    fn inked(&self) -> bool {
        !self.glyph.text.chars().all(char::is_whitespace)
    }

    fn beside(&self, other: &Self) -> bool {
        let near = (self.u - other.end()).abs().min((other.u - self.end()).abs());
        near <= BESIDE * self.glyph.size.max(other.glyph.size)
    }

    fn above(&self, host: &Self) -> bool {
        let lift = host.v - self.v;
        self.glyph.size <= RAISED_SIZE * host.glyph.size && lift > 0.0 && lift <= RAISED_BY * host.glyph.size
    }

    fn below(&self, host: &Self) -> bool {
        let drop = self.v - host.v;
        SUNK_SIZE.contains(&(self.glyph.size / host.glyph.size)) && drop > 0.0 && drop <= SUNK_BY * host.glyph.size
    }

    fn free_by(&self, line: &[Self], placed: fn(&Self, &Self) -> bool) -> bool {
        let covers = |host: &Self| host.end().min(self.end()) - host.u.max(self.u) > OWN_SLOT * self.glyph.advance;
        self.inked() && line.iter().any(|host| host.inked() && placed(self, host)) && !line.iter().any(|host| host.inked() && covers(host))
    }
}

fn attached(row: &[Local], line: &[Local], placed: fn(&Local, &Local) -> bool) -> Vec<bool> {
    let free: Vec<bool> = row.iter().map(|local| local.free_by(line, placed)).collect();
    let on_the_line = |local: &Local| line.iter().any(|host| host.inked() && placed(local, host) && local.beside(host));
    let mut attached: Vec<bool> = row.iter().zip(&free).map(|(local, free)| *free && on_the_line(local)).collect();
    loop {
        let beside_attached = |local: &Local| row.iter().zip(&attached).any(|(other, attached)| *attached && local.beside(other));
        let grown: Vec<bool> = row.iter().zip(&free).zip(&attached).map(|((local, free), attached)| *attached || *free && beside_attached(local)).collect();
        if grown == attached {
            return attached;
        }
        attached = grown;
    }
}

fn lowered(rows: Vec<Vec<Local>>) -> Vec<Vec<Local>> {
    let raised: Vec<Vec<bool>> = rows.iter().zip(rows.iter().skip(1)).map(|(row, line)| attached(row, line, Local::above)).collect();
    let mut out: Vec<Vec<Local>> = Vec::with_capacity(rows.len());
    let mut falling: Vec<Local> = Vec::new();
    for (index, row) in rows.into_iter().enumerate() {
        let mut stays = std::mem::take(&mut falling);
        for (place, local) in row.into_iter().enumerate() {
            let falls = raised.get(index).and_then(|row| row.get(place)).copied().unwrap_or(false);
            if falls { falling.push(local) } else { stays.push(local) }
        }
        if !stays.is_empty() {
            out.push(stays);
        }
    }
    out
}

fn risen(rows: Vec<Vec<Local>>) -> Vec<Vec<Local>> {
    let mut out: Vec<Vec<Local>> = Vec::with_capacity(rows.len());
    for row in rows {
        let rises = out.last().map_or_else(|| vec![false; row.len()], |line| attached(&row, line, Local::below));
        let mut stays = Vec::with_capacity(row.len());
        for (local, rises) in row.into_iter().zip(rises) {
            match out.last_mut().filter(|_| rises) {
                Some(line) => line.push(local),
                None => stays.push(local),
            }
        }
        if !stays.is_empty() {
            out.push(stays);
        }
    }
    out
}

struct Piece {
    text: String,
    u0: f32,
    end: f32,
    v_sum: f32,
    count: f32,
    tallest: f32,
    bold: f32,
    sizes: BTreeMap<i32, u32>,
    last: Option<(String, f32)>,
    line: f32,
    tints: Vec<Tint>,
}

impl Piece {
    fn start(u: f32) -> Self {
        Self {
            text: String::new(),
            u0: u,
            end: u,
            v_sum: 0.0,
            count: 0.0,
            tallest: 0.0,
            bold: 0.0,
            sizes: BTreeMap::new(),
            last: None,
            line: 0.0,
            tints: Vec::new(),
        }
    }

    fn ends_a_number(&self) -> bool {
        let last = self.text.rsplit(char::is_whitespace).next().unwrap_or_default();
        let digits = |text: &str| !text.is_empty() && text.chars().all(|letter| letter.is_ascii_digit());
        let (whole, part) = last.split_once(['.', ',']).unwrap_or((last, "0"));
        digits(whole) && digits(part)
    }

    fn raises(&self, glyph: &Glyph, v: f32) -> Option<char> {
        let digit = single(&glyph.text).and_then(superscript)?;
        let lifted = RAISED_DIGIT_BY.contains(&((self.line - v) / self.tallest.max(f32::EPSILON)));
        (glyph.size <= RAISED_DIGIT_SIZE * self.tallest && lifted && self.ends_a_number()).then_some(digit)
    }

    fn powers(&self, glyph: &Glyph, v: f32) -> Option<char> {
        let power = single(&glyph.text).filter(|digit| matches!(digit, '2' | '3')).and_then(superscript)?;
        let unit = self.text.rsplit(|letter: char| !letter.is_alphabetic()).next().unwrap_or_default();
        let lifted = RAISED_DIGIT_BY.contains(&((self.line - v) / self.tallest.max(f32::EPSILON)));
        (glyph.size <= RAISED_DIGIT_SIZE * self.tallest && lifted && POWERED_UNITS.contains(&unit)).then_some(power)
    }

    fn finish(mut self, turn: i16, out: &mut Vec<Fragment>) {
        let kept = self.text.trim_end().len();
        self.text.truncate(kept);
        tint::cut_to(&mut self.tints, kept);
        if self.text.is_empty() || self.count == 0.0 {
            return;
        }
        let v = self.v_sum / self.count;
        let size = self.sizes.iter().max_by_key(|(tenths, seen)| (**seen, **tenths)).map_or(self.tallest, |(tenths, _)| *tenths as f32 / 10.0);
        let turned = Turned::by(turn);
        let (top, bottom) = (v - ASCENT * self.tallest, v + DESCENT * self.tallest);
        let corners = [(self.u0, top), (self.end, top), (self.u0, bottom), (self.end, bottom)];
        out.push(Fragment {
            text: self.text,
            turn,
            u0: self.u0,
            u1: self.end,
            v,
            size,
            bold: self.bold / self.count >= BOLD_SHARE,
            bounds: Rect::around(corners.map(|(u, v)| turned.page(u, v))),
            tints: self.tints,
        });
    }
}

fn single(text: &str) -> Option<char> {
    let mut letters = text.chars();
    letters.next().filter(|_| letters.next().is_none())
}

fn superscript(digit: char) -> Option<char> {
    const RAISED: [char; 10] = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
    digit.to_digit(10).and_then(|digit| RAISED.get(digit as usize)).copied()
}

fn pieces(turn: i16, row: Vec<Local>, into: Cut, out: &mut Vec<Fragment>) {
    let widest = if into == Cut::Figures { FIGURE_GAP } else { PIECE_GAP };
    let mut piece: Option<Piece> = None;
    for Local { u, v, glyph } in row {
        let blank = glyph.text.chars().all(char::is_whitespace);
        if let Some(open) = piece.as_mut() {
            let gap = u - open.end;
            let size = open.tallest.max(glyph.size);
            if gap > widest * size {
                if let Some(done) = piece.take() {
                    done.finish(turn, out);
                }
            } else {
                let struck_twice = open.last.as_ref().is_some_and(|(text, at)| *text == glyph.text && (u - at).abs() < DOUBLE_STRUCK * size);
                if struck_twice {
                    continue;
                }
                if (blank || gap > WORD_GAP * size) && !open.text.ends_with(' ') {
                    open.text.push(' ');
                }
            }
        }
        if blank {
            if let Some(open) = piece.as_mut() {
                open.end = open.end.max(u + glyph.advance);
            }
            continue;
        }
        let open = piece.get_or_insert_with(|| Piece::start(u));
        let from = open.text.len();
        if let Some(raised) = (into == Cut::Figures).then(|| open.raises(&glyph, v)).flatten().or_else(|| open.powers(&glyph, v)) {
            open.text.push(raised);
            tint::extend(&mut open.tints, &open.text, from..open.text.len(), glyph.colour);
            open.end = open.end.max(u + glyph.advance);
            open.last = Some((glyph.text, u));
            continue;
        }
        open.line = v;
        open.text.push_str(&glyph.text);
        tint::extend(&mut open.tints, &open.text, from..open.text.len(), glyph.colour);
        open.end = open.end.max(u + glyph.advance.max(glyph.size * 0.2));
        open.v_sum += v;
        open.count += 1.0;
        open.tallest = open.tallest.max(glyph.size);
        open.bold += f32::from(u8::from(glyph.bold));
        *open.sizes.entry((glyph.size * 10.0).round() as i32).or_default() += 1;
        open.last = Some((glyph.text, u));
    }
    if let Some(done) = piece {
        done.finish(turn, out);
    }
}

pub(crate) fn lines_of(mut fragments: Vec<Fragment>) -> Vec<Line> {
    fragments.sort_by(|a, b| a.v.total_cmp(&b.v));
    let mut rows: Vec<(f32, Vec<Fragment>)> = Vec::new();
    for fragment in fragments {
        match rows.last_mut() {
            Some((v, row)) if fragment.v - *v <= SAME_ROW * fragment.size => row.push(fragment),
            _ => rows.push((fragment.v, vec![fragment])),
        }
    }
    rows.into_iter()
        .map(|(_, mut row)| {
            row.sort_by(|a, b| a.u0.total_cmp(&b.u0));
            let (text, tints) = joined(&row);
            Line {
                text,
                bounds: row.iter().fold(Rect::EMPTY, |all, one| all.union(one.bounds)),
                size: row.iter().map(|fragment| fragment.size).fold(0.0, f32::max),
                bold: row.iter().all(|fragment| fragment.bold),
                tints,
            }
        })
        .collect()
}

fn joined(row: &[Fragment]) -> (String, Vec<Tint>) {
    let (mut text, mut tints) = (String::new(), Vec::new());
    for fragment in row {
        if !text.is_empty() {
            text.push(' ');
        }
        let at = text.len();
        text.push_str(&fragment.text);
        for one in &fragment.tints {
            tint::extend(&mut tints, &text, at + one.start..at + one.end, Some(one.colour));
        }
    }
    (text, tints)
}

pub(crate) fn blocks(mut fragments: Vec<Fragment>, labelled: bool) -> Vec<TextBlock> {
    fragments.sort_by(|a, b| a.turn.cmp(&b.turn).then(a.v.total_cmp(&b.v)).then(a.u0.total_cmp(&b.u0)));
    let mut joined = Groups::of(fragments.len());
    for (upper, above) in fragments.iter().enumerate() {
        for (lower, below) in fragments.iter().enumerate().skip(upper + 1) {
            let size = above.size.max(below.size);
            let drop = below.v - above.v;
            if below.turn != above.turn || drop > NEXT_LINE_MAX * size {
                break;
            }
            let overlaps = above.u1.min(below.u1) - above.u0.max(below.u0) > 0.0;
            let alike = size <= SAME_SIZE * above.size.min(below.size);
            let labels = labelled && (above.labels(below) || below.labels(above));
            if alike && (overlaps && drop >= NEXT_LINE_MIN * size || labels) {
                joined.join(lower, upper);
            }
        }
    }
    let mut groups: BTreeMap<usize, Vec<Fragment>> = BTreeMap::new();
    for (index, fragment) in fragments.into_iter().enumerate() {
        groups.entry(joined.root(index)).or_default().push(fragment);
    }
    groups
        .into_values()
        .map(|members| TextBlock {
            turn: members.first().map_or(0, |first| first.turn),
            bounds: members.iter().fold(Rect::EMPTY, |all, one| all.union(one.bounds)),
            lines: lines_of(members),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn word(text: &str, x: f32, y: f32) -> Vec<Glyph> {
        let letter = |(letter, place): (char, u8)| Glyph {
            text: letter.to_string(),
            x: x + 5.0 * f32::from(place),
            y,
            advance: 5.0,
            size: 10.0,
            turn: 0,
            bold: false,
            colour: None,
        };
        text.chars().zip(0u8..).map(letter).collect()
    }

    fn read(glyphs: Vec<Glyph>, labelled: bool) -> Vec<Vec<String>> {
        let mut read: Vec<Vec<String>> =
            blocks(fragments(glyphs), labelled).into_iter().map(|block| block.lines.into_iter().map(|line| line.text).collect()).collect();
        read.sort();
        read
    }

    fn figure_texts(glyphs: Vec<Glyph>) -> Vec<String> {
        let mut texts: Vec<String> = figures(glyphs).into_iter().map(|figure| figure.text).collect();
        texts.sort();
        texts
    }

    fn small(digit: &str, x: f32, y: f32) -> Vec<Glyph> {
        vec![Glyph { text: digit.to_owned(), x, y, advance: 3.0, size: 6.0, turn: 0, bold: false, colour: None }]
    }

    #[test]
    fn a_figure_ends_where_the_next_one_starts_and_a_phrase_runs_on() {
        let glyphs = [word("2,38", 50.0, 100.0), word("1,20", 82.0, 100.0)].concat();
        assert_eq!(figure_texts(glyphs.clone()), ["1,20", "2,38"]);
        assert_eq!(read(glyphs, false), [["2,38 1,20"]]);
    }

    #[test]
    fn a_small_digit_raised_behind_a_number_is_written_as_a_superscript_in_a_figure() {
        assert_eq!(figure_texts([word("2,38", 50.0, 100.0), small("5", 70.0, 96.0)].concat()), ["2,38⁵"]);
        assert_eq!(figure_texts([word("36", 50.0, 100.0), small("5", 60.0, 95.0)].concat()), ["36⁵"]);
        assert_eq!(figure_texts([word("B", 50.0, 100.0), small("2", 55.0, 96.0)].concat()), ["B2"]);
        assert_eq!(figure_texts([word("2,38", 50.0, 100.0), small("5", 70.0, 100.0)].concat()), ["2,385"]);
    }

    #[test]
    fn a_raised_digit_leaves_the_place_of_its_figure_alone() {
        let plain = figures(word("2,38", 50.0, 100.0));
        let raised = figures([word("2,38", 50.0, 100.0), small("5", 70.0, 96.0)].concat());
        assert_eq!(plain.first().map(|figure| figure.v), raised.first().map(|figure| figure.v));
    }

    #[test]
    fn a_raised_run_reads_on_its_line() {
        let glyphs = [word("12", 50.0, 100.0), word("m", 65.0, 100.0), word("2", 70.0, 94.5), word("net", 50.0, 112.0)].concat();
        assert_eq!(read(glyphs, true), [["12 m2", "net"]]);
    }

    #[test]
    fn a_small_two_or_three_raised_behind_a_unit_reads_as_its_power() {
        let area = [word("1.200", 50.0, 100.0), word("m", 85.0, 100.0), small("2", 90.0, 96.0)].concat();
        let volume = [word("15", 50.0, 100.0), word("m", 65.0, 100.0), small("3", 70.0, 96.0)].concat();
        let footnote = [word("Raum", 50.0, 100.0), small("2", 70.0, 96.0)].concat();
        assert_eq!([read(area, false), read(volume, false), read(footnote, false)], [[["1.200 m²"]], [["15 m³"]], [["Raum2"]]]);
        assert_eq!(figure_texts([word("m", 50.0, 100.0), small("2", 55.0, 96.0)].concat()), ["m²"]);
    }

    #[test]
    fn a_far_larger_glyph_leaves_the_lines_beside_it_apart() {
        let mark = Glyph { text: "W".to_owned(), x: 300.0, y: 102.0, advance: 30.0, size: 40.0, turn: 0, bold: false, colour: None };
        let glyphs = [word("name", 50.0, 100.0), vec![mark], word("0.08", 52.0, 108.0)].concat();
        assert_eq!(read(glyphs, false), [vec!["W"], vec!["name", "0.08"]]);
    }

    #[test]
    fn a_coloured_run_keeps_its_place_in_the_line_across_the_words_it_spans() {
        let blue = Some(crate::Colour([0, 0, 255]));
        let painted = |glyphs: Vec<Glyph>| glyphs.into_iter().map(|glyph| Glyph { colour: blue, ..glyph }).collect::<Vec<_>>();
        let glyphs = [word("Wert", 50.0, 100.0), painted(word("neu", 75.0, 100.0)), painted(word("ist", 95.0, 100.0)), word("gut", 115.0, 100.0)].concat();
        let lines = blocks(fragments(glyphs), false).into_iter().flat_map(|block| block.lines).collect::<Vec<_>>();
        let line = lines.first().map(|line| (line.text.as_str(), line.tints.iter().map(|tint| &line.text[tint.start..tint.end]).collect::<Vec<_>>()));
        assert_eq!(line, Some(("Wert neu ist gut", vec!["neu ist"])));
    }

    #[test]
    fn a_lowered_run_reads_on_its_line_beside_a_raised_footnote_number() {
        let floor = [word("C", 50.0, 100.0), small("f", 55.0, 101.25), small("l", 58.0, 101.25), word("-s1", 61.0, 100.0)].concat();
        let noted = [floor.clone(), word("(", 80.0, 96.7), small("6", 85.0, 96.7), word(")", 88.0, 96.7)].concat();
        let raised = noted.into_iter().map(|glyph| if glyph.text == "(" || glyph.text == ")" { Glyph { size: 6.0, ..glyph } } else { glyph }).collect();
        assert_eq!(read(floor, false), [["Cfl-s1"]]);
        assert_eq!(read(raised, false), [["Cfl-s1 (6)"]]);
    }

    #[test]
    fn a_line_above_stays_a_line() {
        let glyphs = [word("above", 50.0, 88.0), word("below", 50.0, 100.0)].concat();
        assert_eq!(read(glyphs, true), [["above", "below"]]);
    }

    #[test]
    fn a_label_reads_with_its_row_on_a_text_page_only() {
        let glyphs = [word("2.1", 50.0, 100.0), word("Scope", 100.0, 100.0), word("applies", 100.0, 112.0)].concat();
        assert_eq!(read(glyphs.clone(), true), [["2.1 Scope", "applies"]]);
        assert_eq!(read(glyphs, false), [vec!["2.1"], vec!["Scope", "applies"]]);
    }
}
