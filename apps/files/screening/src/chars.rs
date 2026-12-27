use std::collections::BTreeSet;
use unicode_properties::{GeneralCategory, GeneralCategoryGroup, UnicodeGeneralCategory};

pub(crate) const WHITESPACE: [char; 25] = [
    '\t', '\n', '\u{b}', '\u{c}', '\r', ' ', '\u{85}', '\u{a0}', '\u{1680}', '\u{2000}', '\u{2001}', '\u{2002}', '\u{2003}', '\u{2004}', '\u{2005}',
    '\u{2006}', '\u{2007}', '\u{2008}', '\u{2009}', '\u{200a}', '\u{2028}', '\u{2029}', '\u{202f}', '\u{205f}', '\u{3000}',
];

pub(crate) type Soft = BTreeSet<usize>;
pub(crate) type Wraps = BTreeSet<usize>;

pub(crate) fn is_space(sign: char) -> bool {
    WHITESPACE.contains(&sign)
}

pub(crate) fn is_line_break(sign: char) -> bool {
    matches!(sign, '\n' | '\u{b}' | '\u{c}' | '\r' | '\u{85}' | '\u{2028}' | '\u{2029}')
}

pub(crate) fn is_horizontal_space(sign: char) -> bool {
    is_space(sign) && !is_line_break(sign)
}

pub(crate) fn is_mark(sign: char) -> bool {
    sign.general_category_group() == GeneralCategoryGroup::Mark
}

pub(crate) fn is_letter(sign: char) -> bool {
    sign.general_category_group() == GeneralCategoryGroup::Letter
}

pub(crate) fn is_word_char(sign: char) -> bool {
    matches!(sign.general_category_group(), GeneralCategoryGroup::Letter | GeneralCategoryGroup::Number)
}

pub(crate) fn is_upper(sign: char) -> bool {
    sign.general_category() == GeneralCategory::UppercaseLetter
}

fn is_decimal(sign: char) -> bool {
    sign.general_category() == GeneralCategory::DecimalNumber
}

pub(crate) fn digit_value(sign: char) -> Option<u8> {
    if sign.is_ascii() {
        return sign.to_digit(10).and_then(|value| u8::try_from(value).ok());
    }
    if !is_decimal(sign) {
        return None;
    }
    let mut zero = u32::from(sign);
    while zero.checked_sub(1).and_then(char::from_u32).is_some_and(is_decimal) {
        zero -= 1;
    }
    u8::try_from((u32::from(sign) - zero) % 10).ok()
}

pub(crate) fn digit_at(text: &[char], index: usize) -> Option<u8> {
    text.get(index).copied().and_then(digit_value)
}

pub(crate) fn skip_separator(text: &[char], index: usize, marks: &str) -> usize {
    let mut cursor = index;
    match text.get(cursor) {
        Some(sign) if is_space(*sign) => {
            while text.get(cursor).copied().is_some_and(is_space) {
                cursor += 1;
            }
        }
        Some(sign) if marks.contains(*sign) => cursor += 1,
        _ => {}
    }
    cursor
}

pub(crate) fn digit_touches(text: &[char], index: usize, soft: &Soft) -> bool {
    digit_at(text, index).is_some() && !soft.contains(&index)
}

pub(crate) fn digits_at(text: &[char], index: usize, count: usize) -> Option<String> {
    (0..count).map(|offset| digit_at(text, index + offset).map(|value| char::from(b'0' + value))).collect()
}

pub(crate) fn find(text: &[char], needle: &[char], from: usize) -> Option<usize> {
    if needle.is_empty() {
        return (from <= text.len()).then_some(from);
    }
    text.get(from..)?.windows(needle.len()).position(|window| window == needle).map(|at| at + from)
}

pub(crate) fn starts_with(text: &[char], needle: &[char], at: usize) -> bool {
    text.get(at..).is_some_and(|rest| rest.starts_with(needle))
}

pub(crate) fn has_word(folded: &[char], words: &[&str]) -> bool {
    words.iter().any(|word| {
        let word: Vec<char> = word.chars().collect();
        let mut at = find(folded, &word, 0);
        while let Some(found) = at {
            if found == 0 || !found.checked_sub(1).and_then(|before| folded.get(before)).copied().is_some_and(is_letter) {
                return true;
            }
            at = find(folded, &word, found + 1);
        }
        false
    })
}
