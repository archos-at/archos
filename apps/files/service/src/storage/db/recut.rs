use super::{Db, DbError, JsonWithoutNul, TextWithoutNul, readable};
use crate::domain::{Cut, Document, DocumentId, Org};
use crate::read::understanding::Learned;
use std::time::Duration;

pub(crate) const MOST_RECUT_ATTEMPTS: i16 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::Type, strum::IntoStaticStr)]
#[sqlx(type_name = "text", rename_all = "snake_case")]
#[strum(serialize_all = "snake_case")]
pub(crate) enum NotRecut {
    KeptReadsMissing,
    Failed,
    Crashed,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Recut {
    Cut { pages: i32, passages: i32, learned: Box<Learned> },
    Skipped(NotRecut),
    Later,
}

impl Db {
    pub(crate) async fn give_up_crashed_recuts(&self) -> Result<Vec<DocumentId>, DbError> {
        let given_up = sqlx::query_scalar::<_, DocumentId>(concat!(
            "UPDATE files.document SET recut_skipped = $1, recut_skipped_why = $2
             WHERE ",
            cut_by_an_older_version!(),
            " AND coalesce(recut_skipped, 0) < $1 AND recut_attempts >= $3 AND (lease_until IS NULL OR lease_until <= now())
             RETURNING id"
        ));
        Ok(given_up.bind(Cut::current()).bind(NotRecut::Crashed).bind(MOST_RECUT_ATTEMPTS).fetch_all(&self.pool).await?)
    }

    pub(crate) async fn lease_outdated_cuts(&self, most: i64, lease: Duration, except: &[Org]) -> Result<Vec<Document>, DbError> {
        let leased = sqlx::query_scalar::<_, DocumentId>(concat!(
            "WITH outdated AS (
                 SELECT d.id FROM files.document d
                 WHERE ",
            cut_by_an_older_version!(),
            " AND coalesce(d.recut_skipped, 0) < $1 AND d.recut_attempts < $4 AND d.org <> ALL($5)
                   AND (d.lease_until IS NULL OR d.lease_until <= now())
                   AND NOT EXISTS (SELECT FROM files.document worked WHERE worked.file = d.file AND worked.lease_until > now())
                   AND NOT EXISTS (SELECT FROM files.document fresh
                                   WHERE fresh.failed IS NULL AND fresh.held IS NULL AND fresh.done < fresh.asked
                                     AND (fresh.due <= now() OR fresh.lease_until > now()))
                 ORDER BY d.id
                 LIMIT $2
                 FOR UPDATE SKIP LOCKED
             )
             UPDATE files.document d SET lease_until = now() + make_interval(secs => $3), claim = d.claim + 1, recut_attempts = d.recut_attempts + 1
             FROM outdated WHERE d.id = outdated.id
             RETURNING d.id"
        ))
        .bind(Cut::current())
        .bind(most)
        .bind(lease.as_secs_f64())
        .bind(MOST_RECUT_ATTEMPTS)
        .bind(except.iter().map(Org::as_str).collect::<Vec<_>>())
        .fetch_all(&self.pool)
        .await?;
        let rows = sqlx::query(documents!("SELECT", "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = ANY($1)"));
        Ok(readable(rows.bind(&leased).fetch_all(&self.pool).await?))
    }

    pub(crate) async fn recut(&self, document: &Document, recut: &Recut) -> Result<bool, DbError> {
        let settled = match recut {
            Recut::Cut { pages, passages, learned } => sqlx::query(
                "UPDATE files.document SET pages = $3, passages = $4, shown_label = $5, shown_cut = $6, learned = $7, recut_skipped = NULL, recut_skipped_why = NULL,
                     recut_attempts = 0, lease_until = NULL, revision = files.next_revision(revision), changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(pages)
            .bind(passages)
            .bind(TextWithoutNul(&document.label()))
            .bind(Cut::current())
            .bind(JsonWithoutNul(learned)),
            Recut::Skipped(why) => sqlx::query(
                "UPDATE files.document SET recut_skipped = $3, recut_skipped_why = $4, recut_attempts = 0, lease_until = NULL WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(Cut::current())
            .bind(why),
            Recut::Later => {
                sqlx::query("UPDATE files.document SET recut_attempts = greatest(recut_attempts - 1, 0), lease_until = NULL WHERE id = $1 AND claim = $2")
                    .bind(document.id)
                    .bind(document.claim)
            }
        };
        Ok(settled.execute(&self.pool).await?.rows_affected() > 0)
    }
}
