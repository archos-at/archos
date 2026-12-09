use super::{Db, DbError, readable};
use crate::domain::{Cut, Document, DocumentId};
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Recut {
    Cut { pages: i32, passages: i32 },
    Skipped,
    Later,
}

impl Db {
    pub(crate) async fn lease_outdated_cuts(&self, most: i64, lease: Duration) -> Result<Vec<Document>, DbError> {
        let leased = sqlx::query_scalar::<_, DocumentId>(concat!(
            "WITH outdated AS (
                 SELECT d.id FROM files.document d
                 WHERE ",
            cut_by_an_older_version!(),
            " AND coalesce(d.recut_skipped, 0) < $1
                   AND (d.lease_until IS NULL OR d.lease_until <= now())
                   AND NOT EXISTS (SELECT FROM files.document worked WHERE worked.file = d.file AND worked.lease_until > now())
                   AND NOT EXISTS (SELECT FROM files.document fresh
                                   WHERE fresh.failed IS NULL AND fresh.held IS NULL AND fresh.done < fresh.asked
                                     AND (fresh.due <= now() OR fresh.lease_until > now()))
                 ORDER BY d.id
                 LIMIT $2
                 FOR UPDATE SKIP LOCKED
             )
             UPDATE files.document d SET lease_until = now() + make_interval(secs => $3), claim = d.claim + 1
             FROM outdated WHERE d.id = outdated.id
             RETURNING d.id"
        ))
        .bind(Cut::current())
        .bind(most)
        .bind(lease.as_secs_f64())
        .fetch_all(&self.pool)
        .await?;
        let rows = sqlx::query(documents!("SELECT", "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = ANY($1)"));
        Ok(readable(rows.bind(&leased).fetch_all(&self.pool).await?))
    }

    pub(crate) async fn recut(&self, document: &Document, recut: Recut) -> Result<bool, DbError> {
        let settled = match recut {
            Recut::Cut { pages, passages } => sqlx::query(
                "UPDATE files.document SET pages = $3, passages = $4, shown_label = $5, shown_cut = $6, recut_skipped = NULL, lease_until = NULL,
                     revision = revision + 1, changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(pages)
            .bind(passages)
            .bind(document.label())
            .bind(Cut::current()),
            Recut::Skipped => sqlx::query("UPDATE files.document SET recut_skipped = $3, lease_until = NULL WHERE id = $1 AND claim = $2")
                .bind(document.id)
                .bind(document.claim)
                .bind(Cut::current()),
            Recut::Later => sqlx::query("UPDATE files.document SET lease_until = NULL WHERE id = $1 AND claim = $2").bind(document.id).bind(document.claim),
        };
        Ok(settled.execute(&self.pool).await?.rows_affected() > 0)
    }
}
