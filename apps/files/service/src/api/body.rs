use axum::extract::{FromRequest, Request};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::de::DeserializeOwned;
use serde_json::{Number, Value};
use std::fmt::Display;

const BEYOND_I64: f64 = 9_223_372_036_854_775_808.0;

#[derive(Debug)]
pub(super) struct Json<T>(pub T);

impl<S: Send + Sync, T: DeserializeOwned> FromRequest<S> for Json<T> {
    type Rejection = Response;

    async fn from_request(request: Request, state: &S) -> Result<Self, Response> {
        let axum::Json(mut said) = axum::Json::<Value>::from_request(request, state).await.map_err(IntoResponse::into_response)?;
        if !said.is_object() {
            return Err(does_not_fit("a JSON object is expected"));
        }
        whole_numbers_as_integers(&mut said);
        serde_path_to_error::deserialize(said).map(Self).map_err(does_not_fit)
    }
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

    #[derive(Debug, PartialEq, Eq, Deserialize)]
    struct Counted {
        seconds: u32,
        round: i32,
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
}
