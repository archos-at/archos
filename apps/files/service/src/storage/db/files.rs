use super::{Db, DbError, FORGET_DOCUMENTS, TextWithoutNul};
use crate::domain::{Admission, Admitted, File, FileId, Home, HomeUsage, Org};
use sqlx::{AssertSqlSafe, Postgres, Transaction};

const USED: &str = "SELECT coalesce(sum(size), 0)::bigint FROM files.file WHERE org = $1 AND NOT gone";
const WAIT_FOR_A_FORM_MADE_ELSEWHERE: &str = "SET LOCAL statement_timeout = '300s'";

impl Db {
    pub(crate) async fn admit(&self, new: &Admission) -> Result<Admitted, DbError> {
        let mut change = self.pool.begin().await?;
        if let Some(limit) = new.limit {
            sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))").bind(&new.org).execute(&mut *change).await?;
            let used: i64 = sqlx::query_scalar(USED).bind(&new.org).fetch_one(&mut *change).await?;
            if used + new.size > limit {
                return Ok(Admitted::OverLimit { used });
            }
        }
        let admitted = sqlx::query_as::<_, File>(
            "INSERT INTO files.file (id, org, home, media, size, sha256, key)
             VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING RETURNING *",
        )
        .bind(new.id)
        .bind(&new.org)
        .bind(&new.home)
        .bind(TextWithoutNul(&new.media))
        .bind(new.size)
        .bind(&new.sha256)
        .bind(&new.key)
        .fetch_optional(&mut *change)
        .await?;
        change.commit().await?;
        Ok(admitted.map_or(Admitted::IdTaken, Admitted::New))
    }

    pub(crate) async fn used(&self, org: &Org) -> Result<i64, DbError> {
        Ok(sqlx::query_scalar(USED).bind(org).fetch_one(&self.pool).await?)
    }

    pub(crate) async fn file(&self, org: &Org, id: FileId) -> Result<Option<File>, DbError> {
        let found = sqlx::query_as::<_, File>("SELECT * FROM files.file WHERE id = $1 AND org = $2 AND NOT gone");
        Ok(found.bind(id).bind(org).fetch_optional(&self.pool).await?)
    }

    pub(crate) async fn file_id_taken(&self, id: FileId) -> Result<bool, DbError> {
        Ok(sqlx::query_scalar("SELECT EXISTS (SELECT FROM files.file WHERE id = $1)").bind(id).fetch_one(&self.pool).await?)
    }

    pub(crate) async fn forget_file(&self, org: &Org, id: FileId) -> Result<bool, DbError> {
        let mut change = self.pool.begin().await?;
        let forgotten =
            sqlx::query("UPDATE files.file SET gone = true WHERE id = $1 AND org = $2 AND NOT gone").bind(id).bind(org).execute(&mut *change).await?;
        sqlx::query(AssertSqlSafe(format!("{FORGET_DOCUMENTS} WHERE file = $1 AND org = $2 AND NOT gone"))).bind(id).bind(org).execute(&mut *change).await?;
        change.commit().await?;
        Ok(forgotten.rows_affected() > 0)
    }

    pub(crate) async fn forget_home(&self, org: &Org, home: &Home) -> Result<u64, DbError> {
        let mut change = self.pool.begin().await?;
        let of_home = "WHERE NOT gone AND file IN (SELECT id FROM files.file WHERE org = $1 AND home = $2)";
        let forgotten =
            sqlx::query("UPDATE files.file SET gone = true WHERE org = $1 AND home = $2 AND NOT gone").bind(org).bind(home).execute(&mut *change).await?;
        sqlx::query(AssertSqlSafe(format!("{FORGET_DOCUMENTS} {of_home}"))).bind(org).bind(home).execute(&mut *change).await?;
        change.commit().await?;
        Ok(forgotten.rows_affected())
    }

    pub(crate) async fn usage(&self, org: &Org) -> Result<Vec<HomeUsage>, DbError> {
        let usage = sqlx::query_as::<_, HomeUsage>(
            "SELECT home, count(*) AS files, coalesce(sum(size), 0)::bigint AS bytes FROM files.file
             WHERE org = $1 AND NOT gone GROUP BY home ORDER BY home",
        );
        Ok(usage.bind(org).fetch_all(&self.pool).await?)
    }

    pub(crate) async fn forgotten_files(&self, most: i64) -> Result<Vec<(FileId, String)>, DbError> {
        let forgotten = sqlx::query_as::<_, (FileId, String)>(
            "SELECT f.id, f.key FROM files.file f
             WHERE f.gone AND NOT EXISTS (SELECT FROM files.document d WHERE d.file = f.id) LIMIT $1",
        );
        Ok(forgotten.bind(most).fetch_all(&self.pool).await?)
    }

    pub(crate) async fn erase(&self, id: FileId) -> Result<(), DbError> {
        let erased = "DELETE FROM files.file f WHERE f.id = $1 AND f.gone AND NOT EXISTS (SELECT FROM files.document d WHERE d.file = f.id)";
        sqlx::query(erased).bind(id).execute(&self.pool).await?;
        Ok(())
    }

    pub(crate) async fn files(&self, org: &Org, ids: &[FileId]) -> Result<Vec<File>, DbError> {
        let found = sqlx::query_as::<_, File>("SELECT * FROM files.file WHERE id = ANY($1) AND org = $2 AND NOT gone");
        Ok(found.bind(ids).bind(org).fetch_all(&self.pool).await?)
    }

    pub(crate) async fn still_stored(&self, id: FileId) -> Result<bool, DbError> {
        Ok(sqlx::query_scalar("SELECT EXISTS (SELECT FROM files.file WHERE id = $1 AND NOT gone)").bind(id).fetch_one(&self.pool).await?)
    }

    pub(crate) async fn name_of(&self, id: FileId) -> Result<Option<String>, DbError> {
        let named = sqlx::query_scalar("SELECT name FROM files.document WHERE file = $1 AND NOT gone ORDER BY created, id LIMIT 1");
        Ok(named.bind(id).fetch_optional(&self.pool).await?)
    }

    pub(crate) async fn making_a_form_of(&self, id: FileId) -> Result<Transaction<'static, Postgres>, DbError> {
        let mut alone = self.pool.begin().await?;
        sqlx::query(WAIT_FOR_A_FORM_MADE_ELSEWHERE).execute(&mut *alone).await?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('form:' || $1::text, 0))").bind(id).execute(&mut *alone).await?;
        Ok(alone)
    }
}
