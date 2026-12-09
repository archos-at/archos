use super::chars::{Soft, digit_at, digit_touches, digits_at, is_space, skip_separator};
use super::{Found, Seen, Span};

const MASK: &str = "••••";
const SVNR_MARKS: &str = "-./";
const SVNR_WEIGHTS: [u32; 10] = [3, 7, 9, 0, 5, 8, 4, 2, 1, 6];
const RVNR_WEIGHTS: [u32; 12] = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1];
const SVNR_LABELS: [&str; 9] = ["svnr", "sv-nr", "sv nr", "sv-nummer", "svnummer", "sozialversicherung", "versicherungsnummer", "versicherungsnr", "vsnr"];
const TAX_ID_LABELS: [&str; 8] =
    ["steuer-id", "steuer id", "steuerid", "steuer-idnr", "steueridentifikationsnummer", "steuerliche identifikationsnummer", "identifikationsnummer", "idnr"];

pub(crate) const IBAN_LENGTHS: [(&str, usize); 127] = [
    ("AD", 24),
    ("AE", 23),
    ("AL", 28),
    ("AO", 25),
    ("AT", 20),
    ("AX", 18),
    ("AZ", 28),
    ("BA", 20),
    ("BE", 16),
    ("BF", 28),
    ("BG", 22),
    ("BH", 22),
    ("BI", 27),
    ("BJ", 28),
    ("BL", 27),
    ("BR", 29),
    ("BY", 28),
    ("CF", 27),
    ("CG", 27),
    ("CH", 21),
    ("CI", 28),
    ("CM", 27),
    ("CR", 22),
    ("CV", 25),
    ("CY", 28),
    ("CZ", 24),
    ("DE", 22),
    ("DJ", 27),
    ("DK", 18),
    ("DO", 28),
    ("DZ", 26),
    ("EE", 20),
    ("EG", 29),
    ("ES", 24),
    ("FI", 18),
    ("FK", 18),
    ("FO", 18),
    ("FR", 27),
    ("GA", 27),
    ("GB", 22),
    ("GE", 22),
    ("GF", 27),
    ("GG", 22),
    ("GI", 23),
    ("GL", 18),
    ("GP", 27),
    ("GQ", 27),
    ("GR", 27),
    ("GT", 28),
    ("GW", 25),
    ("HN", 28),
    ("HR", 21),
    ("HU", 28),
    ("IE", 22),
    ("IL", 23),
    ("IM", 22),
    ("IQ", 23),
    ("IR", 26),
    ("IS", 26),
    ("IT", 27),
    ("JE", 22),
    ("JO", 30),
    ("KM", 27),
    ("KW", 30),
    ("KZ", 20),
    ("LB", 28),
    ("LC", 32),
    ("LI", 21),
    ("LT", 20),
    ("LU", 20),
    ("LV", 21),
    ("LY", 25),
    ("MA", 28),
    ("MC", 27),
    ("MD", 24),
    ("ME", 22),
    ("MF", 27),
    ("MG", 27),
    ("MK", 19),
    ("ML", 28),
    ("MN", 20),
    ("MQ", 27),
    ("MR", 27),
    ("MT", 31),
    ("MU", 30),
    ("MZ", 25),
    ("NC", 27),
    ("NE", 28),
    ("NI", 28),
    ("NL", 18),
    ("NO", 15),
    ("OM", 23),
    ("PF", 27),
    ("PK", 24),
    ("PL", 28),
    ("PM", 27),
    ("PS", 29),
    ("PT", 25),
    ("QA", 29),
    ("RE", 27),
    ("RO", 24),
    ("RS", 22),
    ("RU", 33),
    ("SA", 24),
    ("SC", 31),
    ("SD", 18),
    ("SE", 24),
    ("SI", 19),
    ("SK", 24),
    ("SM", 27),
    ("SN", 28),
    ("SO", 23),
    ("ST", 25),
    ("SV", 28),
    ("TD", 27),
    ("TF", 27),
    ("TG", 28),
    ("TL", 23),
    ("TN", 24),
    ("TR", 26),
    ("UA", 29),
    ("VA", 22),
    ("VG", 24),
    ("WF", 27),
    ("XK", 20),
    ("YE", 30),
    ("YT", 27),
];

fn tail(text: &str, count: usize) -> &str {
    text.get(text.len().saturating_sub(count)..).unwrap_or_default()
}

fn digits(text: &str) -> impl Iterator<Item = u32> + '_ {
    text.chars().filter_map(|sign| sign.to_digit(10))
}

fn number(text: &str, from: usize, to: usize) -> Option<u32> {
    text.get(from..to)?.parse().ok()
}

fn digit_starts(text: &[char], soft: &Soft) -> Vec<usize> {
    let digit = |at: usize| digit_at(text, at).is_some();
    (0..text.len()).filter(|at| digit(*at) && (*at == 0 || !digit(*at - 1) || soft.contains(at))).collect()
}

fn found_from(starts: Vec<usize>, kind: Found, at: impl Fn(usize) -> Option<(String, usize)>, mask: impl Fn(&str) -> String) -> Vec<Span> {
    let mut spans = Vec::new();
    let mut resume = 0;
    for start in starts {
        if start < resume {
            continue;
        }
        if let Some((compact, end)) = at(start) {
            resume = end;
            spans.push(Span { kind, start, end, term: None, sample: Some(mask(&compact)) });
        }
    }
    spans
}

pub(crate) fn valid_iban(compact: &str) -> bool {
    let length = compact.get(..2).and_then(|country| IBAN_LENGTHS.iter().find(|(known, _)| *known == country)).map(|(_, length)| *length);
    if length != Some(compact.len()) || !compact.chars().all(|sign| sign.is_ascii_alphanumeric()) {
        return false;
    }
    let rearranged = compact.chars().skip(4).chain(compact.chars().take(4));
    let mut rest = 0u32;
    for value in rearranged.filter_map(|sign| sign.to_digit(36)) {
        rest = if value > 9 { (rest * 100 + value) % 97 } else { (rest * 10 + value) % 97 };
    }
    rest == 1
}

fn iban_in_groups(text: &[char], start: usize, soft: &Soft, width: usize) -> Option<(String, usize)> {
    let country: String = text.get(start..start + 2)?.iter().map(char::to_ascii_uppercase).collect();
    let length = IBAN_LENGTHS.iter().find(|(known, _)| *known == country).map(|(_, length)| *length)?;
    let mut compact = country;
    let mut index = start + 2;
    for position in 2..length {
        if position == 2 || position % width == 0 {
            index = skip_separator(text, index, "-.");
        }
        let sign = match digit_at(text, index) {
            Some(value) => char::from(b'0' + value),
            None if position < 4 => return None,
            None => text.get(index).filter(|sign| sign.is_ascii_alphabetic())?.to_ascii_uppercase(),
        };
        compact.push(sign);
        index += 1;
    }
    (!digit_touches(text, index, soft) && valid_iban(&compact)).then_some((compact, index))
}

fn mask_iban(compact: &str) -> String {
    let hidden = compact.len().saturating_sub(8).div_ceil(4);
    let parts = std::iter::once(compact.get(..4).unwrap_or_default()).chain(std::iter::repeat_n(MASK, hidden)).chain(std::iter::once(tail(compact, 4)));
    parts.collect::<Vec<_>>().join(" ")
}

pub(crate) fn iban_spans(seen: &Seen<'_>, soft: &Soft) -> Vec<Span> {
    let text = seen.text;
    let letter = |at: usize| text.get(at).is_some_and(char::is_ascii_alphabetic);
    let after_no_digit = |at: usize| at == 0 || digit_at(text, at - 1).is_none() || soft.contains(&at);
    let starts = (0..text.len()).filter(|at| letter(*at) && letter(*at + 1) && after_no_digit(*at)).collect();
    let at = |start| iban_in_groups(text, start, soft, 4).or_else(|| iban_in_groups(text, start, soft, 2));
    found_from(starts, Found::Iban, at, mask_iban)
}

fn valid_at_svnr(compact: &str) -> bool {
    let values: Vec<u32> = digits(compact).collect();
    if compact.len() != 10 || values.len() != 10 || values.first() == Some(&0) {
        return false;
    }
    let check = values.iter().zip(SVNR_WEIGHTS).map(|(value, weight)| value * weight).sum::<u32>() % 11;
    if check == 10 || values.get(3) != Some(&check) {
        return false;
    }
    let (day, month) = (number(compact, 4, 6), number(compact, 6, 8));
    day.is_some_and(|day| (1..=31).contains(&day)) && month.is_some_and(|month| (1..=15).contains(&month))
}

fn separator_kind(text: &[char], start: usize, end: usize) -> Option<char> {
    let sign = text.get(start).copied().filter(|_| start != end)?;
    Some(if is_space(sign) { ' ' } else { sign })
}

fn at_svnr_at(seen: &Seen<'_>, start: usize, soft: &Soft) -> Option<(String, usize)> {
    let text = seen.text;
    let day_at = skip_separator(text, start + 4, SVNR_MARKS);
    let month_at = skip_separator(text, day_at + 2, SVNR_MARKS);
    let split = month_at != day_at + 2;
    let year_at = if split { skip_separator(text, month_at + 2, SVNR_MARKS) } else { month_at + 2 };
    let end = year_at + 2;
    let parts = [digits_at(text, start, 4)?, digits_at(text, day_at, 2)?, digits_at(text, month_at, 2)?, digits_at(text, year_at, 2)?];
    if (split && year_at == month_at + 2) || digit_touches(text, end, soft) {
        return None;
    }
    let compact = parts.concat();
    let same_separators = separator_kind(text, day_at + 2, month_at) == separator_kind(text, month_at + 2, year_at);
    let time_follows = text.get(end) == Some(&':') && digit_at(text, end + 1).is_some();
    let unbroken = day_at == start + 4 && !split;
    if !valid_at_svnr(&compact) || !same_separators || time_follows || (unbroken && !seen.says(&SVNR_LABELS)) {
        return None;
    }
    Some((compact, end))
}

pub(crate) fn at_svnr_spans(seen: &Seen<'_>, soft: &Soft) -> Vec<Span> {
    let masked = |compact: &str| format!("{MASK} {MASK}{}", tail(compact, 2));
    found_from(digit_starts(seen.text, soft), Found::AtSvnr, |start| at_svnr_at(seen, start, soft), masked)
}

fn digit_sum(value: u32) -> u32 {
    value / 10 + value % 10
}

fn valid_de_svnr(compact: &str) -> bool {
    let letter = compact.chars().nth(8).filter(char::is_ascii_uppercase);
    let (Some(head), Some(letter), Some(serial)) = (compact.get(..8), letter, compact.get(9..)) else { return false };
    if compact.len() != 12 || digits(head).count() != 8 || digits(serial).count() != 3 {
        return false;
    }
    let within = |from: usize, low: u32, high: u32| number(head, from, from + 2).is_some_and(|value| (low..=high).contains(&value));
    if !(within(0, 2, 89) && within(2, 1, 31) && within(4, 1, 12)) {
        return false;
    }
    let place = u32::from(letter) - u32::from('A') + 1;
    let weighed = digits(head).chain([place / 10, place % 10]).chain(digits(serial).take(2));
    let total: u32 = weighed.zip(RVNR_WEIGHTS).map(|(value, weight)| digit_sum(value * weight)).sum();
    digits(serial).nth(2) == Some(total % 10)
}

fn de_svnr_at(text: &[char], start: usize, soft: &Soft) -> Option<(String, usize)> {
    let area = digits_at(text, start, 2)?;
    let date_at = skip_separator(text, start + 2, "");
    let date = digits_at(text, date_at, 6)?;
    let letter_at = skip_separator(text, date_at + 6, "");
    let letter = text.get(letter_at).copied().filter(char::is_ascii_uppercase)?;
    let serial_at = skip_separator(text, letter_at + 1, "");
    let serial = digits_at(text, serial_at, 2)?;
    let check_at = skip_separator(text, serial_at + 2, "");
    let check = digits_at(text, check_at, 1)?;
    let compact = format!("{area}{date}{letter}{serial}{check}");
    (!digit_touches(text, check_at + 1, soft) && valid_de_svnr(&compact)).then_some((compact, check_at + 1))
}

pub(crate) fn de_svnr_spans(seen: &Seen<'_>, soft: &Soft) -> Vec<Span> {
    let masked = |compact: &str| format!("•• •••••• • •{}", tail(compact, 2));
    found_from(digit_starts(seen.text, soft), Found::DeSvnr, |start| de_svnr_at(seen.text, start, soft), masked)
}

fn valid_de_tax_id(compact: &str) -> bool {
    let values: Vec<u32> = digits(compact).collect();
    if compact.len() != 11 || values.len() != 11 || values.first() == Some(&0) {
        return false;
    }
    let first_ten = values.get(..10).unwrap_or_default();
    let mut counts = [0u32; 10];
    for value in first_ten {
        if let Some(count) = usize::try_from(*value).ok().and_then(|value| counts.get_mut(value)) {
            *count += 1;
        }
    }
    let repeated: Vec<u32> = counts.into_iter().filter(|count| *count > 1).collect();
    if !matches!(repeated.as_slice(), [2 | 3]) {
        return false;
    }
    let mut product = 10;
    for value in first_ten {
        let total = match (value + product) % 10 {
            0 => 10,
            total => total,
        };
        product = (2 * total) % 11;
    }
    values.get(10) == Some(&((11 - product) % 10))
}

fn grouped_tax_id(text: &[char], start: usize) -> Option<(String, usize)> {
    let mut compact = digits_at(text, start, 2)?;
    let mut index = start + 2;
    for _ in 0..3 {
        let group_at = skip_separator(text, index, "");
        if group_at == index {
            return None;
        }
        compact.push_str(&digits_at(text, group_at, 3)?);
        index = group_at + 3;
    }
    Some((compact, index))
}

fn de_tax_id_at(text: &[char], start: usize, soft: &Soft) -> Option<(String, usize)> {
    let (compact, end) = digits_at(text, start, 11).map(|unbroken| (unbroken, start + 11)).or_else(|| grouped_tax_id(text, start))?;
    (!digit_touches(text, end, soft) && valid_de_tax_id(&compact)).then_some((compact, end))
}

pub(crate) fn de_tax_id_spans(seen: &Seen<'_>, soft: &Soft) -> Vec<Span> {
    if !seen.says(&TAX_ID_LABELS) {
        return Vec::new();
    }
    let masked = |compact: &str| format!("•• ••• ••• •{}", tail(compact, 2));
    found_from(digit_starts(seen.text, soft), Found::DeTaxId, |start| de_tax_id_at(seen.text, start, soft), masked)
}
