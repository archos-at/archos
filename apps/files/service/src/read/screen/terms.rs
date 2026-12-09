use super::Span;
use super::chars::{find, is_letter, is_mark, is_space, is_word_char, starts_with};
use super::reading::{Folded, fold_mapped};
use crate::api::wire::Found;

const SPLIT_TERM_MIN: usize = 8;
const TERM_FRAGMENT: usize = 3;
const TERM_JOINERS: [char; 4] = [' ', '-', '\u{2010}', '\u{2011}'];

fn word_end(text: &[char], mut end: usize) -> usize {
    while text.get(end).is_some_and(|sign| is_word_char(*sign) || is_mark(*sign)) {
        end += 1;
    }
    end
}

fn starts_a_word(folded: &Folded, text: &[char], index: usize) -> bool {
    let Some(before) = index.checked_sub(1) else { return true };
    let previous = folded.starts.get(before).copied();
    previous != folded.starts.get(index).copied() && !previous.and_then(|at| text.get(at)).copied().is_some_and(is_letter)
}

fn words_end(folded: &[char], start: usize, words: &[Vec<char>]) -> Option<usize> {
    let mut cursor = start;
    for (position, word) in words.iter().enumerate() {
        let gap = cursor;
        while position > 0 && folded.get(cursor).copied().is_some_and(is_space) {
            cursor += 1;
        }
        if (position > 0 && cursor == gap) || !starts_with(folded, word, cursor) {
            return None;
        }
        cursor += word.len();
    }
    Some(cursor)
}

fn word_end_split(folded: &[char], start: usize, word: &[char]) -> Option<usize> {
    let mut cursor = start;
    let mut split = false;
    for (position, sign) in word.iter().enumerate() {
        if folded.get(cursor) == Some(sign) {
            cursor += 1;
            continue;
        }
        let joined = folded.get(cursor).is_some_and(|joiner| TERM_JOINERS.contains(joiner)) && folded.get(cursor + 1) == Some(sign);
        let inside = position >= TERM_FRAGMENT && position + TERM_FRAGMENT <= word.len();
        if split || !joined || !inside {
            return None;
        }
        split = true;
        cursor += 2;
    }
    Some(cursor)
}

fn matches(folded: &Folded, text: &[char], words: &[Vec<char>]) -> Vec<(usize, usize)> {
    let Some(first) = words.first() else { return Vec::new() };
    let long = words.len() == 1 && first.len() >= SPLIT_TERM_MIN;
    let anchor = if long { first.get(..TERM_FRAGMENT).unwrap_or(first) } else { first.as_slice() };
    let mut found = Vec::new();
    let mut index = find(&folded.text, anchor, 0);
    while let Some(at) = index {
        let end = match (starts_a_word(folded, text, at), long) {
            (false, _) => None,
            (true, true) => word_end_split(&folded.text, at, first),
            (true, false) => words_end(&folded.text, at, words),
        };
        index = match end.filter(|end| *end > at) {
            Some(end) => {
                found.push((at, end));
                find(&folded.text, anchor, end)
            }
            None => find(&folded.text, anchor, at + 1),
        };
    }
    found
}

pub fn spans(text: &[char], patterns: &[Vec<Vec<char>>]) -> Vec<Span> {
    let folded = fold_mapped(text);
    let mut spans = Vec::new();
    for (term, words) in patterns.iter().enumerate() {
        for (from, to) in matches(&folded, text, words) {
            let start = folded.starts.get(from).copied().unwrap_or(0);
            let last = to.checked_sub(1).and_then(|last| folded.ends.get(last)).copied().unwrap_or(start);
            spans.push(Span { kind: Found::Term, start, end: word_end(text, last), term: Some(term), sample: None });
        }
    }
    spans
}
