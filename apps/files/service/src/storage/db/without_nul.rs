use serde::Serialize;
use serde_json::ser::{CharEscape, CompactFormatter, Formatter, Serializer};
use serde_json::value::RawValue;
use sqlx::encode::{Encode, IsNull};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgArgumentBuffer, PgHasArrayType, PgTypeInfo};
use sqlx::types::Json;
use sqlx::{Postgres, Type};
use std::io;

const NUL: u8 = 0;

#[derive(Debug, Clone, Copy)]
pub(super) struct TextWithoutNul<'a>(pub(super) &'a str);

#[derive(Debug, Clone, Copy)]
pub(super) struct JsonWithoutNul<T>(pub(super) T);

#[derive(Debug)]
struct DroppingNul;

impl Formatter for DroppingNul {
    fn write_char_escape<W: ?Sized + io::Write>(&mut self, writer: &mut W, escape: CharEscape) -> io::Result<()> {
        match escape {
            CharEscape::AsciiControl(NUL) => Ok(()),
            kept => CompactFormatter.write_char_escape(writer, kept),
        }
    }
}

impl Type<Postgres> for TextWithoutNul<'_> {
    fn type_info() -> PgTypeInfo {
        <&str as Type<Postgres>>::type_info()
    }

    fn compatible(ty: &PgTypeInfo) -> bool {
        <&str as Type<Postgres>>::compatible(ty)
    }
}

impl PgHasArrayType for TextWithoutNul<'_> {
    fn array_type_info() -> PgTypeInfo {
        <&str as PgHasArrayType>::array_type_info()
    }

    fn array_compatible(ty: &PgTypeInfo) -> bool {
        <&str as PgHasArrayType>::array_compatible(ty)
    }
}

impl Encode<'_, Postgres> for TextWithoutNul<'_> {
    fn encode_by_ref(&self, buf: &mut PgArgumentBuffer) -> Result<IsNull, BoxDynError> {
        buf.extend(self.0.bytes().filter(|byte| *byte != NUL));
        Ok(IsNull::No)
    }
}

impl<T> Type<Postgres> for JsonWithoutNul<T> {
    fn type_info() -> PgTypeInfo {
        <Json<T> as Type<Postgres>>::type_info()
    }

    fn compatible(ty: &PgTypeInfo) -> bool {
        <Json<T> as Type<Postgres>>::compatible(ty)
    }
}

impl<T> PgHasArrayType for JsonWithoutNul<T> {
    fn array_type_info() -> PgTypeInfo {
        <Json<T> as PgHasArrayType>::array_type_info()
    }

    fn array_compatible(ty: &PgTypeInfo) -> bool {
        <Json<T> as PgHasArrayType>::array_compatible(ty)
    }
}

impl<T: Serialize> Encode<'_, Postgres> for JsonWithoutNul<T> {
    fn encode_by_ref(&self, buf: &mut PgArgumentBuffer) -> Result<IsNull, BoxDynError> {
        let mut written = Vec::new();
        self.0.serialize(&mut Serializer::with_formatter(&mut written, DroppingNul))?;
        let json = RawValue::from_string(String::from_utf8(written)?)?;
        Encode::<Postgres>::encode(Json(json), buf)
    }
}

#[cfg(test)]
mod tests {
    use super::{JsonWithoutNul, TextWithoutNul};
    use serde_json::{Value, json};
    use sqlx::Encode;
    use sqlx::encode::IsNull;
    use sqlx::error::BoxDynError;
    use sqlx::postgres::{PgArgumentBuffer, Postgres};

    const JSONB_VERSION: u8 = 1;

    fn encoded(value: impl Encode<'static, Postgres>) -> Result<Vec<u8>, BoxDynError> {
        let mut buf = PgArgumentBuffer::default();
        assert!(matches!(value.encode_by_ref(&mut buf)?, IsNull::No));
        Ok(buf.to_vec())
    }

    #[test]
    fn a_text_loses_every_nul_and_keeps_every_other_character() -> Result<(), BoxDynError> {
        assert_eq!(encoded(TextWithoutNul("Grund\0riss\u{3}\0 EG Maßstab"))?, "Grundriss\u{3} EG Maßstab".as_bytes());
        Ok(())
    }

    #[test]
    fn a_json_value_loses_every_nul_in_its_keys_and_strings_and_keeps_a_written_out_escape() -> Result<(), BoxDynError> {
        let value = json!({ "ti\u{0}tle": "Grund\u{0}riss", "pages": ["a\u{0}", "\\u0000", "\u{1}"], "tab": "\t" });

        let bytes = encoded(JsonWithoutNul(&value))?;

        let stored = bytes.strip_prefix(&[JSONB_VERSION]).ok_or("jsonb starts with its version")?;
        let read: Value = serde_json::from_slice(stored)?;
        assert_eq!(read, json!({ "title": "Grundriss", "pages": ["a", "\\u0000", "\u{1}"], "tab": "\t" }));
        Ok(())
    }
}
