use super::{Db, DbError, FORGET_DOCUMENTS, FORGET_WHAT_A_READ_LEARNED, decoded, readable};
use crate::api::wire::Priority;
use crate::domain::{Declaration, Declared, Document, DocumentId, NotDeclared, Org, Wanted};
use sqlx::AssertSqlSafe;
use sqlx::types::Json;
use std::collections::HashMap;
use tracing::warn;
use uuid::Uuid;

impl Db {
    pub(crate) async fn declare(&self, new: &Declaration) -> Result<Declared, DbError> {
        Ok(match self.declare_all(&new.org, std::slice::from_ref(new)).await? {
            Ok(mut documents) => documents.pop().map_or(Declared::IdTaken, |document| Declared::Known(Box::new(document))),
            Err(NotDeclared::NoSuchFile) => Declared::NoSuchFile,
            Err(NotDeclared::IdTaken) => Declared::IdTaken,
        })
    }

    pub(crate) async fn declare_all(&self, org: &Org, all: &[Declaration]) -> Result<Result<Vec<Document>, NotDeclared>, DbError> {
        let ids: Vec<Uuid> = all.iter().map(|new| new.id.0).collect();
        let files: Vec<Uuid> = all.iter().map(|new| new.file.0).collect();
        let mut change = self.pool.begin().await?;
        let stored: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM files.file WHERE id = ANY($1) AND org = $2 AND NOT gone FOR SHARE")
            .bind(&files)
            .bind(org)
            .fetch_all(&mut *change)
            .await?;
        if files.iter().any(|file| !stored.contains(file)) {
            return Ok(Err(NotDeclared::NoSuchFile));
        }
        let earlier: HashMap<Uuid, i64> = sqlx::query_as("DELETE FROM files.forgotten WHERE id = ANY($1) AND org = $2 RETURNING id, revision")
            .bind(&ids)
            .bind(org)
            .fetch_all(&mut *change)
            .await?
            .into_iter()
            .collect();
        let wanted = |new: &Declaration| match new.wanted {
            Wanted::Searchable => "searchable",
            Wanted::Kept => "kept",
        };
        sqlx::query(
            "INSERT INTO files.document AS d (id, org, file, scope, name, folder, wanted, round, reading, bulk, revision)
             SELECT n.id, $2, n.file, n.scope, n.name, n.folder, n.wanted, n.round, n.reading, n.bulk, n.revision
             FROM unnest($1::uuid[], $3::uuid[], $4::text[], $5::text[], $6::text[], $7::text[], $8::integer[], $9::jsonb[], $10::boolean[], $11::bigint[])
                 AS n (id, file, scope, name, folder, wanted, round, reading, bulk, revision)
             ON CONFLICT (id) DO UPDATE SET file = EXCLUDED.file, scope = EXCLUDED.scope, name = EXCLUDED.name,
                 folder = EXCLUDED.folder, wanted = EXCLUDED.wanted, round = EXCLUDED.round, reading = EXCLUDED.reading,
                 bulk = EXCLUDED.bulk, gone = false, asked = d.asked + 1, failed = NULL, held = NULL, waiting = NULL, waiting_since = NULL, delays = 0,
                 due = now(), revision = d.revision + 1, changed = now()
             WHERE d.org = EXCLUDED.org
               AND (d.file, d.scope, d.name, d.folder, d.wanted, d.round, d.reading, d.gone)
                   IS DISTINCT FROM (EXCLUDED.file, EXCLUDED.scope, EXCLUDED.name, EXCLUDED.folder, EXCLUDED.wanted, EXCLUDED.round, EXCLUDED.reading, false)",
        )
        .bind(&ids)
        .bind(org)
        .bind(&files)
        .bind(all.iter().map(|new| new.scope.as_str()).collect::<Vec<_>>())
        .bind(all.iter().map(|new| new.name.as_str()).collect::<Vec<_>>())
        .bind(all.iter().map(|new| new.folder.as_str()).collect::<Vec<_>>())
        .bind(all.iter().map(wanted).collect::<Vec<_>>())
        .bind(all.iter().map(|new| new.round).collect::<Vec<_>>())
        .bind(all.iter().map(|new| Json(&new.reading)).collect::<Vec<_>>())
        .bind(all.iter().map(|new| new.reading.priority == Priority::Bulk).collect::<Vec<_>>())
        .bind(all.iter().map(|new| earlier.get(&new.id.0).map_or(1, |revision| revision + 1)).collect::<Vec<_>>())
        .execute(&mut *change)
        .await?;
        let found =
            sqlx::query(documents!("SELECT", "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = ANY($1) AND d.org = $2 AND NOT d.gone"));
        let mut known = HashMap::new();
        let mut undecodable = Vec::new();
        for (id, document) in decoded(found.bind(&ids).bind(org).fetch_all(&mut *change).await?) {
            match document {
                Ok(document) => {
                    known.insert(id, document);
                }
                Err(error) => {
                    warn!(document = %id.0, %error, "what an earlier read learned no longer decodes, and is forgotten so the document is read again");
                    undecodable.push(id);
                }
            }
        }
        if !undecodable.is_empty() {
            sqlx::query(FORGET_WHAT_A_READ_LEARNED).bind(&undecodable).execute(&mut *change).await?;
            let again = sqlx::query(documents!(
                "SELECT",
                "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = ANY($1) AND d.org = $2 AND NOT d.gone"
            ));
            for (id, document) in decoded(again.bind(&undecodable).bind(org).fetch_all(&mut *change).await?) {
                known.insert(id, document?);
            }
        }
        let Some(declared) = all.iter().map(|new| known.remove(&new.id)).collect::<Option<Vec<_>>>() else {
            return Ok(Err(NotDeclared::IdTaken));
        };
        change.commit().await?;
        Ok(Ok(declared))
    }

    pub(crate) async fn document(&self, org: &Org, id: DocumentId) -> Result<Option<Document>, DbError> {
        let found = sqlx::query_as::<_, Document>(documents!(
            "SELECT",
            "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = $1 AND d.org = $2 AND NOT d.gone"
        ));
        Ok(found.bind(id).bind(org).fetch_optional(&self.pool).await?)
    }

    pub(crate) async fn documents(&self, org: &Org, ids: &[DocumentId]) -> Result<Vec<Document>, DbError> {
        let found =
            sqlx::query(documents!("SELECT", "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = ANY($1) AND d.org = $2 AND NOT d.gone"));
        Ok(readable(found.bind(ids).bind(org).fetch_all(&self.pool).await?))
    }

    pub(crate) async fn forget_document(&self, org: &Org, id: DocumentId) -> Result<bool, DbError> {
        let forgotten =
            sqlx::query(AssertSqlSafe(format!("{FORGET_DOCUMENTS} WHERE id = $1 AND org = $2 AND NOT gone"))).bind(id).bind(org).execute(&self.pool).await?;
        Ok(forgotten.rows_affected() > 0)
    }

    pub(crate) async fn topics(&self, org: &Org, most: i64) -> Result<Vec<String>, DbError> {
        let known = sqlx::query_scalar::<_, String>(
            "SELECT DISTINCT topic FROM files.document d, jsonb_array_elements_text(d.learned #> '{document,facts,topics}') AS topic
             WHERE d.org = $1 AND NOT d.gone ORDER BY topic LIMIT $2",
        );
        Ok(known.bind(org).bind(most).fetch_all(&self.pool).await?)
    }
}
