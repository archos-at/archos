use super::chars::{Soft, Wraps, is_horizontal_space, is_line_break, is_mark, is_space, is_upper, is_word_char};
use unicode_normalization::UnicodeNormalization;

const IGNORABLE: [char; 6] = ['\u{ad}', '\u{200b}', '\u{200c}', '\u{200d}', '\u{2060}', '\u{feff}'];
pub(crate) const BREAK_HYPHENS: [char; 3] = ['-', '\u{2010}', '\u{2011}'];

#[derive(Debug)]
pub(crate) struct Reading {
    pub(crate) text: Vec<char>,
    starts: Option<Vec<usize>>,
    pub(crate) soft: Soft,
    pub(crate) wraps: Wraps,
}

impl Reading {
    pub(crate) fn original(&self, start: usize, end: usize) -> (usize, usize) {
        let Some(starts) = &self.starts else { return (start, end) };
        let at = |index: usize| starts.get(index).copied();
        (at(start).unwrap_or(start), end.checked_sub(1).and_then(at).map_or(end, |last| last + 1))
    }
}

fn line_break_at(text: &[char], index: usize) -> usize {
    match (text.get(index), text.get(index + 1)) {
        (Some('\r'), Some('\n')) => index + 2,
        (Some(sign), _) if is_line_break(*sign) => index + 1,
        _ => index,
    }
}

fn skip_blank(text: &[char], mut index: usize) -> usize {
    while text.get(index).is_some_and(|sign| is_horizontal_space(*sign) || IGNORABLE.contains(sign)) {
        index += 1;
    }
    index
}

fn hyphenation_end(text: &[char], index: usize, before: Option<char>) -> usize {
    if !before.is_some_and(is_word_char) {
        return index;
    }
    let cursor = skip_blank(text, index + 1);
    let broken = line_break_at(text, cursor);
    if broken == cursor {
        return index;
    }
    let broken = skip_blank(text, broken);
    if text.get(broken).copied().is_some_and(is_word_char) { broken } else { index }
}

pub(crate) fn read(text: &[char]) -> Reading {
    let dropped = |sign: &char| BREAK_HYPHENS.contains(sign) || IGNORABLE.contains(sign);
    if !text.iter().any(dropped) {
        return Reading { text: text.to_vec(), starts: None, soft: Soft::new(), wraps: Wraps::new() };
    }
    let mut kept: Vec<char> = Vec::with_capacity(text.len());
    let mut starts: Vec<usize> = Vec::with_capacity(text.len());
    let mut soft = Soft::new();
    let mut wraps = Wraps::new();
    let mut cursor = 0;
    let mut before = None;
    for (index, sign) in text.iter().enumerate().filter(|(_, sign)| dropped(sign)) {
        if index < cursor {
            continue;
        }
        if index > cursor {
            kept.extend(text.get(cursor..index).unwrap_or_default());
            starts.extend(cursor..index);
            before = index.checked_sub(1).and_then(|last| text.get(last)).copied();
        }
        cursor = index + 1;
        if IGNORABLE.contains(sign) {
            soft.insert(starts.len());
            continue;
        }
        let end = hyphenation_end(text, index, before);
        if end > index {
            wraps.insert(starts.len());
            cursor = end;
        }
        if end > index && !text.get(end).copied().is_some_and(is_upper) {
            continue;
        }
        kept.push(*sign);
        starts.push(index);
        before = Some(*sign);
    }
    kept.extend(text.get(cursor..).unwrap_or_default());
    starts.extend(cursor..text.len());
    Reading { text: kept, starts: Some(starts), soft, wraps }
}

fn clusters(text: &[char]) -> impl Iterator<Item = (usize, usize)> + '_ {
    let mut start = 0;
    (1..=text.len()).filter_map(move |index| {
        let ends = text.get(index).is_none_or(|sign| !is_mark(*sign));
        ends.then(|| (std::mem::replace(&mut start, index), index))
    })
}

fn fold_cluster(cluster: &[char]) -> String {
    let lowered = cluster.iter().copied().nfkc().collect::<String>().to_lowercase();
    let mut folded = String::with_capacity(lowered.len());
    for sign in lowered.chars() {
        match sign {
            'ς' => folded.push('σ'),
            'ä' => folded.push_str("ae"),
            'ö' => folded.push_str("oe"),
            'ü' => folded.push_str("ue"),
            'ß' => folded.push_str("ss"),
            other => folded.push(other),
        }
    }
    folded
}

pub(crate) fn fold(text: &[char]) -> Vec<char> {
    clusters(text).flat_map(|(start, end)| fold_cluster(text.get(start..end).unwrap_or_default()).chars().collect::<Vec<_>>()).collect()
}

#[derive(Debug)]
pub(crate) struct Folded {
    pub(crate) text: Vec<char>,
    pub(crate) starts: Vec<usize>,
    pub(crate) ends: Vec<usize>,
}

pub(crate) fn fold_mapped(text: &[char]) -> Folded {
    let mut folded = Folded { text: Vec::with_capacity(text.len()), starts: Vec::with_capacity(text.len()), ends: Vec::with_capacity(text.len()) };
    for (start, end) in clusters(text) {
        for sign in fold_cluster(text.get(start..end).unwrap_or_default()).chars() {
            folded.text.push(sign);
            folded.starts.push(start);
            folded.ends.push(end);
        }
    }
    folded
}

pub(crate) fn split_words(text: &[char]) -> Vec<Vec<char>> {
    text.split(|sign| is_space(*sign)).filter(|word| !word.is_empty()).map(<[char]>::to_vec).collect()
}
