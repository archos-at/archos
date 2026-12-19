use crate::{Line, Tinted};

const HANGS_BY: f32 = 0.5;

pub(crate) type Cell = Option<Vec<Tinted>>;

pub(crate) fn written(lines: Vec<Line>) -> Vec<Tinted> {
    let hanging = hanging_number(&lines);
    let mut texts: Vec<Tinted> = lines.into_iter().map(|line| Tinted { text: line.text, tints: line.tints }).collect();
    let Some((at, number, rest)) = hanging else { return texts };
    if rest.text.is_empty() {
        texts.remove(at);
    } else if let Some(line) = texts.get_mut(at) {
        *line = rest;
    }
    if let Some(first) = texts.first_mut() {
        let mut opened = number;
        opened.push_str(" ");
        opened.push(first);
        *first = opened;
    }
    texts
}

fn hanging_number(lines: &[Line]) -> Option<(usize, Tinted, Tinted)> {
    let hangs = |at: usize, line: &Line| {
        let others = lines.iter().enumerate().filter(|(other, _)| *other != at);
        others.map(|(_, other)| other.bounds.x0).fold(f32::MAX, f32::min) - line.bounds.x0 > HANGS_BY * line.size
    };
    lines.iter().enumerate().skip(1).find(|(at, line)| hangs(*at, line)).and_then(|(at, line)| {
        let (number, rest) = line.text.split_once(' ').unwrap_or((line.text.as_str(), ""));
        let rest_from = line.text.len() - rest.trim_start().len();
        is_number(number).then(|| (at, Tinted::of(&line.text, &line.tints, 0..number.len()), Tinted::of(&line.text, &line.tints, rest_from..line.text.len())))
    })
}

fn is_number(text: &str) -> bool {
    text.split('.').all(|part| !part.is_empty() && part.chars().all(|digit| digit.is_ascii_digit()))
}

pub(crate) fn rows(row: Vec<Cell>) -> Vec<Vec<Option<Tinted>>> {
    let lists = lists(&row).max(stacked(&row));
    if lists == 0 {
        return vec![row.into_iter().map(|cell| cell.map(|lines| Tinted::joined(&lines, "\n"))).collect()];
    }
    let entry = |at: usize| row.iter().map(|cell| cell.as_ref().map(|lines| lines.get(at).cloned().unwrap_or_default())).collect();
    (0..lists).map(entry).collect()
}

fn lists(row: &[Cell]) -> usize {
    let mut filled = row.iter().flatten().filter(|lines| !lines.is_empty());
    let Some(labels) = filled.next().filter(|labels| labels.len() > 1) else { return 0 };
    let opens_an_entry = |line: &Tinted| line.text.starts_with(|first: char| first.is_uppercase() || first.is_ascii_digit());
    let mut beside = filled.peekable();
    let listed = beside.peek().is_some() && beside.all(|lines| lines.len() == labels.len()) && labels.iter().all(opens_an_entry);
    if listed { labels.len() } else { 0 }
}

fn stacked(row: &[Cell]) -> usize {
    let filled: Vec<&Vec<Tinted>> = row.iter().flatten().filter(|lines| !lines.is_empty()).collect();
    let tall: Vec<&Vec<Tinted>> = filled.iter().copied().filter(|lines| lines.len() > 1).collect();
    let Some(count) = tall.first().map(|lines| lines.len()) else { return 0 };
    let even = tall.len() > 1 && tall.iter().all(|lines| lines.len() == count);
    let holds_a_place = tall.iter().any(|lines| lines.iter().any(|line| is_placeholder(&line.text)));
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

    fn cell(lines: &[&str]) -> Cell {
        Some(lines.iter().map(|line| Tinted::plain(line)).collect())
    }

    fn texts(lines: Vec<Tinted>) -> Vec<String> {
        lines.into_iter().map(|line| line.text).collect()
    }

    #[test]
    fn a_number_hanging_beside_a_wrapped_label_opens_the_label() {
        let alone = vec![line("Decken über dem obersten", 80.0), line("4.1", 50.0), line("Geschoß", 80.0)];
        assert_eq!(texts(written(alone)), ["4.1 Decken über dem obersten", "Geschoß"]);
        let on_a_line = vec![line("zwischen Wohnungen bzw.", 80.0), line("2.4 Betriebseinheiten", 50.0), line("in Reihenhäusern", 80.0)];
        assert_eq!(texts(written(on_a_line)), ["2.4 zwischen Wohnungen bzw.", "Betriebseinheiten", "in Reihenhäusern"]);
    }

    #[test]
    fn a_number_that_does_not_hang_stays_where_it_is() {
        assert_eq!(texts(written(vec![line("höchstens", 50.0), line("1200 m²", 50.0)])), ["höchstens", "1200 m²"]);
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
        let cell = written(vec![line("zwischen Wohnungen bzw.", 80.0), wrapped]);
        let joined = Tinted::joined(&cell, "\n");
        let run = joined.tints.iter().map(|tint| &joined.text[tint.start..tint.end]).collect::<Vec<_>>();
        assert_eq!(run, ["Betriebseinheiten"]);
    }
}
