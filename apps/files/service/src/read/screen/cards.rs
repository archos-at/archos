use super::chars::{Soft, digit_at, digits_at, has_word, is_horizontal_space, is_letter, is_line_break};
use super::reading::fold;
use super::{Seen, Span};
use crate::api::wire::Found;

const CARD_PREFIXES: [(u32, u32); 5] = [(2200, 2204), (2221, 2720), (3000, 3099), (3400, 3999), (4000, 6999)];
const AMEX_SPLIT: ([usize; 3], [&str; 2]) = ([4, 6, 5], ["34", "37"]);
const DINERS_SPLIT: ([usize; 3], [&str; 4]) = ([4, 6, 4], ["30", "36", "38", "39"]);
const CARD_MAX_GROUPS: usize = 5;
const CARD_CONTEXT_REACH: usize = 48;
const CARD_CONTEXT_WORDS: [&str; 17] = [
    "karte",
    "kreditkart",
    "debitkart",
    "bankomatkart",
    "bankkart",
    "card",
    "credit",
    "visa",
    "mastercard",
    "maestro",
    "amex",
    "american express",
    "diners",
    "jcb",
    "unionpay",
    "cvc",
    "cvv",
];
const CARD_PAGE_LABELS: [&str; 5] = ["kartennummer", "kartennr", "kreditkartennummer", "card number", "cardnumber"];

#[derive(Debug, Clone, PartialEq, Eq)]
struct Group {
    digits: String,
    start: usize,
    end: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Card {
    digits: String,
    start: usize,
    end: usize,
    unbroken: bool,
}

pub fn luhn_valid(digits: &str) -> bool {
    let doubled = |(index, value): (usize, u32)| {
        let value = value * if index % 2 == 1 { 2 } else { 1 };
        if value > 9 { value - 9 } else { value }
    };
    digits.chars().rev().filter_map(|sign| sign.to_digit(10)).enumerate().map(doubled).sum::<u32>() % 10 == 0
}

fn valid_card(digits: &str) -> bool {
    if !(13..=19).contains(&digits.len()) || !luhn_valid(digits) {
        return false;
    }
    let prefix = digits.get(..4).and_then(|prefix| prefix.parse::<u32>().ok());
    prefix.is_some_and(|prefix| CARD_PREFIXES.iter().any(|(low, high)| (*low..=*high).contains(&prefix)))
}

fn network_split(sizes: &[usize]) -> Option<&'static [&'static str]> {
    if sizes == AMEX_SPLIT.0 {
        Some(&AMEX_SPLIT.1)
    } else if sizes == DINERS_SPLIT.0 {
        Some(&DINERS_SPLIT.1)
    } else {
        None
    }
}

fn card_layout(sizes: &[usize]) -> bool {
    match sizes {
        [only] => (13..=19).contains(only),
        _ if network_split(sizes).is_some() => true,
        [fours @ .., last] => sizes.len() >= 4 && fours.iter().all(|size| *size == 4) && (1..=4).contains(last) && sizes.iter().sum::<usize>() <= 19,
        [] => false,
    }
}

fn wrapped_card_layout(sizes: &[usize]) -> bool {
    sizes == [4, 4, 4, 4]
}

fn network_fits(sizes: &[usize], digits: &str) -> bool {
    network_split(sizes).is_none_or(|prefixes| digits.get(..2).is_some_and(|start| prefixes.contains(&start)))
}

fn measures(groups: &[Group]) -> bool {
    let fours: Vec<&Group> = groups.iter().filter(|group| group.digits.len() == 4).collect();
    fours.len() >= 3 && fours.iter().all(|group| group.digits.ends_with(['0', '5']))
}

fn stands_alone(groups: &[Group], first: usize, last: usize) -> bool {
    let four = |at: usize| groups.get(at).is_some_and(|group| group.digits.len() == 4);
    let before = first == 0 || !four(first - 1);
    let after = last == groups.len() || !four(last) || last == groups.len() - 1;
    before && after
}

fn cards_in(groups: &[Group], layout: fn(&[usize]) -> bool) -> Vec<Card> {
    let mut cards = Vec::new();
    let mut first = 0;
    while first < groups.len() {
        for last in (first + 1..=groups.len().min(first + CARD_MAX_GROUPS)).rev() {
            let taken = groups.get(first..last).unwrap_or_default();
            let digits: String = taken.iter().map(|group| group.digits.as_str()).collect();
            let sizes: Vec<usize> = taken.iter().map(|group| group.digits.len()).collect();
            let fits = layout(&sizes)
                && network_fits(&sizes, &digits)
                && stands_alone(groups, first, last)
                && (sizes.len() == 1 || !measures(taken))
                && valid_card(&digits);
            if let (true, Some(from), Some(to)) = (fits, taken.first(), taken.last()) {
                cards.push(Card { digits, start: from.start, end: to.end, unbroken: sizes.len() == 1 });
                first = last - 1;
                break;
            }
        }
        first += 1;
    }
    cards
}

fn context_window(text: &[char], start: usize, end: usize) -> (usize, usize) {
    let letter = |at: usize| text.get(at).copied().is_some_and(is_letter);
    let (mut begin, mut stop) = (start.saturating_sub(CARD_CONTEXT_REACH), text.len().min(end + CARD_CONTEXT_REACH));
    if begin > 0 && letter(begin - 1) {
        while begin < start && letter(begin) {
            begin += 1;
        }
    }
    while stop < text.len() && letter(stop) {
        stop += 1;
    }
    (begin, stop)
}

fn is_card_space(sign: char) -> bool {
    is_horizontal_space(sign) && sign != '\t'
}

fn run_end(text: &[char], start: usize, wrapped: bool) -> usize {
    let spaces = |mut at: usize| {
        while text.get(at).copied().is_some_and(is_card_space) {
            at += 1;
        }
        at
    };
    let broken = |at: usize| match (text.get(at), text.get(at + 1)) {
        (Some('\r'), Some('\n')) if digit_at(text, spaces(at + 2)).is_some() => Some(spaces(at + 2)),
        (Some(sign), _) if is_line_break(*sign) => Some(spaces(at + 1)),
        _ => None,
    };
    let mut end = start + 1;
    loop {
        let spaced = spaces(end);
        let next = match text.get(end) {
            Some(sign) if digit_at(text, end).is_some() || matches!(sign, '-' | '.') => Some(end + usize::from(matches!(sign, '-' | '.'))),
            _ if spaced > end && digit_at(text, spaced).is_some() => Some(spaced),
            _ if wrapped => broken(spaced),
            _ => None,
        };
        match next.filter(|next| digit_at(text, *next).is_some()) {
            Some(next) => end = next + 1,
            None => return end,
        }
    }
}

fn runs(text: &[char], wrapped: bool) -> Vec<(usize, usize)> {
    let mut found = Vec::new();
    let mut at = 0;
    while at < text.len() {
        if digit_at(text, at).is_some() {
            let end = run_end(text, at, wrapped);
            found.push((at, end));
            at = end;
        } else {
            at += 1;
        }
    }
    found
}

fn digit_groups(run: &[char], offset: usize) -> Vec<Group> {
    let mut groups = Vec::new();
    let mut at = 0;
    while at < run.len() {
        let start = at;
        while digit_at(run, at).is_some() {
            at += 1;
        }
        if at > start {
            groups.push(Group { digits: digits_at(run, start, at - start).unwrap_or_default(), start: start + offset, end: at + offset });
        } else {
            at += 1;
        }
    }
    groups
}

fn has_card_context(seen: &Seen<'_>, start: usize, end: usize) -> bool {
    let (begin, stop) = context_window(seen.text, start, end);
    let near = fold(seen.text.get(begin..stop).unwrap_or_default());
    has_word(&near, &CARD_CONTEXT_WORDS) || seen.says(&CARD_PAGE_LABELS)
}

fn cards_said(seen: &Seen<'_>, groups: &[Group]) -> Vec<Card> {
    cards_in(groups, card_layout).into_iter().filter(|card| !card.unbroken || has_card_context(seen, card.start, card.end)).collect()
}

fn overlaps(card: &Card, others: &[Card]) -> bool {
    others.iter().any(|other| card.start < other.end && other.start < card.end)
}

fn unwrapped(seen: &Seen<'_>, soft: &Soft) -> Vec<Card> {
    let mut cards = Vec::new();
    for (start, end) in runs(seen.text, false) {
        let run = seen.text.get(start..end).unwrap_or_default();
        let mut found = cards_said(seen, &digit_groups(run, start));
        let cuts: Vec<usize> = soft.range(start + 1..end).copied().collect();
        if !cuts.is_empty() {
            let joined = found.clone();
            let bounds: Vec<usize> = std::iter::once(start).chain(cuts).chain(std::iter::once(end)).collect();
            for piece in bounds.windows(2) {
                let (Some(from), Some(to)) = (piece.first().copied(), piece.last().copied()) else { continue };
                let groups = digit_groups(seen.text.get(from..to).unwrap_or_default(), from);
                found.extend(cards_said(seen, &groups).into_iter().filter(|card| !overlaps(card, &joined)));
            }
        }
        cards.extend(found);
    }
    cards
}

fn across_lines(seen: &Seen<'_>) -> Vec<Card> {
    let mut cards = Vec::new();
    for (start, end) in runs(seen.text, true) {
        let run = seen.text.get(start..end).unwrap_or_default();
        if !run.iter().copied().any(is_line_break) {
            continue;
        }
        let broken = |card: &Card| seen.text.get(card.start..card.end).unwrap_or_default().iter().copied().any(is_line_break);
        cards.extend(cards_in(&digit_groups(run, start), wrapped_card_layout).into_iter().filter(broken));
    }
    cards
}

pub fn spans(seen: &Seen<'_>, soft: &Soft) -> Vec<Span> {
    let mut found = unwrapped(seen, soft);
    found.sort_by_key(|card| card.start);
    let wrapped: Vec<Card> = across_lines(seen).into_iter().filter(|card| !overlaps(card, &found)).collect();
    found.extend(wrapped);
    found.sort_by_key(|card| card.start);
    let masked = |digits: &str| format!("•••• {}", digits.get(digits.len().saturating_sub(4)..).unwrap_or_default());
    found.iter().map(|card| Span { kind: Found::CreditCard, start: card.start, end: card.end, term: None, sample: Some(masked(&card.digits)) }).collect()
}
