use super::{BOOL_FIELDS, DATETIME_FIELDS, INTEGER_FIELDS, KEYWORD_FIELDS, STEMMED_FIELD, STEMMER_LANGUAGE, TENANT_FIELD, TEXT_FIELD};
use qdrant_client::qdrant::payload_index_params::IndexParams;
use qdrant_client::qdrant::{CollectionInfo, FieldType, KeywordIndexParamsBuilder, PayloadSchemaType, TextIndexParamsBuilder, TokenizerType};

pub(super) type Wanted = (&'static str, FieldType, Option<IndexParams>);

pub(super) fn missing_fields(described: &CollectionInfo) -> Vec<Wanted> {
    wanted_fields().into_iter().filter(|(field, ..)| !described.payload_schema.contains_key(*field)).collect()
}

pub(super) fn wanted_fields() -> Vec<Wanted> {
    let text = || TextIndexParamsBuilder::new(TokenizerType::Word).lowercase(true).ascii_folding(true).phrase_matching(true);
    let plain = |fields: &'static [&'static str], kind: FieldType| fields.iter().map(move |field| (*field, kind, None));
    let mut wanted = vec![
        (TENANT_FIELD, FieldType::Keyword, Some(IndexParams::from(KeywordIndexParamsBuilder::default().is_tenant(true)))),
        (TEXT_FIELD, FieldType::Text, Some(IndexParams::from(text()))),
        (STEMMED_FIELD, FieldType::Text, Some(IndexParams::from(text().snowball_stemmer(STEMMER_LANGUAGE.to_owned())))),
    ];
    wanted.extend(plain(&KEYWORD_FIELDS, FieldType::Keyword));
    wanted.extend(plain(&INTEGER_FIELDS, FieldType::Integer));
    wanted.extend(plain(&DATETIME_FIELDS, FieldType::Datetime));
    wanted.extend(plain(&BOOL_FIELDS, FieldType::Bool));
    wanted
}

pub(super) fn stored_type(kind: FieldType) -> PayloadSchemaType {
    match kind {
        FieldType::Keyword => PayloadSchemaType::Keyword,
        FieldType::Integer => PayloadSchemaType::Integer,
        FieldType::Float => PayloadSchemaType::Float,
        FieldType::Geo => PayloadSchemaType::Geo,
        FieldType::Text => PayloadSchemaType::Text,
        FieldType::Bool => PayloadSchemaType::Bool,
        FieldType::Datetime => PayloadSchemaType::Datetime,
        FieldType::Uuid => PayloadSchemaType::Uuid,
    }
}
