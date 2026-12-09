use super::answer::{Answered, Forgotten};
use super::body::Json;
use super::caller::Caller;
use super::refusal::{Conflict, NotFound, Refusal, Refuses};
use super::values::DocumentAt;
use super::wire::{Changed, Declared, DeclaredMany, Document, Screening, StatesWanted};
use super::{App, PLATFORM};
use crate::domain::{Declaration, DocumentId, NotDeclared, Org, Scope};
use crate::outside::index::Collection;
use axum::extract::{Path, State};
use std::sync::Arc;

const OFFICE_SHELVES: [&str; 2] = ["archiv_", "office_shelf_"];
const PERSONAL_SHELF: &str = "personal_";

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
    if !open_to(&wanted.scope, org) {
        return Err(Refusal::CorpusScope);
    }
    Ok(Declaration {
        id,
        org: org.clone(),
        file: wanted.file,
        scope: wanted.scope,
        name: wanted.name.into(),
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

#[utoipa::path(put, path = "/v1/documents/{id}", params(DocumentAt))]
pub(super) async fn declare(
    State(app): State<Arc<App>>,
    caller: Caller,
    Path(at): Path<DocumentAt>,
    Json(wanted): Json<Declared>,
) -> Result<Answered<Document>, Refuses<(NotFound, Conflict)>> {
    let declaration = checked(&app, &caller.org, at.id, wanted).await?;
    Ok(declared(&app, &caller.org, &[declaration]).await?.pop().map(Answered).ok_or(Refusal::IdInUse)?)
}

#[utoipa::path(put, path = "/v1/documents")]
pub(super) async fn declare_many(
    State(app): State<Arc<App>>,
    caller: Caller,
    Json(wanted): Json<DeclaredMany>,
) -> Result<Answered<Changed>, Refuses<(NotFound, Conflict)>> {
    if !wanted.documents.each_once() {
        return Err(Refusal::DeclaredTwice.into());
    }
    let mut all = Vec::new();
    for one in wanted.documents {
        all.push(checked(&app, &caller.org, one.id, one.declared).await?);
    }
    Ok(Answered(Changed { documents: declared(&app, &caller.org, &all).await? }))
}

#[utoipa::path(get, path = "/v1/documents/{id}", params(DocumentAt))]
pub(super) async fn document(State(app): State<Arc<App>>, caller: Caller, Path(at): Path<DocumentAt>) -> Result<Answered<Document>, Refuses<NotFound>> {
    Ok(app.db.document(&caller.org, at.id).await?.map(Document::from).map(Answered).ok_or(Refusal::NoSuchDocument)?)
}

#[utoipa::path(post, path = "/v1/documents/states")]
pub(super) async fn states(State(app): State<Arc<App>>, caller: Caller, Json(wanted): Json<StatesWanted>) -> Result<Answered<Changed>, Refuses<()>> {
    let found = app.db.documents(&caller.org, wanted.documents.as_ref()).await?;
    Ok(Answered(Changed { documents: found.into_iter().map(Document::from).collect() }))
}

#[utoipa::path(delete, path = "/v1/documents/{id}", params(DocumentAt))]
pub(super) async fn forget_document(State(app): State<Arc<App>>, caller: Caller, Path(at): Path<DocumentAt>) -> Result<Forgotten, Refuses<NotFound>> {
    if !app.db.forget_document(&caller.org, at.id).await? {
        return Err(Refusal::NoSuchDocument.into());
    }
    app.wake.notify_one();
    Ok(Forgotten)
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
