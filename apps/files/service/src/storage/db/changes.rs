use super::{Db, DbError, readable};
use crate::domain::{Document, DocumentId, Forgotten};
use crate::outside::changes::Listener;
use std::time::Duration;

const REFUSED_FIRST: Duration = Duration::from_secs(5);
const REFUSED_LONGEST: Duration = Duration::from_secs(900);

impl Db {
    pub(crate) async fn untold(&self, listener: Listener, most: i64) -> Result<Vec<Document>, DbError> {
        let untold = match listener {
            Listener::WebApp => documents!(
                "SELECT",
                "FROM files.document d JOIN files.file f ON f.id = d.file
                 WHERE d.told < d.revision AND NOT d.gone
                   AND NOT EXISTS (SELECT 1 FROM files.refused r WHERE r.listener = $2 AND r.id = d.id AND r.tell_after > now())
                 ORDER BY d.changed LIMIT $1"
            ),
            Listener::AgentHost => documents!(
                "SELECT",
                "FROM files.document d JOIN files.file f ON f.id = d.file
                 WHERE d.told_agent < d.revision AND NOT d.gone
                   AND NOT EXISTS (SELECT 1 FROM files.refused r WHERE r.listener = $2 AND r.id = d.id AND r.tell_after > now())
                 ORDER BY d.changed LIMIT $1"
            ),
        };
        Ok(readable(sqlx::query(untold).bind(most).bind(listener.name()).fetch_all(&self.pool).await?))
    }

    pub(crate) async fn forgotten(&self, listener: Listener, most: i64) -> Result<Vec<Forgotten>, DbError> {
        let forgotten = match listener {
            Listener::WebApp => {
                "SELECT id, org, file, scope, name, folder, wanted, round, reading, revision, changed FROM files.forgotten g
                 WHERE g.told < g.revision
                   AND NOT EXISTS (SELECT 1 FROM files.refused r WHERE r.listener = $2 AND r.id = g.id AND r.tell_after > now())
                 ORDER BY g.changed LIMIT $1"
            }
            Listener::AgentHost => {
                "SELECT id, org, file, scope, name, folder, wanted, round, reading, revision, changed FROM files.forgotten g
                 WHERE g.told_agent < g.revision
                   AND NOT EXISTS (SELECT 1 FROM files.refused r WHERE r.listener = $2 AND r.id = g.id AND r.tell_after > now())
                 ORDER BY g.changed LIMIT $1"
            }
        };
        Ok(sqlx::query_as::<_, Forgotten>(forgotten).bind(most).bind(listener.name()).fetch_all(&self.pool).await?)
    }

    pub(crate) async fn told(&self, listener: Listener, told: &[(DocumentId, i64)]) -> Result<(), DbError> {
        let (ids, revisions): (Vec<DocumentId>, Vec<i64>) = told.iter().copied().unzip();
        let (documents, forgotten) = match listener {
            Listener::WebApp => (
                "UPDATE files.document d SET told = t.revision FROM unnest($1::uuid[], $2::bigint[]) AS t (id, revision)
                 WHERE d.id = t.id AND d.told < t.revision",
                "UPDATE files.forgotten g SET told = t.revision FROM unnest($1::uuid[], $2::bigint[]) AS t (id, revision)
                 WHERE g.id = t.id AND g.told < t.revision",
            ),
            Listener::AgentHost => (
                "UPDATE files.document d SET told_agent = t.revision FROM unnest($1::uuid[], $2::bigint[]) AS t (id, revision)
                 WHERE d.id = t.id AND d.told_agent < t.revision",
                "UPDATE files.forgotten g SET told_agent = t.revision FROM unnest($1::uuid[], $2::bigint[]) AS t (id, revision)
                 WHERE g.id = t.id AND g.told_agent < t.revision",
            ),
        };
        let mut change = self.pool.begin().await?;
        sqlx::query(documents).bind(&ids).bind(&revisions).execute(&mut *change).await?;
        sqlx::query(forgotten).bind(&ids).bind(&revisions).execute(&mut *change).await?;
        sqlx::query("DELETE FROM files.forgotten WHERE id = ANY($1) AND told >= revision AND told_agent >= revision").bind(&ids).execute(&mut *change).await?;
        sqlx::query("DELETE FROM files.refused WHERE listener = $1 AND id = ANY($2)").bind(listener.name()).bind(&ids).execute(&mut *change).await?;
        change.commit().await?;
        Ok(())
    }

    pub(crate) async fn refused(&self, listener: Listener, refused: &[DocumentId]) -> Result<Vec<(DocumentId, i32)>, DbError> {
        let (first, longest) = (self.patience.waited(REFUSED_FIRST), self.patience.waited(REFUSED_LONGEST));
        let refusals = sqlx::query_as::<_, (DocumentId, i32)>(
            "INSERT INTO files.refused AS r (listener, id, refusals, tell_after)
             SELECT $1, id, 1, now() + make_interval(secs => $3) FROM unnest($2::uuid[]) AS id
             ON CONFLICT (listener, id) DO UPDATE
             SET refusals = r.refusals + 1, tell_after = now() + make_interval(secs => least($3 * power(2, r.refusals), $4))
             RETURNING id, refusals",
        );
        Ok(refusals.bind(listener.name()).bind(refused).bind(first.as_secs_f64()).bind(longest.as_secs_f64()).fetch_all(&self.pool).await?)
    }
}
