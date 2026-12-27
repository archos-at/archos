use exif::{DateTime, Exif, In, Reader, Tag, Value};
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use time::{Date, Month, Time};
use utoipa::ToSchema;

const FIRST_YEAR: u16 = 2000;
const MOST_CAMERA_CHARS: usize = 80;
const TAKEN_AT: [(Tag, Tag); 2] = [(Tag::DateTimeOriginal, Tag::OffsetTimeOriginal), (Tag::DateTimeDigitized, Tag::OffsetTimeDigitized)];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Capture {
    pub(crate) captured_at: Option<String>,
    pub(crate) position: Option<Position>,
    pub(crate) camera: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Position {
    pub(crate) latitude: f64,
    pub(crate) longitude: f64,
}

pub(crate) fn capture(picture: &[u8]) -> Option<Capture> {
    let read = Reader::new().continue_on_error(true).read_from_container(&mut Cursor::new(picture));
    let told = read.or_else(|error| error.distill_partial_result(|_| {})).ok()?;
    let capture =
        Capture { captured_at: TAKEN_AT.iter().find_map(|(at, offset)| taken_at(&told, *at, *offset)), position: position(&told), camera: camera(&told) };
    (capture.captured_at.is_some() || capture.position.is_some() || capture.camera.is_some()).then_some(capture)
}

fn ascii(told: &Exif, tag: Tag) -> Option<&[u8]> {
    match &told.get_field(tag, In::PRIMARY)?.value {
        Value::Ascii(said) => said.first().map(|said| said.trim_ascii()),
        _ => None,
    }
}

fn taken_at(told: &Exif, at: Tag, offset: Tag) -> Option<String> {
    let mut taken = DateTime::from_ascii(ascii(told, at)?).ok()?;
    let day = Date::from_calendar_date(taken.year.into(), Month::try_from(taken.month).ok()?, taken.day).ok()?;
    Time::from_hms(taken.hour, taken.minute, taken.second).ok()?;
    let clock_was_never_set = taken.year < FIRST_YEAR || day == Date::from_ordinal_date(FIRST_YEAR.into(), 1).ok()?;
    if clock_was_never_set {
        return None;
    }
    let zone = ascii(told, offset).filter(|zone| taken.parse_offset(zone).is_ok()).and(taken.offset).map(|minutes| {
        let sign = if minutes < 0 { '-' } else { '+' };
        format!("{sign}{:02}:{:02}", minutes.unsigned_abs() / 60, minutes.unsigned_abs() % 60)
    });
    let DateTime { year, month, day, hour, minute, second, .. } = taken;
    Some(format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}{}", zone.unwrap_or_default()))
}

fn position(told: &Exif) -> Option<Position> {
    let latitude = degrees(told, Tag::GPSLatitude, Tag::GPSLatitudeRef, 90.0)?;
    let longitude = degrees(told, Tag::GPSLongitude, Tag::GPSLongitudeRef, 180.0)?;
    let never_fixed = latitude == 0.0 && longitude == 0.0;
    (!never_fixed).then_some(Position { latitude, longitude })
}

fn degrees(told: &Exif, tag: Tag, side: Tag, most: f64) -> Option<f64> {
    let Value::Rational(parts) = &told.get_field(tag, In::PRIMARY)?.value else { return None };
    let [degrees, minutes, seconds] = parts.as_slice() else { return None };
    let turned = degrees.to_f64() + minutes.to_f64() / 60.0 + seconds.to_f64() / 3600.0;
    let below = ascii(told, side).is_some_and(|side| side.eq_ignore_ascii_case(b"S") || side.eq_ignore_ascii_case(b"W"));
    let placed = (if below { -turned } else { turned } * 1_000_000.0).round() / 1_000_000.0;
    (placed.abs() <= most).then_some(placed)
}

fn camera(told: &Exif) -> Option<String> {
    let named = |tag| ascii(told, tag).map(|said| String::from_utf8_lossy(said).into_owned()).unwrap_or_default();
    let (make, model) = (named(Tag::Make), named(Tag::Model));
    let name = if model.to_lowercase().starts_with(&make.to_lowercase()) { model } else { format!("{make} {model}") };
    let name: String = name.trim().chars().take(MOST_CAMERA_CHARS).collect();
    (!name.is_empty()).then_some(name)
}

#[cfg(test)]
mod capture_rules {
    use super::*;
    use exif::experimental::Writer;
    use exif::{Field, Rational};

    type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

    fn said(tag: Tag, words: &str) -> Field {
        Field { tag, ifd_num: In::PRIMARY, value: Value::Ascii(vec![words.as_bytes().to_vec()]) }
    }

    fn turned(tag: Tag, parts: [(u32, u32); 3]) -> Field {
        Field { tag, ifd_num: In::PRIMARY, value: Value::Rational(parts.map(|(num, denom)| Rational { num, denom }).to_vec()) }
    }

    fn photo(fields: &[Field]) -> Fallible<Vec<u8>> {
        let (mut writer, mut told) = (Writer::new(), Cursor::new(b"Exif\0\0".to_vec()));
        fields.iter().for_each(|field| writer.push_field(field));
        let mut tiff = Cursor::new(Vec::new());
        writer.write(&mut tiff, false)?;
        told.get_mut().extend(tiff.into_inner());
        let told = told.into_inner();
        let length = u16::try_from(told.len() + 2)?.to_be_bytes();
        Ok([b"\xff\xd8\xff\xe1".as_slice(), &length, &told, b"\xff\xd9"].concat())
    }

    #[test]
    fn a_photo_tells_when_where_and_with_what_it_was_taken() -> Fallible<()> {
        let bytes = photo(&[
            said(Tag::Make, "Apple"),
            said(Tag::Model, "iPhone 15"),
            said(Tag::DateTimeOriginal, "2026:08:27 10:15:30"),
            said(Tag::OffsetTimeOriginal, "+02:00"),
            said(Tag::GPSLatitudeRef, "N"),
            turned(Tag::GPSLatitude, [(48, 1), (12, 1), (3012, 100)]),
            said(Tag::GPSLongitudeRef, "W"),
            turned(Tag::GPSLongitude, [(16, 1), (22, 1), (0, 1)]),
        ])?;
        let expected = Capture {
            captured_at: Some("2026-08-27T10:15:30+02:00".to_owned()),
            position: Some(Position { latitude: 48.208_367, longitude: -16.366_667 }),
            camera: Some("Apple iPhone 15".to_owned()),
        };
        assert_eq!(capture(&bytes), Some(expected));
        Ok(())
    }

    #[test]
    fn a_clock_never_set_and_a_place_never_fixed_tell_nothing() -> Fallible<()> {
        let nowhere = [turned(Tag::GPSLatitude, [(0, 1); 3]), turned(Tag::GPSLongitude, [(0, 1); 3])];
        for date in ["2000:01:01 00:00:00", "1980:01:01 00:00:00", "2026:02:30 10:00:00", "    :  :     :  :  "] {
            assert_eq!(capture(&photo(&[&nowhere[..], &[said(Tag::DateTimeOriginal, date)]].concat())?), None, "{date}");
        }
        assert_eq!(capture(&photo(&[turned(Tag::GPSLatitude, [(48, 0), (0, 1), (0, 1)]), turned(Tag::GPSLongitude, [(16, 1), (0, 1), (0, 1)])])?), None);
        Ok(())
    }

    #[test]
    fn a_model_that_names_its_make_stands_alone_and_a_date_without_a_zone_gets_none() -> Fallible<()> {
        let told = capture(&photo(&[said(Tag::Make, "Canon"), said(Tag::Model, "Canon EOS R6"), said(Tag::DateTimeDigitized, "2026:08:27 10:15:30")])?);
        let expected = Capture { captured_at: Some("2026-08-27T10:15:30".to_owned()), position: None, camera: Some("Canon EOS R6".to_owned()) };
        assert_eq!(told, Some(expected));
        Ok(())
    }

    #[test]
    fn a_picture_without_a_record_tells_nothing() {
        assert_eq!(capture(b"\xff\xd8\xff\xd9"), None);
        assert_eq!(capture(b"\x89PNG\r\n\x1a\n"), None);
    }
}
