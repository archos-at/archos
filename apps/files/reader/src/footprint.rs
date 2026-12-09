use hayro::hayro_syntax::object::{Dict, Name, Object, ObjectIdentifier, Stream};
use hayro::hayro_syntax::page::Page;
use serde::Serialize;
use std::collections::HashSet;

const DRAWN_BYTES_PER_PIXEL: u64 = 12;
const CONVERTED_BYTES_PER_PIXEL: u64 = 3;
const MASK_BYTES_PER_PIXEL: u64 = 1;
const DECODED_PICTURE_BYTES_PER_PIXEL: u64 = 4;
const UNKNOWN_COMPONENTS: u64 = 4;
const NESTED_FORMS: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Footprint {
    pub width: f32,
    pub height: f32,
    pub largest_picture: u64,
}

impl Footprint {
    pub fn picture(width: u32, height: u32) -> Self {
        let pixels = u64::from(width) * u64::from(height);
        Self { width: width as f32, height: height as f32, largest_picture: pixels.saturating_mul(DECODED_PICTURE_BYTES_PER_PIXEL) }
    }

    pub fn drawn_pixels(&self, long_side: u32) -> u64 {
        let (longest, shortest) = (self.width.max(self.height), self.width.min(self.height));
        if !(longest > 0.0 && shortest.is_finite()) {
            return 0;
        }
        let short_side = (f64::from(long_side) * f64::from(shortest) / f64::from(longest)).ceil().max(1.0) as u64;
        u64::from(long_side) * short_side
    }

    pub fn drawing_bytes(&self, long_side: u32) -> u64 {
        self.with_drawn(self.drawn_pixels(long_side))
    }

    pub fn part_drawing_bytes(&self, long_side: u32) -> u64 {
        self.with_drawn(u64::from(long_side) * u64::from(long_side))
    }

    fn with_drawn(&self, pixels: u64) -> u64 {
        pixels.saturating_mul(DRAWN_BYTES_PER_PIXEL).saturating_add(self.largest_picture)
    }
}

pub(crate) fn of(page: &Page<'_>) -> Footprint {
    let (width, height) = page.render_dimensions();
    Footprint { width, height, largest_picture: largest(&page.resources().x_objects, &mut HashSet::new(), NESTED_FORMS) }
}

fn largest(x_objects: &Dict<'_>, seen: &mut HashSet<ObjectIdentifier>, depth: usize) -> u64 {
    let streams: Vec<Stream<'_>> = x_objects.keys().filter_map(|name| x_objects.get::<Stream<'_>>(&name)).collect();
    let mut most = 0;
    for stream in streams.into_iter().filter(|stream| seen.insert(stream.obj_id())) {
        let dict = stream.dict();
        let bytes = match dict.get::<Name<'_>>(b"Subtype").as_deref() {
            Some(b"Image") => picture_bytes(dict),
            Some(b"Form") if depth > 0 => {
                let inner = dict.get::<Dict<'_>>(b"Resources").and_then(|resources| resources.get::<Dict<'_>>(b"XObject"));
                inner.map_or(0, |inner| largest(&inner, seen, depth - 1))
            }
            _ => 0,
        };
        most = most.max(bytes);
    }
    most
}

fn picture_bytes(dict: &Dict<'_>) -> u64 {
    let side = |key: &[u8]| u64::from(dict.get::<u32>(key).unwrap_or(0));
    let per_pixel = if dict.get::<bool>(b"ImageMask").unwrap_or(false) { 1 } else { decoded_and_converted(dict.get::<Object<'_>>(b"ColorSpace")) };
    side(b"Width").saturating_mul(side(b"Height")).saturating_mul(per_pixel + MASK_BYTES_PER_PIXEL)
}

fn decoded_and_converted(space: Option<Object<'_>>) -> u64 {
    let of_components = |components: u64| match components {
        1 | 3 => components,
        _ => components + CONVERTED_BYTES_PER_PIXEL,
    };
    let unknown = of_components(UNKNOWN_COMPONENTS);
    match space {
        Some(Object::Name(name)) => match name.as_ref() {
            b"DeviceGray" | b"CalGray" | b"G" => of_components(1),
            b"DeviceRGB" | b"CalRGB" | b"RGB" => of_components(3),
            b"Lab" => 3 + CONVERTED_BYTES_PER_PIXEL,
            b"DeviceCMYK" | b"CMYK" => of_components(4),
            _ => unknown,
        },
        Some(Object::Array(array)) => {
            let mut parts = array.iter::<Object<'_>>();
            let family = match parts.next() {
                Some(Object::Name(family)) => family,
                _ => return unknown,
            };
            match family.as_ref() {
                b"CalGray" => of_components(1),
                b"CalRGB" => of_components(3),
                b"Lab" => 3 + CONVERTED_BYTES_PER_PIXEL,
                b"Indexed" | b"I" | b"Separation" => 1 + CONVERTED_BYTES_PER_PIXEL,
                b"ICCBased" => match parts.next() {
                    Some(Object::Stream(profile)) => profile.dict().get::<u32>(b"N").map_or(unknown, |components| of_components(u64::from(components))),
                    _ => unknown,
                },
                b"DeviceN" => match parts.next() {
                    Some(Object::Array(names)) => of_components(u64::try_from(names.raw_iter().count()).unwrap_or(UNKNOWN_COMPONENTS).max(2)),
                    _ => unknown,
                },
                _ => unknown,
            }
        }
        _ => unknown,
    }
}
