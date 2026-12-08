use regex::Regex;
use std::sync::LazyLock;

pub(super) const LIMIT: usize = 1024;
const OVERLAP: usize = 128;

static SENTENCE_END: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"[.!?]\s+").ok());

#[derive(Debug, Clone, Copy)]
struct Piece {
    end: usize,
    tokens: usize,
}

pub(super) fn tokens(text: &str) -> usize {
    bpe_openai::cl100k_base().count(text)
}

pub(super) fn parts(text: &str, room: usize) -> Vec<String> {
    if text.len() <= room {
        return Some(text.trim()).filter(|whole| !whole.is_empty()).map(str::to_owned).into_iter().collect();
    }
    let mut pieces = Vec::new();
    pieces_of(text, 0, room, &mut pieces);
    let mut found = Vec::new();
    for (first, last) in merged(&pieces, room) {
        let start = first.checked_sub(1).and_then(|before| pieces.get(before)).map_or(0, |piece| piece.end);
        let end = pieces.get(last).map_or(text.len(), |piece| piece.end);
        let part = text.get(start..end).unwrap_or_default().trim();
        if !part.is_empty() {
            found.push(part.to_owned());
        }
    }
    found
}

fn pieces_of(text: &str, offset: usize, room: usize, pieces: &mut Vec<Piece>) {
    let size = tokens(text);
    let finer = if size <= room { Vec::new() } else { finer(text) };
    if finer.len() < 2 {
        pieces.push(Piece { end: offset + text.len(), tokens: size });
        return;
    }
    let mut at = offset;
    for part in finer {
        pieces_of(part, at, room, pieces);
        at += part.len();
    }
}

fn finer(text: &str) -> Vec<&str> {
    let ends: Vec<usize> = SENTENCE_END.as_ref().map(|pattern| pattern.find_iter(text).map(|found| found.end()).collect()).unwrap_or_default();
    let sentences = cut_at(text, &ends);
    if sentences.len() > 1 {
        return sentences;
    }
    let words: Vec<&str> = text.split_inclusive(char::is_whitespace).collect();
    if words.len() > 1 {
        return words;
    }
    let starts: Vec<usize> = text.char_indices().map(|(at, _)| at).skip(1).collect();
    cut_at(text, &starts)
}

fn cut_at<'a>(text: &'a str, ends: &[usize]) -> Vec<&'a str> {
    let mut parts = Vec::with_capacity(ends.len() + 1);
    let mut rest = text;
    let mut taken = 0;
    for end in ends {
        if let Some((head, tail)) = rest.split_at_checked(end - taken).filter(|(head, tail)| !head.is_empty() && !tail.is_empty()) {
            parts.push(head);
            rest = tail;
            taken = *end;
        }
    }
    parts.push(rest);
    parts
}

fn merged(pieces: &[Piece], room: usize) -> Vec<(usize, usize)> {
    let mut chunks = Vec::new();
    let (mut start, mut held) = (0, 0);
    for (at, piece) in pieces.iter().enumerate() {
        if at > start && held + piece.tokens > room {
            chunks.push((start, at - 1));
            let floor = start;
            (start, held) = (at, 0);
            while let Some(before) = pieces.get(start.wrapping_sub(1)).filter(|before| start > floor && held + before.tokens <= OVERLAP) {
                start -= 1;
                held += before.tokens;
            }
            while start < at && held + piece.tokens > room {
                held -= pieces.get(start).map_or(0, |dropped| dropped.tokens);
                start += 1;
            }
        }
        held += piece.tokens;
    }
    if !pieces.is_empty() {
        chunks.push((start, pieces.len() - 1));
    }
    chunks
}
