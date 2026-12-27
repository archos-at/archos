use super::chars::{Soft, Wraps, digit_at, digit_touches, digits_at, is_letter, is_space, skip_separator};
use super::reading::BREAK_HYPHENS;
use super::{Found, Seen, Span};

const MASK: &str = "••••";
const IBAN_MARKS: &str = "-.";
const SVNR_MARKS: &str = "-./";
const SVNR_WEIGHTS: [u32; 10] = [3, 7, 9, 0, 5, 8, 4, 2, 1, 6];
const RVNR_WEIGHTS: [u32; 12] = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1];
const SVNR_LABELS: [&str; 9] = ["svnr", "sv-nr", "sv nr", "sv-nummer", "svnummer", "sozialversicherung", "versicherungsnummer", "versicherungsnr", "vsnr"];
const TAX_ID_LABELS: [&str; 8] =
    ["steuer-id", "steuer id", "steuerid", "steuer-idnr", "steueridentifikationsnummer", "steuerliche identifikationsnummer", "identifikationsnummer", "idnr"];

pub(crate) const IBAN_REGISTRY: [(&str, &str); 127] = [
    ("AD", "4!n4!n12!c"),
    ("AE", "3!n16!n"),
    ("AL", "8!n16!c"),
    ("AO", "21!n"),
    ("AT", "5!n11!n"),
    ("AX", "3!n11!n"),
    ("AZ", "4!a20!c"),
    ("BA", "3!n3!n8!n2!n"),
    ("BE", "3!n7!n2!n"),
    ("BF", "2!c22!n"),
    ("BG", "4!a4!n2!n8!c"),
    ("BH", "4!a14!c"),
    ("BI", "5!n5!n11!n2!n"),
    ("BJ", "2!c22!n"),
    ("BL", "5!n5!n11!c2!n"),
    ("BR", "8!n5!n10!n1!a1!c"),
    ("BY", "4!c4!n16!c"),
    ("CF", "23!n"),
    ("CG", "23!n"),
    ("CH", "5!n12!c"),
    ("CI", "2!c22!n"),
    ("CM", "23!n"),
    ("CR", "4!n14!n"),
    ("CV", "21!n"),
    ("CY", "3!n5!n16!c"),
    ("CZ", "4!n16!n"),
    ("DE", "8!n10!n"),
    ("DJ", "5!n5!n11!n2!n"),
    ("DK", "4!n9!n1!n"),
    ("DO", "4!c20!n"),
    ("DZ", "22!n"),
    ("EE", "2!n14!n"),
    ("EG", "4!n4!n17!n"),
    ("ES", "4!n4!n1!n1!n10!n"),
    ("FI", "3!n11!n"),
    ("FK", "2!a12!n"),
    ("FO", "4!n9!n1!n"),
    ("FR", "5!n5!n11!c2!n"),
    ("GA", "23!n"),
    ("GB", "4!a6!n8!n"),
    ("GE", "2!a16!n"),
    ("GF", "5!n5!n11!c2!n"),
    ("GG", "4!a6!n8!n"),
    ("GI", "4!a15!c"),
    ("GL", "4!n9!n1!n"),
    ("GP", "5!n5!n11!c2!n"),
    ("GQ", "23!n"),
    ("GR", "3!n4!n16!c"),
    ("GT", "4!c20!c"),
    ("GW", "2!c19!n"),
    ("HN", "4!a20!n"),
    ("HR", "7!n10!n"),
    ("HU", "3!n4!n1!n15!n1!n"),
    ("IE", "4!a6!n8!n"),
    ("IL", "3!n3!n13!n"),
    ("IM", "4!a6!n8!n"),
    ("IQ", "4!a3!n12!n"),
    ("IR", "22!n"),
    ("IS", "4!n2!n6!n10!n"),
    ("IT", "1!a5!n5!n12!c"),
    ("JE", "4!a6!n8!n"),
    ("JO", "4!a4!n18!c"),
    ("KM", "23!n"),
    ("KW", "4!a22!c"),
    ("KZ", "3!n13!c"),
    ("LB", "4!n20!c"),
    ("LC", "4!a24!c"),
    ("LI", "5!n12!c"),
    ("LT", "5!n11!n"),
    ("LU", "3!n13!c"),
    ("LV", "4!a13!c"),
    ("LY", "3!n3!n15!n"),
    ("MA", "24!n"),
    ("MC", "5!n5!n11!c2!n"),
    ("MD", "2!c18!c"),
    ("ME", "3!n13!n2!n"),
    ("MF", "5!n5!n11!c2!n"),
    ("MG", "23!n"),
    ("MK", "3!n10!c2!n"),
    ("ML", "2!c22!n"),
    ("MN", "4!n12!n"),
    ("MQ", "5!n5!n11!c2!n"),
    ("MR", "5!n5!n11!n2!n"),
    ("MT", "4!a5!n18!c"),
    ("MU", "4!a2!n2!n12!n3!n3!a"),
    ("MZ", "21!n"),
    ("NC", "5!n5!n11!c2!n"),
    ("NE", "2!c22!n"),
    ("NI", "4!a20!n"),
    ("NL", "4!a10!n"),
    ("NO", "4!n6!n1!n"),
    ("OM", "3!n16!c"),
    ("PF", "5!n5!n11!c2!n"),
    ("PK", "4!a16!c"),
    ("PL", "8!n16!n"),
    ("PM", "5!n5!n11!c2!n"),
    ("PS", "4!a21!c"),
    ("PT", "4!n4!n11!n2!n"),
    ("QA", "4!a21!c"),
    ("RE", "5!n5!n11!c2!n"),
    ("RO", "4!a16!c"),
    ("RS", "3!n13!n2!n"),
    ("RU", "9!n5!n15!c"),
    ("SA", "2!n18!c"),
    ("SC", "4!a2!n2!n16!n3!a"),
    ("SD", "2!n12!n"),
    ("SE", "3!n16!n1!n"),
    ("SI", "5!n8!n2!n"),
    ("SK", "4!n6!n10!n"),
    ("SM", "1!a5!n5!n12!c"),
    ("SN", "2!c22!n"),
    ("SO", "4!n3!n12!n"),
    ("ST", "4!n4!n11!n2!n"),
    ("SV", "4!a20!n"),
    ("TD", "23!n"),
    ("TF", "5!n5!n11!c2!n"),
    ("TG", "2!c22!n"),
    ("TL", "3!n14!n2!n"),
    ("TN", "2!n3!n13!n2!n"),
    ("TR", "5!n1!n16!c"),
    ("UA", "6!n19!c"),
    ("VA", "3!n15!n"),
    ("VG", "4!a16!n"),
    ("WF", "5!n5!n11!c2!n"),
    ("XK", "4!n10!n2!n"),
    ("YE", "4!a4!n18!c"),
    ("YT", "5!n5!n11!c2!n"),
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Joint {
    Wrapped,
    Unbroken,
    Mark(char),
}

fn iban_shape(country: &str) -> Option<Vec<char>> {
    let (_, bban) = IBAN_REGISTRY.iter().find(|(known, _)| *known == country)?;
    let mut shape = vec!['n'; 2];
    for part in bban.split_inclusive(['n', 'a', 'c']) {
        let (count, kind) = part.split_once('!')?;
        shape.extend(std::iter::repeat_n(kind.chars().next()?, count.parse().ok()?));
    }
    Some(shape)
}

fn fits(sign: char, kind: char) -> bool {
    match kind {
        'n' => sign.is_ascii_digit(),
        'a' => sign.is_ascii_uppercase(),
        _ => sign.is_ascii_digit() || sign.is_ascii_uppercase(),
    }
}

pub(crate) fn valid_iban(compact: &str) -> bool {
    let Some(shape) = compact.get(..2).and_then(iban_shape) else { return false };
    if compact.chars().count() != shape.len() + 2 || !compact.chars().skip(2).zip(&shape).all(|(sign, kind)| fits(sign, *kind)) {
        return false;
    }
    let rearranged = compact.chars().skip(4).chain(compact.chars().take(4));
    let mut rest = 0u32;
    for value in rearranged.filter_map(|sign| sign.to_digit(36)) {
        rest = if value > 9 { (rest * 100 + value) % 97 } else { (rest * 10 + value) % 97 };
    }
    rest == 1
}

fn joint(text: &[char], index: usize, wraps: &Wraps) -> (Joint, usize) {
    if wraps.contains(&index) {
        let kept_hyphen = text.get(index).is_some_and(|sign| BREAK_HYPHENS.contains(sign));
        return (Joint::Wrapped, index + usize::from(kept_hyphen));
    }
    let after = skip_separator(text, index, IBAN_MARKS);
    let joint = match text.get(index).copied().filter(|_| after != index) {
        Some(sign) if is_space(sign) => Joint::Mark(' '),
        Some(sign) => Joint::Mark(sign),
        None => Joint::Unbroken,
    };
    (joint, after)
}

fn grouped(joints: &[(usize, Joint)], width: usize) -> bool {
    let mut groups = joints.iter().filter(|(position, joint)| position % width == 0 && *joint != Joint::Wrapped).map(|(_, joint)| *joint);
    let Some(layout) = groups.next() else { return true };
    let country = joints.first().map(|(_, joint)| *joint);
    groups.all(|joint| joint == layout) && (matches!(country, Some(Joint::Wrapped | Joint::Unbroken)) || country == Some(layout))
}

fn iban_char(text: &[char], index: usize, kind: char) -> Option<char> {
    let sign = match digit_at(text, index) {
        Some(value) => char::from(b'0' + value),
        None => text.get(index).filter(|sign| sign.is_ascii_alphabetic())?.to_ascii_uppercase(),
    };
    fits(sign, kind).then_some(sign)
}

fn runs_on(text: &[char], end: usize, soft: &Soft) -> bool {
    let letter = |at: Option<usize>| at.and_then(|at| text.get(at)).copied().is_some_and(is_letter);
    (letter(end.checked_sub(1)) && letter(Some(end))) || digit_touches(text, end, soft)
}

fn iban_in_groups(text: &[char], start: usize, soft: &Soft, wraps: &Wraps, width: usize) -> Option<(String, usize)> {
    let country: String = text.get(start..start + 2)?.iter().map(char::to_ascii_uppercase).collect();
    let shape = iban_shape(&country)?;
    let mut compact = country;
    let mut joints = Vec::new();
    let mut index = start + 2;
    for (position, kind) in (2..).zip(shape) {
        if position == 2 || position % width == 0 {
            let (found, after) = joint(text, index, wraps);
            joints.push((position, found));
            index = after;
        }
        compact.push(iban_char(text, index, kind)?);
        index += 1;
    }
    (grouped(&joints, width) && !runs_on(text, index, soft) && valid_iban(&compact)).then_some((compact, index))
}

fn mask_iban(compact: &str) -> String {
    let hidden = compact.len().saturating_sub(8).div_ceil(4);
    let parts = std::iter::once(compact.get(..4).unwrap_or_default()).chain(std::iter::repeat_n(MASK, hidden)).chain(std::iter::once(tail(compact, 4)));
    parts.collect::<Vec<_>>().join(" ")
}

pub(crate) fn iban_spans(seen: &Seen<'_>, soft: &Soft, wraps: &Wraps) -> Vec<Span> {
    let text = seen.text;
    let letter = |at: usize| text.get(at).is_some_and(char::is_ascii_alphabetic);
    let after_no_digit = |at: usize| at == 0 || digit_at(text, at - 1).is_none() || soft.contains(&at);
    let starts = (0..text.len()).filter(|at| letter(*at) && letter(*at + 1) && after_no_digit(*at)).collect();
    let at = |start| iban_in_groups(text, start, soft, wraps, 4).or_else(|| iban_in_groups(text, start, soft, wraps, 2));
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
