use axum::extract::{FromRequest, Request};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use jsonschema::Validator;
use serde::de::DeserializeOwned;
use serde_json::{Map, Number, Value, json};
use std::any::TypeId;
use std::collections::HashMap;
use std::fmt::Display;
use std::sync::{Arc, LazyLock, PoisonError, RwLock};
use utoipa::ToSchema;

const BEYOND_I64: f64 = 9_223_372_036_854_775_808.0;

#[derive(Debug)]
pub(super) struct Json<T>(pub T);

impl<S: Send + Sync, T: DeserializeOwned + ToSchema + 'static> FromRequest<S> for Json<T> {
    type Rejection = Response;

    async fn from_request(request: Request, state: &S) -> Result<Self, Response> {
        let axum::Json(mut said) = axum::Json::<Value>::from_request(request, state).await.map_err(IntoResponse::into_response)?;
        whole_numbers_as_integers(&mut said);
        let contract = contract_of::<T>()
            .map_err(|broken| (StatusCode::INTERNAL_SERVER_ERROR, format!("The body's contract does not compile: {broken}")).into_response())?;
        if let Some(unfit) = contract.iter_errors(&said).next() {
            return Err(does_not_fit(format_args!("at '{}': {unfit}", unfit.instance_path())));
        }
        serde_path_to_error::deserialize(said).map(Self).map_err(does_not_fit)
    }
}

fn contract_of<T: ToSchema + 'static>() -> Result<Arc<Validator>, String> {
    static CONTRACTS: LazyLock<RwLock<HashMap<TypeId, Arc<Validator>>>> = LazyLock::new(RwLock::default);
    if let Some(known) = CONTRACTS.read().unwrap_or_else(PoisonError::into_inner).get(&TypeId::of::<T>()) {
        return Ok(Arc::clone(known));
    }
    let mut named = Vec::new();
    T::schemas(&mut named);
    named.push((T::name().into_owned(), T::schema()));
    let schemas = named
        .into_iter()
        .map(|(name, schema)| serde_json::to_value(schema).map(|schema| (name, schema)))
        .collect::<Result<Map<_, _>, _>>()
        .map_err(|unwritten| unwritten.to_string())?;
    let document = json!({ "$ref": format!("#/components/schemas/{}", T::name()), "components": { "schemas": schemas } });
    let compiled = Arc::new(jsonschema::draft202012::new(&document).map_err(|broken| broken.to_string())?);
    CONTRACTS.write().unwrap_or_else(PoisonError::into_inner).insert(TypeId::of::<T>(), Arc::clone(&compiled));
    Ok(compiled)
}

fn does_not_fit(why: impl Display) -> Response {
    (StatusCode::UNPROCESSABLE_ENTITY, format!("Failed to deserialize the JSON body into the target type: {why}")).into_response()
}

fn whole_numbers_as_integers(said: &mut Value) {
    match said {
        Value::Number(number) => {
            if let Some(integer) = number.as_f64().filter(|_| number.is_f64()).and_then(whole) {
                *number = Number::from(integer);
            }
        }
        Value::Array(items) => items.iter_mut().for_each(whole_numbers_as_integers),
        Value::Object(fields) => fields.values_mut().for_each(whole_numbers_as_integers),
        Value::Null | Value::Bool(_) | Value::String(_) => {}
    }
}

fn whole(number: f64) -> Option<i64> {
    (number.fract() == 0.0 && (-BEYOND_I64..BEYOND_I64).contains(&number)).then_some(number as i64)
}

#[cfg(test)]
mod tests {
    use super::Json;
    use axum::body::Body;
    use axum::extract::FromRequest;
    use axum::http::header::CONTENT_TYPE;
    use axum::http::{Request, StatusCode};
    use serde::Deserialize;
    use std::collections::BTreeSet;
    use std::num::NonZeroU32;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    #[derive(Debug, PartialEq, Eq, Deserialize, utoipa::ToSchema)]
    struct Counted {
        seconds: u32,
        round: i32,
        #[schema(value_type = Option<u32>, minimum = 1)]
        limit: Option<NonZeroU32>,
        classes: BTreeSet<i64>,
    }

    async fn read(body: &'static str) -> Result<Result<Counted, StatusCode>, Box<dyn std::error::Error>> {
        let request = Request::builder().header(CONTENT_TYPE, "application/json").body(Body::from(body))?;
        Ok(Json::<Counted>::from_request(request, &()).await.map(|Json(counted)| counted).map_err(|refused| refused.status()))
    }

    #[tokio::test]
    async fn a_whole_number_written_with_a_fraction_is_the_integer_json_schema_takes_it_for() -> Outcome {
        let counted = read(r#"{"seconds": 1.0, "round": -0.0, "limit": 3e2, "classes": [4.0, 2]}"#).await?;
        assert_eq!(counted, Ok(Counted { seconds: 1, round: 0, limit: NonZeroU32::new(300), classes: BTreeSet::from([2, 4]) }));
        Ok(())
    }

    #[tokio::test]
    async fn a_number_with_a_fraction_is_refused_where_a_whole_one_belongs() -> Outcome {
        assert_eq!(read(r#"{"seconds": 1.5, "round": 0, "limit": null, "classes": []}"#).await?, Err(StatusCode::UNPROCESSABLE_ENTITY));
        assert_eq!(read(r#"{"seconds": 1e30, "round": 0, "limit": null, "classes": []}"#).await?, Err(StatusCode::UNPROCESSABLE_ENTITY));
        Ok(())
    }

    #[tokio::test]
    async fn a_list_of_the_fields_is_refused_where_the_schema_names_an_object() -> Outcome {
        assert_eq!(read(r#"[1, 0, null, []]"#).await?, Err(StatusCode::UNPROCESSABLE_ENTITY));
        Ok(())
    }

    async fn wanted<T: serde::de::DeserializeOwned + utoipa::ToSchema + 'static>(
        body: &'static str,
    ) -> Result<Result<T, StatusCode>, Box<dyn std::error::Error>> {
        let request = Request::builder().header(CONTENT_TYPE, "application/json").body(Body::from(body))?;
        Ok(Json::<T>::from_request(request, &()).await.map(|Json(wanted)| wanted).map_err(|refused| refused.status()))
    }

    #[tokio::test]
    async fn an_array_is_refused_where_the_contract_wants_an_object() -> Outcome {
        use crate::api::wire::{DeclaredMany, StatesWanted, ZipWanted};
        assert_eq!(wanted::<StatesWanted>("[[]]").await?, Err(StatusCode::UNPROCESSABLE_ENTITY));
        assert_eq!(wanted::<ZipWanted>(r#"{"entries": [["0f8fad5b-d9cb-469f-a165-70867728950e", "a.pdf"]]}"#).await?, Err(StatusCode::UNPROCESSABLE_ENTITY));
        let declared = |reading: &str| {
            format!(
                r#"{{"documents": [{{"id": "dcd1635f-f285-400e-9327-9add06576a6b", "file": "0f8fad5b-d9cb-469f-a165-70867728950e", "scope": "archiv_org_a", "name": "a.pdf", "wanted": "searchable", "reading": {reading}}}]}}"#
            )
        };
        let fits: &'static str = declared(r#"{"screening": {"check": "off"}}"#).leak();
        assert!(wanted::<DeclaredMany>(fits).await?.is_ok());
        for unfit in [r#"["normal", {}, {"check": "off"}]"#, r#"{"screening": ["off"]}"#] {
            assert_eq!(wanted::<DeclaredMany>(declared(unfit).leak()).await?, Err(StatusCode::UNPROCESSABLE_ENTITY), "{unfit}");
        }
        Ok(())
    }

    #[test]
    fn every_body_the_service_reads_has_a_contract_that_compiles() -> Outcome {
        use super::contract_of;
        use crate::api::wire::{Declared, DeclaredMany, LinkWanted, StatesWanted, ZipWanted};
        for compiled in
            [contract_of::<Declared>(), contract_of::<DeclaredMany>(), contract_of::<StatesWanted>(), contract_of::<LinkWanted>(), contract_of::<ZipWanted>()]
        {
            compiled?;
        }
        Ok(())
    }
}
