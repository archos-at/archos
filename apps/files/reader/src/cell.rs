use crate::{Line, Tinted};

const HANGS_BY: f32 = 0.5;
const ALIGNED_WITHIN: f32 = 0.25;

#[derive(Debug, Clone, Default)]
pub(crate) struct Placed {
    pub(crate) line: Tinted,
    top: f32,
    bottom: f32,
    stacked: bool,
}

impl Placed {
    fn middle(&self) -> f32 {
        (self.top + self.bottom) / 2.0
    }
}

pub(crate) type Cell = Option<Vec<Placed>>;

pub(crate) fn written(lines: Vec<Line>, width: f32) -> Vec<Placed> {
    let lines = opened(lines);
    let stacked = crate::stack::stacked_from(&lines, width);
    lines
        .into_iter()
        .zip(stacked)
        .map(|(line, stacked)| Placed { top: line.bounds.y0, bottom: line.bounds.y1, stacked, line: Tinted { text: line.text, tints: line.tints } })
        .collect()
}

fn opened(mut lines: Vec<Line>) -> Vec<Line> {
    let Some((at, number, rest)) = hanging_number(&lines) else { return lines };
    let hangs_from = lines.get(at).map_or(f32::MAX, |line| line.bounds.x0);
    if rest.text.is_empty() {
        lines.remove(at);
    } else if let Some(line) = lines.get_mut(at) {
        (line.text, line.tints) = (rest.text, rest.tints);
    }
    if let Some(first) = lines.first_mut() {
        let mut label = number;
        label.push_str(" ");
        label.push(&Tinted { text: std::mem::take(&mut first.text), tints: std::mem::take(&mut first.tints) });
        (first.text, first.tints) = (label.text, label.tints);
        first.bounds.x0 = first.bounds.x0.min(hangs_from);
    }
    lines
}

fn hanging_number(lines: &[Line]) -> Option<(usize, Tinted, Tinted)> {
    let hangs = |at: usize, line: &Line| {
        let others: Vec<&Line> = lines.iter().enumerate().filter(|(other, _)| *other != at).map(|(_, other)| other).collect();
        let text_from = others.iter().map(|other| other.bounds.x0).fold(f32::MAX, f32::min);
        text_from - line.bounds.x0 > HANGS_BY * line.size && !shares_right_edge_or_middle(line, &others)
    };
    lines.iter().enumerate().skip(1).find(|(at, line)| hangs(*at, line)).and_then(|(at, line)| {
        let (number, rest) = line.text.split_once(' ').unwrap_or((line.text.as_str(), ""));
        let rest_from = line.text.len() - rest.trim_start().len();
        is_number(number).then(|| (at, Tinted::of(&line.text, &line.tints, 0..number.len()), Tinted::of(&line.text, &line.tints, rest_from..line.text.len())))
    })
}

fn shares_right_edge_or_middle(line: &Line, others: &[&Line]) -> bool {
    let near = |a: f32, b: f32| (a - b).abs() <= ALIGNED_WITHIN * line.size;
    let middle = |line: &Line| (line.bounds.x0 + line.bounds.x1) / 2.0;
    others.iter().all(|other| near(other.bounds.x1, line.bounds.x1)) || others.iter().all(|other| near(middle(other), middle(line)))
}

fn is_number(text: &str) -> bool {
    text.split('.').all(|part| !part.is_empty() && part.chars().all(|digit| digit.is_ascii_digit()))
}

pub(crate) fn rows(row: Vec<Cell>) -> Vec<Vec<Option<Tinted>>> {
    if let Some(banded) = banded(&row) {
        return banded;
    }
    let lists = lists(&row).max(stacked(&row));
    if lists == 0 {
        return vec![row.into_iter().map(|cell| cell.map(|lines| joined(&lines))).collect()];
    }
    let entry = |at: usize| row.iter().map(|cell| cell.as_ref().map(|lines| lines.get(at).map(|placed| placed.line.clone()).unwrap_or_default())).collect();
    (0..lists).map(entry).collect()
}

fn joined<'a>(lines: impl IntoIterator<Item = &'a Placed>) -> Tinted {
    let mut joined = Tinted::default();
    for (at, placed) in lines.into_iter().enumerate() {
        if at > 0 {
            joined.push_str(if placed.stacked { " / " } else { "\n" });
        }
        joined.push(&placed.line);
    }
    joined
}

fn banded(row: &[Cell]) -> Option<Vec<Vec<Option<Tinted>>>> {
    let (label_at, labels) = row.iter().enumerate().find_map(|(at, cell)| cell.as_ref().filter(|lines| !lines.is_empty()).map(|lines| (at, lines)))?;
    let items = items(labels);
    let tall = row.iter().enumerate().any(|(at, cell)| at != label_at && cell.as_ref().is_some_and(|lines| lines.len() > 1));
    if items.len() < 2 || !tall {
        return None;
    }
    let bands: Vec<(f32, f32)> = items.iter().filter_map(|item| Some((item.first()?.top, item.last()?.bottom))).collect();
    let mut rows = vec![vec![None; row.len()]; items.len()];
    for (at, cell) in row.iter().enumerate() {
        let Some(lines) = cell else { continue };
        let parts: Vec<Vec<&Placed>> = if at == label_at { items.iter().map(|item| item.iter().collect()).collect() } else { by_band(lines, &bands)? };
        for (part, sub) in parts.into_iter().zip(rows.iter_mut()) {
            *sub.get_mut(at)? = Some(joined(part));
        }
    }
    Some(rows)
}

fn items(labels: &[Placed]) -> Vec<&[Placed]> {
    let opens = |placed: &Placed| opens_an_item(&placed.line.text);
    if !labels.first().is_some_and(opens) {
        return Vec::new();
    }
    let starts: Vec<usize> = labels.iter().enumerate().filter(|(_, placed)| opens(placed)).map(|(at, _)| at).collect();
    starts.iter().zip(starts.iter().skip(1).copied().chain([labels.len()])).filter_map(|(&start, end)| labels.get(start..end)).collect()
}

fn opens_an_item(text: &str) -> bool {
    let first = text.split_whitespace().next().unwrap_or_default();
    matches!(first, "-" | "–" | "•") || (first.contains('.') && is_number(first) && text.len() > first.len())
}

fn by_band<'a>(lines: &'a [Placed], bands: &[(f32, f32)]) -> Option<Vec<Vec<&'a Placed>>> {
    let mut parts = vec![Vec::new(); bands.len()];
    for placed in lines {
        let band = bands.iter().position(|(top, bottom)| (*top..=*bottom).contains(&placed.middle()))?;
        parts.get_mut(band)?.push(placed);
    }
    Some(parts)
}

fn lists(row: &[Cell]) -> usize {
    let mut filled = row.iter().flatten().filter(|lines| !lines.is_empty());
    let Some(labels) = filled.next().filter(|labels| labels.len() > 1) else { return 0 };
    let opens_an_entry = |placed: &Placed| placed.line.text.starts_with(|first: char| first.is_uppercase() || first.is_ascii_digit());
    let mut beside = filled.peekable();
    let listed = beside.peek().is_some() && beside.all(|lines| lines.len() == labels.len()) && labels.iter().all(opens_an_entry);
    if listed { labels.len() } else { 0 }
}

fn stacked(row: &[Cell]) -> usize {
    let filled: Vec<&Vec<Placed>> = row.iter().flatten().filter(|lines| !lines.is_empty()).collect();
    let tall: Vec<&Vec<Placed>> = filled.iter().copied().filter(|lines| lines.len() > 1).collect();
    let Some(count) = tall.first().map(|lines| lines.len()) else { return 0 };
    let even = tall.len() > 1 && tall.iter().all(|lines| lines.len() == count);
    let holds_a_place = tall.iter().any(|lines| lines.iter().any(|placed| is_placeholder(&placed.line.text)));
    if even && holds_a_place { count } else { 0 }
}

fn is_placeholder(text: &str) -> bool {
    let text = text.trim();
    !text.is_empty() && text.chars().all(|dash| matches!(dash, '-' | '–' | '—'))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::Rect;

    fn line(text: &str, x0: f32) -> Line {
        Line { text: text.to_owned(), bounds: Rect { x0, y0: 0.0, x1: x0 + 100.0, y1: 10.0 }, size: 10.0, bold: false, tints: Vec::new() }
    }

    fn wide(text: &str, x0: f32, x1: f32) -> Line {
        let mut line = line(text, x0);
        line.bounds.x1 = x1;
        line
    }

    fn placed(text: &str, row: f32) -> Placed {
        Placed { line: Tinted::plain(text), top: row * 12.0, bottom: row * 12.0 + 10.0, stacked: false }
    }

    fn cell(lines: &[&str]) -> Cell {
        Some(lines.iter().enumerate().map(|(row, line)| placed(line, row as f32)).collect())
    }

    fn at_rows(lines: &[(&str, f32)]) -> Cell {
        Some(lines.iter().map(|(line, row)| placed(line, *row)).collect())
    }

    fn texts(lines: Vec<Placed>) -> Vec<String> {
        lines.into_iter().map(|placed| placed.line.text).collect()
    }

    fn read(row: Vec<Cell>) -> Vec<Vec<String>> {
        rows(row).into_iter().map(|row| row.into_iter().map(|cell| cell.map(|cell| cell.text).unwrap_or_default()).collect()).collect()
    }

    #[test]
    fn a_number_hanging_beside_a_wrapped_label_opens_the_label() {
        let alone = vec![line("Decken über dem obersten", 80.0), line("4.1", 50.0), line("Geschoß", 80.0)];
        assert_eq!(texts(written(alone, 1000.0)), ["4.1 Decken über dem obersten", "Geschoß"]);
        let on_a_line = vec![line("zwischen Wohnungen bzw.", 80.0), line("2.4 Betriebseinheiten", 50.0), line("in Reihenhäusern", 80.0)];
        assert_eq!(texts(written(on_a_line, 1000.0)), ["2.4 zwischen Wohnungen bzw.", "Betriebseinheiten", "in Reihenhäusern"]);
    }

    #[test]
    fn values_are_told_apart_on_the_lines_a_hanging_number_leaves() {
        let running_on = vec![line("REI 60 und", 80.0), line("2.4", 50.0), line("EI 60", 80.0)];
        assert_eq!(joined(&written(running_on, 1000.0)).text, "2.4 REI 60 und\nEI 60");
        let stacked = vec![line("REI 60", 80.0), line("2.4", 50.0), line("EI 60", 80.0)];
        assert_eq!(joined(&written(stacked, 1000.0)).text, "2.4 REI 60 / EI 60");
    }

    #[test]
    fn a_number_that_does_not_hang_stays_where_it_is() {
        assert_eq!(texts(written(vec![line("höchstens", 50.0), line("1200 m²", 50.0)], 1000.0)), ["höchstens", "1200 m²"]);
    }

    #[test]
    fn a_number_wider_than_the_right_aligned_or_centred_lines_around_it_does_not_hang() {
        let right_aligned = vec![wide("950", 183.3, 200.0), wide("1.200", 175.0, 200.0)];
        assert_eq!(texts(written(right_aligned, 1000.0)), ["950", "1.200"]);
        let centred = vec![wide("mind.", 137.0, 163.0), wide("90 cm breit", 124.0, 176.0)];
        assert_eq!(texts(written(centred, 1000.0)), ["mind.", "90 cm breit"]);
    }

    #[test]
    fn right_aligned_values_stay_on_the_rows_of_their_labels() {
        let labels = Some(written(vec![wide("Büro", 50.0, 72.0), wide("Lager", 50.0, 76.0)], 1000.0));
        let values = Some(written(vec![wide("950", 183.3, 200.0), wide("1.200", 175.0, 200.0)], 1000.0));
        assert_eq!(read(vec![labels, values]), [["Büro", "950"], ["Lager", "1.200"]]);
    }

    #[test]
    fn a_wrapped_cell_stays_one_row() {
        let labelled = vec![cell(&["Büronutzung oder", "büroähnliche Nutzung"]), cell(&["1.600 m²"]), cell(&["60 m"])];
        assert_eq!(rows(labelled).len(), 1);
        let two_values = vec![cell(&["2.1 im obersten Geschoß"]), cell(&["-"]), cell(&["REI 30", "EI 30"]), cell(&["REI 60", "EI 60"])];
        assert_eq!(rows(two_values).len(), 1);
        let header = vec![cell(&["Elektrische Energie", "(Monatswerte)"]), cell(&["fPE", "[---]"])];
        assert_eq!(rows(header).len(), 1);
    }

    #[test]
    fn values_stacked_beside_a_placeholder_are_rows() {
        let class = vec![cell(&["4"]), cell(&["≤ 4"]), cell(&["≤ 11"]), cell(&["1", "--"]), cell(&["--", "je ≤ 400"])];
        let read: Vec<Vec<Option<String>>> = rows(class).into_iter().map(|row| row.into_iter().map(|cell| cell.map(|cell| cell.text)).collect()).collect();
        let text = |cells: [&str; 5]| cells.map(|cell| Some(cell.to_owned())).to_vec();
        assert_eq!(read, [text(["4", "≤ 4", "≤ 11", "1", "--"]), text(["", "", "", "--", "je ≤ 400"])]);
        let alone = vec![cell(&["1"]), cell(&["≤ 3"]), cell(&["≤ 2 Wohnungen", "1 Betriebseinheit"]), cell(&["--"])];
        assert_eq!(rows(alone).len(), 1);
    }

    #[test]
    fn sub_items_stacked_in_one_cell_are_rows_and_each_value_stays_on_the_line_of_its_item() {
        let label = at_rows(&[
            ("1.2.1 Gesamtsystem oder", 0.0),
            ("1.2.2 Einzelkomponenten", 1.0),
            ("- Außenschicht", 2.0),
            ("- Unterkonstruktion stabförmig /", 3.0),
            ("punktförmig", 4.0),
            ("- Dämmschicht bzw. Wärmedämmung", 5.0),
        ]);
        let first = at_rows(&[("E", 0.0), ("E", 2.0), ("E / E", 3.5), ("E", 5.0)]);
        let fourth = at_rows(&[("B-d1 (1)", 0.0), ("A2-d1 (2)", 2.0), ("D / A2", 3.5), ("B (2)", 5.0)]);
        let row = |cells: [&str; 3]| cells.map(str::to_owned).to_vec();
        assert_eq!(
            read(vec![label, first, fourth]),
            [
                row(["1.2.1 Gesamtsystem oder", "E", "B-d1 (1)"]),
                row(["1.2.2 Einzelkomponenten", "", ""]),
                row(["- Außenschicht", "E", "A2-d1 (2)"]),
                row(["- Unterkonstruktion stabförmig /\npunktförmig", "E / E", "D / A2"]),
                row(["- Dämmschicht bzw. Wärmedämmung", "E", "B (2)"]),
            ]
        );
    }

    #[test]
    fn a_value_between_the_items_keeps_the_row_whole() {
        let label = at_rows(&[("1.2.1 Gesamtsystem", 0.0), ("1.2.2 Einzelkomponenten", 2.0)]);
        let between = at_rows(&[("REI 30", 1.0), ("EI 30", 2.0), ("E 30", 3.0)]);
        assert_eq!(rows(vec![label, between]).len(), 1);
        let one_item = at_rows(&[("2.1 Wandbekleidungen", 0.0), ("im Treppenhaus", 1.0)]);
        assert_eq!(rows(vec![one_item, cell(&["D", "C"])]).len(), 1);
    }

    #[test]
    fn lists_standing_side_by_side_are_rows() {
        let doors = vec![cell(&["T1", "T2"]), None, cell(&["90", "100"])];
        let read: Vec<Vec<Option<String>>> = rows(doors).into_iter().map(|row| row.into_iter().map(|cell| cell.map(|cell| cell.text)).collect()).collect();
        assert_eq!(read, [[Some("T1".to_owned()), None, Some("90".to_owned())], [Some("T2".to_owned()), None, Some("100".to_owned())]]);
    }

    #[test]
    fn a_coloured_run_stays_on_its_words_when_a_hanging_number_opens_the_cell() {
        let blue = crate::Colour([0, 0, 255]);
        let mut wrapped = line("2.4 Betriebseinheiten", 50.0);
        wrapped.tints = vec![crate::Tint { start: 4, end: 21, colour: blue }];
        let cell = written(vec![line("zwischen Wohnungen bzw.", 80.0), wrapped], 1000.0);
        let joined = joined(&cell);
        let run = joined.tints.iter().map(|tint| &joined.text[tint.start..tint.end]).collect::<Vec<_>>();
        assert_eq!(run, ["Betriebseinheiten"]);
    }
}
