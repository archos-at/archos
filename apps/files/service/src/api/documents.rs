use super::caller::Caller;
use super::refusal::Refusal;
use super::wire::{Changed, Declared, DeclaredMany, Document, Refused, Screening, StatesWanted};
use super::{App, PLATFORM};
use crate::domain::{Declaration, DocumentId, NotDeclared, Org, Scope};
use crate::outside::index::Collection;
use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use std::collections::HashSet;
use std::sync::Arc;
use uuid::Uuid;

const LONGEST_NAME: usize = 255;
const OFFICE_SHELVES: [&str; 2] = ["archiv_", "office_shelf_"];
const PERSONAL_SHELF: &str = "personal_";
pub(super) const MOST_AT_ONCE: usize = 1000;

fn open_to(scope: &Scope, org: &Org) -> bool {
    let scope = scope.as_str();
    let office: String = org.as_str().chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' }).collect();
    if Collection::of(scope) == Collection::Corpus {
        return org.as_str() == PLATFORM;
    }
    if let Some(shelf) = OFFICE_SHELVES.iter().find_map(|prefix| scope.strip_prefix(prefix)) {
        return shelf == office;
    }
    match scope.strip_prefix(PERSONAL_SHELF) {
        Some(shelf) => shelf.strip_prefix(&office).and_then(|person| person.strip_prefix("__")).is_some_and(|person| !person.is_empty()),
        None => true,
    }
}

async fn checked(app: &App, org: &Org, id: DocumentId, wanted: Declared) -> Result<Declaration, Refusal> {
    if wanted.name.is_empty() || wanted.name.chars().count() > LONGEST_NAME || wanted.name.chars().any(char::is_control) {
        return Err(Refusal::BadDocumentName);
    }
    match &wanted.reading.screening {
        Screening::Policy(policy) => drop(crate::read::screen::Rules::of(policy)?),
        Screening::Released { sha256 } => {
            let file = app.db.file(org, wanted.file).await?.ok_or(Refusal::NoSuchFile)?;
            if !crate::read::screen::releases(sha256, &file.sha256) {
                return Err(Refusal::ReleasedOtherBytes);
            }
        }
        Screening::Off => {}
    }
    let scope = Scope::parse(&wanted.scope)?;
    if !open_to(&scope, org) {
        return Err(Refusal::CorpusScope);
    }
    Ok(Declaration {
        id,
        org: org.clone(),
        file: wanted.file,
        scope,
        name: wanted.name,
        folder: wanted.folder,
        wanted: wanted.wanted,
        round: wanted.round,
        reading: wanted.reading,
    })
}

async fn declared(app: &App, org: &Org, all: &[Declaration]) -> Result<Vec<Document>, Refusal> {
    let declared = match app.db.declare_all(org, all).await? {
        Ok(documents) => documents.into_iter().map(Document::from).collect(),
        Err(NotDeclared::NoSuchFile) => return Err(Refusal::NoSuchFile),
        Err(NotDeclared::IdTaken) => return Err(Refusal::IdInUse),
    };
    app.wake.notify_one();
    Ok(declared)
}

#[utoipa::path(put, path = "/v1/documents/{id}", params(("id" = Uuid, Path)), request_body = Declared, responses((status = 200, body = Document), (status = "default", body = Refused)))]
pub(super) async fn declare(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(id): Path<Uuid>,
    Json(wanted): Json<Declared>,
) -> Result<Json<Document>, Refusal> {
    let declaration = checked(&app, &caller.org, DocumentId(id), wanted).await?;
    declared(&app, &caller.org, &[declaration]).await?.pop().map(Json).ok_or(Refusal::IdInUse)
}

#[utoipa::path(put, path = "/v1/documents", request_body = DeclaredMany, responses((status = 200, body = Changed), (status = "default", body = Refused)))]
pub(super) async fn declare_many(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<DeclaredMany>) -> Result<Json<Changed>, Refusal> {
    if wanted.documents.len() > MOST_AT_ONCE {
        return Err(Refusal::TooMany);
    }
    let mut ids = HashSet::new();
    let mut all = Vec::with_capacity(wanted.documents.len());
    for one in wanted.documents {
        if !ids.insert(one.id) {
            return Err(Refusal::Twice);
        }
        all.push(checked(&app, &caller.org, one.id, one.declared).await?);
    }
    Ok(Json(Changed { documents: declared(&app, &caller.org, &all).await? }))
}

#[utoipa::path(get, path = "/v1/documents/{id}", params(("id" = Uuid, Path)), responses((status = 200, body = Document), (status = "default", body = Refused)))]
pub(super) async fn document(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<Json<Document>, Refusal> {
    app.db.document(&caller.org, DocumentId(id)).await?.map(Document::from).map(Json).ok_or(Refusal::NoSuchDocument)
}

#[utoipa::path(post, path = "/v1/documents/states", request_body = StatesWanted, responses((status = 200, body = Changed), (status = "default", body = Refused)))]
pub(super) async fn states(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<StatesWanted>) -> Result<Json<Changed>, Refusal> {
    if wanted.documents.len() > MOST_AT_ONCE {
        return Err(Refusal::TooMany);
    }
    let found = app.db.documents(&caller.org, &wanted.documents).await?;
    Ok(Json(Changed { documents: found.into_iter().map(Document::from).collect() }))
}

#[utoipa::path(delete, path = "/v1/documents/{id}", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = Refused)))]
pub(super) async fn forget_document(State(app): State<Arc<App>>, caller: Caller, Path(id): Path<Uuid>) -> Result<StatusCode, Refusal> {
    if !app.db.forget_document(&caller.org, DocumentId(id)).await? {
        return Err(Refusal::NoSuchDocument);
    }
    app.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use crate::domain::Scope;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    #[test]
    fn an_office_declares_only_into_its_own_shelves_and_only_the_platform_into_the_corpus() -> Outcome {
        let office = crate::domain::Org::parse("org_01H8.A")?;
        let platform = crate::domain::Org::parse(super::PLATFORM)?;
        let open = |scope: &str, org: &crate::domain::Org| Scope::parse(scope).map(|scope| super::open_to(&scope, org));
        for own in ["archiv_org_01H8_A", "office_shelf_org_01H8_A", "personal_org_01H8_A__user_1", "proj_0f9e", "s_chat"] {
            assert!(open(own, &office)?, "{own}");
        }
        for foreign in
            ["archiv_org_other", "office_shelf_org_01H8_AB", "personal_org_other__user_1", "personal_org_01H8_A__", "personal_org_01H8_A_user", "oib"]
        {
            assert!(!open(foreign, &office)?, "{foreign}");
        }
        assert!(open("oib", &platform)?);
        Ok(())
    }
}
