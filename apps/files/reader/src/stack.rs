use crate::Line;

const SPACE: f32 = 0.3;
const PADDING: f32 = 1.0;
const RUNNING_ON: &[&str] = &[
    "und",
    "oder",
    "bzw.",
    "sowie",
    "als",
    "bis",
    "von",
    "ab",
    "mit",
    "für",
    "je",
    "pro",
    "zu",
    "in",
    "im",
    "nach",
    "gemäß",
    "über",
    "unter",
    "höchstens",
    "mindestens",
    "nicht",
    "mehr",
    "weniger",
];
const UNITS: &[&str] = &["m", "m²", "m³", "cm", "mm", "km", "kWh", "kW", "kg", "t", "h", "min", "s", "l"];

pub(crate) fn stacked_from(lines: &[Line], width: f32) -> Vec<bool> {
    let mut stacked = vec![false; lines.len()];

    for (at, (before, line)) in lines.iter().zip(lines.iter().skip(1)).enumerate() {
        if let Some(flag) = stacked.get_mut(at + 1) {
            *flag = opens_a_value(&before.text)
                && opens_a_value(&line.text)
                && closes_a_value(&before.text)
                && (would_fit(before, line, width) || (is_a_value(&before.text) && is_a_value(&line.text)));
        }
    }
    stacked
}

fn would_fit(before: &Line, line: &Line, width: f32) -> bool {
    let chars = line.text.chars().count().max(1) as f32;
    let first = line.text.split_whitespace().next().unwrap_or_default().chars().count() as f32;
    let word = (line.bounds.x1 - line.bounds.x0) * first / chars;
    before.bounds.x1 - before.bounds.x0 + SPACE * line.size + word <= width - PADDING * line.size
}

fn opens_a_value(text: &str) -> bool {
    let first = text.split_whitespace().next().unwrap_or_default();
    first.starts_with(|char: char| char.is_ascii_digit() || matches!(char, '≤' | '≥' | '<' | '>')) || is_class(first)
}

fn is_a_value(text: &str) -> bool {
    text.split_whitespace().all(|token| {
        is_class(token)
            || token.starts_with(|char: char| char.is_ascii_digit() || matches!(char, '≤' | '≥' | '<' | '>' | '('))
            || UNITS.contains(&token)
            || matches!(token, "und" | "oder")
    })
}

fn is_class(token: &str) -> bool {
    let token = token.trim_end_matches([',', ';']);
    let head = token.split('-').next().unwrap_or_default();
    let capital = head.starts_with(|char: char| char.is_ascii_uppercase());
    let plain = token.chars().all(|char| char.is_ascii_uppercase() || char.is_ascii_digit());
    capital && (plain || (token.contains('-') && head.chars().count() <= 4))
}

fn closes_a_value(text: &str) -> bool {
    let last = text.split_whitespace().last().unwrap_or_default();
    let running = RUNNING_ON.contains(&last) || last.ends_with([',', '-', '–', '/', '≤', '≥', '<', '>']);
    let lower = last.starts_with(|char: char| char.is_lowercase()) && !UNITS.contains(&last);
    !(running || lower)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::Rect;

    fn line(text: &str, width: f32, row: f32) -> Line {
        Line {
            text: text.to_owned(),
            bounds: Rect { x0: 10.0, y0: row * 12.0, x1: 10.0 + width, y1: row * 12.0 + 10.0 },
            size: 10.0,
            bold: false,
            tints: Vec::new(),
        }
    }

    #[test]
    fn a_value_set_under_another_that_would_have_fit_beside_it_is_stacked() {
        assert_eq!(stacked_from(&[line("REI 60", 30.0, 0.0), line("EI 60", 25.0, 1.0)], 120.0), [false, true]);
        assert_eq!(stacked_from(&[line("≤ 2 Wohnungen", 60.0, 0.0), line("1 Betriebseinheit", 70.0, 1.0)], 120.0), [false, true]);
        assert_eq!(stacked_from(&[line("REI 90 und A2", 60.0, 0.0), line("EI 90 und A2", 55.0, 1.0)], 65.0), [false, true]);
    }

    #[test]
    fn a_line_wrapped_for_want_of_room_or_running_on_is_one_value() {
        assert_eq!(stacked_from(&[line("REI 90 und A2 sowie in den", 110.0, 0.0), line("EI 90", 25.0, 1.0)], 120.0), [false, false]);
        assert_eq!(stacked_from(&[line("höchstens", 40.0, 0.0), line("1200 m²", 35.0, 1.0)], 120.0), [false, false]);
        assert_eq!(stacked_from(&[line("GK 5 mit mechanischer", 90.0, 0.0), line("Belüftungsanlage", 70.0, 1.0)], 200.0), [false, false]);
        assert_eq!(stacked_from(&[line("Elektrische Energie", 80.0, 0.0), line("(Monatswerte)", 60.0, 1.0)], 200.0), [false, false]);
        assert_eq!(
            stacked_from(&[line("Sammellüftungen von Nassräumen, Leitungen", 150.0, 0.0), line("6.2 von kontrollierten", 80.0, 1.0)], 400.0),
            [false, false]
        );
        assert_eq!(stacked_from(&[line("> 600 und ≤", 50.0, 0.0), line("1.200", 20.0, 1.0)], 200.0), [false, false]);
    }
}
