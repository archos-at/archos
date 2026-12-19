use crate::cell;
use crate::geometry::{Groups, Rect};
use crate::pdf::{Edge, Glyph};
use crate::text;
use crate::{Table, Tint, Tinted};
use std::collections::{BTreeMap, HashMap};
use std::ops::Range;

const SNAP: f32 = 3.0;
const JOIN: f32 = 3.0;
const MEET: f32 = 3.0;
const BRIDGE: f32 = 20.0;
const MIN_EDGE: f32 = 3.0;
const MAX_EDGES: usize = 40_000;
const MIN_FILLED_SHARE: f32 = 0.4;
const MAX_CELL_LINES: usize = 30;
const MAX_SHIFT_SHARE: f32 = 0.5;

type Key = (u32, u32);
type Crossing = (Vec<u32>, Vec<u32>);

pub(crate) fn split(glyphs: Vec<Glyph>, horizontal: &[Edge], vertical: &[Edge]) -> (Vec<Table>, Vec<Glyph>) {
    if glyphs.is_empty() || horizontal.len() + vertical.len() > MAX_EDGES {
        return (Vec::new(), glyphs);
    }
    let horizontal = merged(horizontal);
    let vertical = bridged(merged(vertical), &horizontal);
    let grids = grids(cells(&crossings(&vertical, &horizontal)));
    if grids.is_empty() {
        return (Vec::new(), glyphs);
    }
    let homes: Vec<Option<(usize, usize)>> = glyphs
        .iter()
        .map(|glyph| {
            let (x, y) = glyph.middle();
            grids
                .iter()
                .enumerate()
                .filter(|(_, grid)| grid.bounds.holds(x, y))
                .flat_map(|(table, grid)| {
                    grid.cells.iter().enumerate().filter(|(_, cell)| cell.holds(x, y)).map(move |(cell, bounds)| (bounds.area(), table, cell))
                })
                .min_by(|(one, ..), (other, ..)| one.total_cmp(other))
                .map(|(_, table, cell)| (table, cell))
        })
        .collect();
    let mut cuts_a_word = vec![false; grids.len()];
    for ((glyph, home), (next, next_home)) in glyphs.iter().zip(&homes).zip(glyphs.iter().zip(&homes).skip(1)) {
        if home != next_home && glyph.leads_into(next) {
            for (table, _) in [home, next_home].into_iter().flatten() {
                if let Some(cut) = cuts_a_word.get_mut(*table) {
                    *cut = true;
                }
            }
        }
    }
    let mut held: Vec<Vec<Vec<Glyph>>> = grids.iter().map(|grid| vec![Vec::new(); grid.cells.len()]).collect();
    let mut flow = Vec::new();
    for (glyph, home) in glyphs.into_iter().zip(homes) {
        match home.and_then(|(table, cell)| held.get_mut(table).and_then(|cells| cells.get_mut(cell))) {
            Some(cell) => cell.push(glyph),
            None => flow.push(glyph),
        }
    }
    let mut tables = Vec::new();
    for ((grid, held), cuts_a_word) in grids.into_iter().zip(held).zip(cuts_a_word) {
        let filled = held.iter().filter(|glyphs| !glyphs.is_empty()).count();
        let enough = filled >= 2 && filled as f32 >= MIN_FILLED_SHARE * grid.cells.len() as f32;
        if cuts_a_word || !enough || grid.columns.len() < 2 || grid.rows.len() < 2 {
            flow.extend(held.into_iter().flatten());
            continue;
        }
        let Some(rows) = laid_out(&grid, &held) else {
            flow.extend(held.into_iter().flatten());
            continue;
        };
        tables.push(table(grid.bounds, rows.into_iter().flat_map(cell::rows).collect()));
    }
    (tables, flow)
}

fn laid_out(grid: &Grid, held: &[Vec<Glyph>]) -> Option<Vec<Vec<cell::Cell>>> {
    let parts: Vec<(Option<usize>, Part)> = grid
        .cells
        .iter()
        .zip(held)
        .flat_map(|(cell, glyphs)| {
            let row = grid.rows.iter().position(|top| *top == cell.y0);
            parted(grid, cell, glyphs.clone()).into_iter().map(move |part| (row, part))
        })
        .collect();
    let read: Vec<Vec<cell::Placed>> = parts.iter().map(|(_, part)| cell::written(text::lines_of(text::fragments(part.glyphs.clone())), part.width)).collect();
    if read.iter().any(|lines| lines.len() > MAX_CELL_LINES) {
        return None;
    }
    let mut rows: Vec<Vec<cell::Cell>> = vec![vec![None; grid.columns.len()]; grid.rows.len()];
    for ((row, part), lines) in parts.iter().zip(read) {
        if let Some(slot) = row.and_then(|row| rows.get_mut(row)).and_then(|cells| cells.get_mut(part.columns.start)) {
            *slot = Some(lines);
        }
    }
    let filled = |row: usize, column: usize| parts.iter().any(|(at, part)| *at == Some(row) && part.columns == (column..column + 1) && !part.glyphs.is_empty());
    if (0..grid.rows.len()).any(|row| (0..grid.columns.len()).all(|column| filled(row, column))) {
        spread(&mut rows, &parts);
    }
    Some(rows)
}

fn spread(rows: &mut [Vec<cell::Cell>], parts: &[(Option<usize>, Part)]) {
    let labelled = |cells: &&mut Vec<cell::Cell>| cells.first().is_some_and(|label| label.as_ref().is_some_and(|lines| !lines.is_empty()));
    let values = label_width(parts, rows.first().map_or(0, Vec::len));
    for (row, part) in parts.iter().filter(|(row, part)| part.columns.len() > 1 && part.columns.start >= values && row.is_some_and(|row| row > 0)) {
        let Some(cells) = row.and_then(|row| rows.get_mut(row)).filter(labelled) else { continue };
        let Some(lines) = cells.get(part.columns.start).cloned().flatten() else { continue };
        for slot in cells.iter_mut().skip(part.columns.start + 1).take(part.columns.len() - 1).filter(|slot| slot.is_none()) {
            *slot = Some(lines.clone());
        }
    }
}

fn label_width(parts: &[(Option<usize>, Part)], columns: usize) -> usize {
    let heads = |part: &Part| part.columns.len() < columns && !part.glyphs.is_empty();
    let Some(header) = parts.iter().filter(|(_, part)| heads(part)).filter_map(|(row, _)| *row).min() else { return 1 };
    let mut cells: Vec<&Part> = parts.iter().filter(|(row, _)| *row == Some(header)).map(|(_, part)| part).collect();
    cells.sort_by_key(|part| part.columns.start);
    cells.into_iter().take_while(|part| part.columns.start == 0 || part.glyphs.is_empty()).map(|part| part.columns.end).max().unwrap_or(1)
}

struct Part {
    columns: Range<usize>,
    width: f32,
    glyphs: Vec<Glyph>,
}

fn parted(grid: &Grid, cell: &Rect, glyphs: Vec<Glyph>) -> Vec<Part> {
    let width = cell.x1 - cell.x0;
    let Some(first) = grid.columns.iter().position(|edges| edges.contains(&cell.x0)) else {
        return vec![Part { columns: 0..0, width, glyphs }];
    };
    let starts: Vec<(usize, f32)> = grid
        .columns
        .iter()
        .enumerate()
        .skip(first + 1)
        .map(|(at, edges)| (at, edges.iter().copied().fold(f32::MAX, f32::min)))
        .take_while(|(_, x)| *x < cell.x1 - SNAP)
        .collect();
    let whole = Part { columns: first..first + starts.len() + 1, width, glyphs };
    let column_of = |glyph: &Glyph| starts.iter().rev().find(|(_, x)| glyph.middle().0 >= *x).map_or(first, |(at, _)| *at);
    let crosses = whole.glyphs.iter().zip(whole.glyphs.iter().skip(1)).any(|(one, next)| one.touches(next) && column_of(one) != column_of(next));
    let whole_row = first == 0 && starts.len() + 1 == grid.columns.len();
    if !whole_row || crosses {
        return vec![whole];
    }
    let mut parts: BTreeMap<usize, Vec<Glyph>> = BTreeMap::new();
    for glyph in &whole.glyphs {
        parts.entry(column_of(glyph)).or_default().push(glyph.clone());
    }
    if parts.len() < 2 {
        return vec![whole];
    }
    let bounds: Vec<(usize, f32)> = std::iter::once((first, cell.x0)).chain(starts.iter().copied()).collect();
    let width_of = |at: usize| {
        let from = bounds.iter().find(|(column, _)| *column == at).map_or(cell.x0, |(_, x)| *x);
        let to = bounds.iter().find(|(column, _)| *column > at).map_or(cell.x1, |(_, x)| *x);
        to - from
    };
    parts.into_iter().map(|(at, glyphs)| Part { columns: at..at + 1, width: width_of(at), glyphs }).collect()
}

fn table(bounds: Rect, cells: Vec<Vec<Option<Tinted>>>) -> Table {
    let painted = cells.iter().flatten().flatten().any(|cell| !cell.tints.is_empty());
    let tints: Vec<Vec<Vec<Tint>>> = if painted {
        cells.iter().map(|row| row.iter().map(|cell| cell.as_ref().map_or_else(Vec::new, |cell| cell.tints.clone())).collect()).collect()
    } else {
        Vec::new()
    };
    let rows = cells.into_iter().map(|row| row.into_iter().map(|cell| cell.map(|cell| cell.text)).collect()).collect();
    Table { bounds, rows, tints }
}

fn merged(edges: &[Edge]) -> Vec<Edge> {
    let mut edges = edges.to_vec();
    edges.sort_by(|a, b| a.at.total_cmp(&b.at));
    let mut out = Vec::new();
    for close in edges.chunk_by(|before, after| after.at - before.at <= SNAP) {
        let at = close.iter().map(|edge| edge.at).sum::<f32>() / close.len() as f32;
        let mut group: Vec<Edge> = close.iter().map(|edge| Edge { at, ..*edge }).collect();
        group.sort_by(|a, b| a.lo.total_cmp(&b.lo));
        let mut rest = group.into_iter();
        let Some(mut current) = rest.next() else { continue };
        for edge in rest {
            if edge.lo <= current.hi + JOIN {
                current.hi = current.hi.max(edge.hi);
            } else {
                if current.hi - current.lo >= MIN_EDGE {
                    out.push(current);
                }
                current = edge;
            }
        }
        if current.hi - current.lo >= MIN_EDGE {
            out.push(current);
        }
    }
    out
}

fn bridged(vertical: Vec<Edge>, horizontal: &[Edge]) -> Vec<Edge> {
    let dangles = |x: f32, y: f32| !horizontal.iter().any(|h| (h.at - y).abs() <= MEET && x >= h.lo - MEET && x <= h.hi + MEET);
    let mut out: Vec<Edge> = Vec::with_capacity(vertical.len());
    for edge in vertical {
        match out.last_mut() {
            Some(last) if last.at == edge.at && edge.lo - last.hi <= BRIDGE && dangles(edge.at, last.hi) && dangles(edge.at, edge.lo) => {
                last.hi = last.hi.max(edge.hi)
            }
            _ => out.push(edge),
        }
    }
    out
}

fn crossings(vertical: &[Edge], horizontal: &[Edge]) -> HashMap<Key, Crossing> {
    let mut points: HashMap<Key, Crossing> = HashMap::new();
    for (v_index, v) in vertical.iter().enumerate() {
        let from = horizontal.partition_point(|h| h.at < v.lo - MEET);
        for (h_index, h) in horizontal.iter().enumerate().skip(from) {
            if h.at > v.hi + MEET {
                break;
            }
            if v.at >= h.lo - MEET && v.at <= h.hi + MEET {
                let entry = points.entry((v.at.to_bits(), h.at.to_bits())).or_default();
                entry.0.push(v_index as u32);
                entry.1.push(h_index as u32);
            }
        }
    }
    points
}

fn shares(a: &[u32], b: &[u32]) -> bool {
    a.iter().any(|id| b.contains(id))
}

fn cells(points: &HashMap<Key, Crossing>) -> Vec<Rect> {
    let mut down: HashMap<u32, Vec<f32>> = HashMap::new();
    let mut across: HashMap<u32, Vec<f32>> = HashMap::new();
    for &(x, y) in points.keys() {
        down.entry(x).or_default().push(f32::from_bits(y));
        across.entry(y).or_default().push(f32::from_bits(x));
    }
    for line in down.values_mut().chain(across.values_mut()) {
        line.sort_by(f32::total_cmp);
    }
    let mut cells = Vec::new();
    for (&(x_bits, y_bits), corner) in points {
        let (x, y) = (f32::from_bits(x_bits), f32::from_bits(y_bits));
        let (Some(below), Some(right)) = (down.get(&x_bits), across.get(&y_bits)) else { continue };
        let below = below.split_at(below.partition_point(|other| *other <= y)).1;
        let right = right.split_at(right.partition_point(|other| *other <= x)).1;
        'search: for &bottom in below {
            let Some(lower_left) = points.get(&(x_bits, bottom.to_bits())) else { continue };
            if !shares(&corner.0, &lower_left.0) {
                continue;
            }
            for &far in right {
                let Some(upper_right) = points.get(&(far.to_bits(), y_bits)) else { continue };
                if !shares(&corner.1, &upper_right.1) {
                    continue;
                }
                if let Some(opposite) = points.get(&(far.to_bits(), bottom.to_bits()))
                    && shares(&opposite.0, &upper_right.0)
                    && shares(&opposite.1, &lower_left.1)
                {
                    cells.push(Rect { x0: x, y0: y, x1: far, y1: bottom });
                    break 'search;
                }
            }
        }
    }
    cells.sort_by(|a, b| a.y0.total_cmp(&b.y0).then(a.x0.total_cmp(&b.x0)).then(a.y1.total_cmp(&b.y1)).then(a.x1.total_cmp(&b.x1)));
    cells
}

struct Grid {
    bounds: Rect,
    cells: Vec<Rect>,
    columns: Vec<Vec<f32>>,
    rows: Vec<f32>,
}

fn grids(cells: Vec<Rect>) -> Vec<Grid> {
    let mut joined = Groups::of(cells.len());
    let mut owner: HashMap<Key, usize> = HashMap::new();
    for (index, cell) in cells.iter().enumerate() {
        for corner in [(cell.x0, cell.y0), (cell.x0, cell.y1), (cell.x1, cell.y0), (cell.x1, cell.y1)] {
            match owner.get(&(corner.0.to_bits(), corner.1.to_bits())) {
                Some(&other) => joined.join(index, other),
                None => {
                    owner.insert((corner.0.to_bits(), corner.1.to_bits()), index);
                }
            }
        }
    }
    let mut groups: BTreeMap<usize, Vec<Rect>> = BTreeMap::new();
    for (index, cell) in cells.iter().enumerate() {
        groups.entry(joined.root(index)).or_default().push(*cell);
    }
    groups
        .into_values()
        .filter(|members| members.len() > 1)
        .map(|cells| {
            let mut columns: Vec<f32> = cells.iter().map(|cell| cell.x0).collect();
            let mut rows: Vec<f32> = cells.iter().map(|cell| cell.y0).collect();
            for line in [&mut columns, &mut rows] {
                line.sort_by(f32::total_cmp);
                line.dedup();
            }
            Grid { bounds: cells.iter().fold(Rect::EMPTY, |all, one| all.union(*one)), columns: columns_of(&columns, &cells), cells, rows }
        })
        .collect()
}

fn columns_of(edges: &[f32], cells: &[Rect]) -> Vec<Vec<f32>> {
    let mut columns: Vec<Vec<f32>> = edges.iter().map(|edge| vec![*edge]).collect();
    loop {
        let nearest = columns
            .iter()
            .zip(columns.iter().skip(1))
            .enumerate()
            .filter(|(_, (left, right))| is_one_column(left, right, cells))
            .min_by(|(_, one), (_, other)| shift(one.0, one.1).total_cmp(&shift(other.0, other.1)))
            .map(|(at, _)| at);
        let Some(at) = nearest else { return columns };
        let right = columns.remove(at + 1);
        if let Some(left) = columns.get_mut(at) {
            left.extend(right);
        }
    }
}

fn shift(left: &[f32], right: &[f32]) -> f32 {
    right.iter().copied().fold(f32::MIN, f32::max) - left.iter().copied().fold(f32::MAX, f32::min)
}

fn is_one_column(left: &[f32], right: &[f32], cells: &[Rect]) -> bool {
    let opening = |edges: &[f32]| cells.iter().filter(|cell| edges.contains(&cell.x0)).copied().collect::<Vec<Rect>>();
    let (before, after) = (opening(left), opening(right));
    let side_by_side = before.iter().any(|one| after.iter().any(|other| one.y1.min(other.y1) > one.y0.max(other.y0)));
    let narrowest = before.iter().chain(&after).map(|cell| cell.x1 - cell.x0).fold(f32::MAX, f32::min);
    !side_by_side && shift(left, right) < MAX_SHIFT_SHARE * narrowest
}

#[cfg(test)]
mod tests {
    use super::*;

    fn glyph(text: &str, x: f32, y: f32) -> Glyph {
        Glyph { text: text.to_owned(), x, y, advance: 6.0, size: 10.0, turn: 0, bold: false, colour: None }
    }

    fn ruled(lines: &[f32], lo: f32, hi: f32) -> Vec<Edge> {
        lines.iter().map(|&at| Edge { at, lo, hi }).collect()
    }

    fn row(cells: &[&str]) -> Vec<Option<String>> {
        cells.iter().map(|cell| Some((*cell).to_owned())).collect()
    }

    #[test]
    fn the_innermost_cell_holds_a_glyph() {
        let rules = [ruled(&[0.0, 100.0, 200.0], 0.0, 200.0), ruled(&[20.0, 50.0, 80.0], 20.0, 80.0)].concat();
        let glyphs = vec![
            glyph("a", 30.0, 40.0),
            glyph("b", 60.0, 40.0),
            glyph("c", 30.0, 70.0),
            glyph("d", 60.0, 70.0),
            glyph("w", 5.0, 95.0),
            glyph("x", 150.0, 50.0),
            glyph("y", 50.0, 150.0),
            glyph("z", 150.0, 150.0),
        ];
        for _ in 0..20 {
            let (tables, flow) = split(glyphs.clone(), &rules, &rules);
            let rows: Vec<_> = tables.into_iter().map(|table| table.rows).collect();
            assert_eq!(rows, vec![vec![row(&["w", "x"]), row(&["y", "z"])], vec![row(&["a", "b"]), row(&["c", "d"])]]);
            assert!(flow.is_empty());
        }
    }

    #[test]
    fn a_column_whose_rule_is_offset_in_the_header_stays_one_column() {
        let offset = [ruled(&[0.0, 100.0, 230.0, 300.0], 0.0, 50.0), ruled(&[0.0, 100.0, 200.0, 300.0], 50.0, 100.0)].concat();
        let across = ruled(&[0.0, 50.0, 100.0], 0.0, 300.0);
        let glyphs = [("h", 50.0, 25.0), ("i", 160.0, 25.0), ("j", 260.0, 25.0), ("a", 50.0, 75.0), ("b", 150.0, 75.0), ("c", 250.0, 75.0)];
        let (tables, _) = split(glyphs.map(|(text, x, y)| glyph(text, x, y)).to_vec(), &across, &offset);
        assert_eq!(tables.into_iter().map(|table| table.rows).collect::<Vec<_>>(), [[row(&["h", "i", "j"]), row(&["a", "b", "c"])]]);
    }

    #[test]
    fn a_column_rule_drawn_in_pieces_beside_an_unruled_line_still_parts_the_cells() {
        let across = ruled(&[0.0, 20.0, 80.0], 0.0, 300.0);
        let pieces =
            [ruled(&[0.0, 300.0], 0.0, 80.0), ruled(&[100.0, 200.0], 0.0, 20.0), ruled(&[100.0, 200.0], 20.0, 35.0), ruled(&[100.0, 200.0], 47.0, 80.0)]
                .concat();
        let glyphs = [
            ("h", 50.0, 10.0),
            ("i", 150.0, 10.0),
            ("j", 250.0, 10.0),
            ("a", 50.0, 30.0),
            ("b", 150.0, 30.0),
            ("c", 250.0, 30.0),
            ("d", 50.0, 41.0),
            ("e", 50.0, 60.0),
            ("f", 150.0, 60.0),
            ("g", 250.0, 60.0),
        ];
        let (tables, _) = split(glyphs.map(|(text, x, y)| glyph(text, x, y)).to_vec(), &across, &pieces);
        let read: Vec<Vec<Option<String>>> = tables.into_iter().flat_map(|table| table.rows).collect();
        assert_eq!(read, [row(&["h", "i", "j"]), row(&["a\nd\ne", "b\nf", "c\ng"])]);
    }

    #[test]
    fn a_value_spanning_columns_stands_in_each_of_them_but_a_heading_across_the_row_stands_once() {
        let across = ruled(&[0.0, 20.0, 40.0, 60.0, 80.0], 0.0, 300.0);
        let down = [ruled(&[0.0, 300.0], 0.0, 80.0), ruled(&[100.0], 0.0, 60.0), ruled(&[200.0], 0.0, 20.0), ruled(&[200.0], 40.0, 60.0)].concat();
        let glyphs = [
            ("h", 10.0, 10.0),
            ("i", 150.0, 10.0),
            ("j", 250.0, 10.0),
            ("k", 10.0, 30.0),
            ("A", 150.0, 30.0),
            ("l", 10.0, 50.0),
            ("1", 150.0, 50.0),
            ("2", 250.0, 50.0),
            ("t", 10.0, 70.0),
        ];
        let (tables, _) = split(glyphs.map(|(text, x, y)| glyph(text, x, y)).to_vec(), &across, &down);
        let read: Vec<Vec<Option<String>>> = tables.into_iter().flat_map(|table| table.rows).collect();
        assert_eq!(read, [row(&["h", "i", "j"]), row(&["k", "A", "A"]), row(&["l", "1", "2"]), vec![Some("t".to_owned()), None, None]]);
    }

    #[test]
    fn a_group_heading_in_the_label_columns_stands_once_and_a_value_beside_it_spreads() {
        let across = ruled(&[0.0, 20.0, 40.0, 60.0, 80.0, 100.0], 0.0, 300.0);
        let down = [
            ruled(&[0.0, 300.0], 0.0, 100.0),
            ruled(&[50.0], 40.0, 100.0),
            ruled(&[100.0], 20.0, 40.0),
            ruled(&[100.0], 60.0, 100.0),
            ruled(&[200.0], 20.0, 40.0),
            ruled(&[200.0], 60.0, 80.0),
        ]
        .concat();
        let glyphs = [
            ("T", 25.0, 10.0),
            ("G", 25.0, 30.0),
            ("i", 150.0, 30.0),
            ("j", 250.0, 30.0),
            ("4", 25.0, 50.0),
            ("W", 150.0, 50.0),
            ("6", 25.0, 70.0),
            ("a", 75.0, 70.0),
            ("1", 150.0, 70.0),
            ("2", 250.0, 70.0),
            ("5", 25.0, 90.0),
            ("b", 75.0, 90.0),
            ("V", 150.0, 90.0),
        ];
        let (tables, _) = split(glyphs.map(|(text, x, y)| glyph(text, x, y)).to_vec(), &across, &down);
        let read: Vec<Vec<Option<String>>> = tables.into_iter().flat_map(|table| table.rows).collect();
        let only = |first: &str, second: Option<&str>| vec![Some(first.to_owned()), second.map(str::to_owned), None, None];
        let header = vec![Some("G".to_owned()), None, Some("i".to_owned()), Some("j".to_owned())];
        assert_eq!(read, [only("T", None), header, only("4", Some("W")), row(&["6", "a", "1", "2"]), row(&["5", "b", "V", "V"])]);
    }

    #[test]
    fn a_header_with_an_empty_corner_sets_the_label_width_before_any_heading_below_it() {
        let across = ruled(&[0.0, 20.0, 40.0, 60.0, 80.0], 0.0, 300.0);
        let down = [ruled(&[0.0, 300.0], 0.0, 80.0), ruled(&[50.0], 0.0, 20.0), ruled(&[50.0], 40.0, 80.0), ruled(&[100.0, 200.0], 0.0, 60.0)].concat();
        let glyphs = [
            ("h", 75.0, 10.0),
            ("i", 150.0, 10.0),
            ("j", 250.0, 10.0),
            ("G", 25.0, 30.0),
            ("p", 150.0, 30.0),
            ("q", 250.0, 30.0),
            ("6", 25.0, 50.0),
            ("a", 75.0, 50.0),
            ("1", 150.0, 50.0),
            ("2", 250.0, 50.0),
            ("L", 25.0, 70.0),
            ("V", 150.0, 70.0),
        ];
        let (tables, _) = split(glyphs.map(|(text, x, y)| glyph(text, x, y)).to_vec(), &across, &down);
        let read: Vec<Vec<Option<String>>> = tables.into_iter().flat_map(|table| table.rows).collect();
        let header = vec![Some(String::new()), Some("h".to_owned()), Some("i".to_owned()), Some("j".to_owned())];
        let heading = vec![Some("G".to_owned()), None, Some("p".to_owned()), Some("q".to_owned())];
        assert_eq!(read, [header, heading, row(&["6", "a", "1", "2"]), row(&["L", "V", "V", "V"])]);
    }

    #[test]
    fn a_row_drawn_without_its_column_rules_parts_its_values_by_the_columns_above() {
        let across = ruled(&[0.0, 20.0, 60.0], 0.0, 300.0);
        let down = [ruled(&[0.0, 300.0], 0.0, 60.0), ruled(&[100.0, 200.0], 0.0, 20.0)].concat();
        let lines = [("h", 10.0, 10.0), ("i", 150.0, 10.0), ("j", 250.0, 10.0), ("a", 10.0, 30.0), ("1", 150.0, 30.0), ("2", 250.0, 30.0)];
        let values = [("b", 10.0, 50.0), ("3", 150.0, 50.0), ("4", 250.0, 50.0)];
        let glyphs: Vec<Glyph> = lines.iter().chain(&values).map(|(text, x, y)| glyph(text, *x, *y)).collect();
        let (tables, _) = split(glyphs, &across, &down);
        let read: Vec<Vec<Option<String>>> = tables.into_iter().flat_map(|table| table.rows).collect();
        assert_eq!(read, [row(&["h", "i", "j"]), row(&["a\nb", "1 / 3", "2 / 4"])]);
        let sentence = [("h", 10.0, 10.0), ("i", 150.0, 10.0), ("j", 250.0, 10.0), ("w", 95.0, 30.0), ("o", 101.0, 30.0), ("x", 150.0, 50.0)];
        let (tables, _) = split(sentence.map(|(text, x, y)| glyph(text, x, y)).to_vec(), &across, &down);
        let read: Vec<Vec<Option<String>>> = tables.into_iter().flat_map(|table| table.rows).collect();
        assert_eq!(read, [row(&["h", "i", "j"]), vec![Some("wo\nx".to_owned()), None, None]]);
    }

    #[test]
    fn a_grid_that_cuts_a_word_is_no_table() {
        let rules = ruled(&[0.0, 100.0, 200.0], 0.0, 200.0);
        let glyphs = vec![glyph("a", 92.0, 50.0), glyph("b", 98.0, 50.0), glyph("y", 50.0, 150.0), glyph("z", 150.0, 150.0)];
        let (tables, flow) = split(glyphs, &rules, &rules);
        assert!(tables.is_empty());
        assert_eq!(flow.len(), 4);
    }
}
