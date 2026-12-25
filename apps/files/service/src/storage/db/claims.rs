use super::{Db, DbError, FORGET_WHAT_A_READ_LEARNED, JsonWithoutNul, TextWithoutNul, decoded};
use crate::domain::{Claims, Cut, Document, DocumentId, Failure, Org, Outcome, Waiting};
use crate::read::understanding::Progress;
use sqlx::AssertSqlSafe;
use std::time::Duration;
use tracing::{error, warn};

const MAX_CRASHES: i16 = 3;
const FIRST_DELAY_SECONDS: f64 = 5.0;
const LONGEST_DELAY_SECONDS: f64 = 900.0;

impl Db {
    pub(crate) async fn probe(&self, waiting: Waiting, org: Option<&Org>, except: &[Org]) -> Result<bool, DbError> {
        let probed = sqlx::query(
            "UPDATE files.document SET due = now(), changed = now()
             WHERE id = (SELECT id FROM files.document
                         WHERE waiting = $1 AND ($2::text IS NULL OR org = $2) AND org <> ALL($3) AND done < asked AND failed IS NULL AND held IS NULL
                           AND due > now() AND (lease_until IS NULL OR lease_until <= now())
                         ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED)",
        )
        .bind(waiting)
        .bind(org)
        .bind(except.iter().map(Org::as_str).collect::<Vec<_>>())
        .execute(&self.pool)
        .await?;
        Ok(probed.rows_affected() > 0)
    }

    pub(crate) async fn woken(&self, waiting: Waiting, org: Option<&Org>, except: &[Org]) -> Result<u64, DbError> {
        let woken = sqlx::query(
            "UPDATE files.document SET due = now(), delays = 0, changed = now()
             WHERE id IN (SELECT id FROM files.document
                          WHERE waiting = $1 AND ($2::text IS NULL OR org = $2) AND org <> ALL($3) AND done < asked AND failed IS NULL AND held IS NULL AND due > now()
                          ORDER BY id FOR UPDATE SKIP LOCKED)",
        )
        .bind(waiting)
        .bind(org)
        .bind(except.iter().map(Org::as_str).collect::<Vec<_>>())
        .execute(&self.pool)
        .await?;
        Ok(woken.rows_affected())
    }

    pub(crate) async fn claim(&self, most: i64, lease: Duration, claims: Claims) -> Result<Vec<Document>, DbError> {
        let claimed = sqlx::query_as::<_, (DocumentId, i64)>(
            "WITH busy AS (
                 SELECT org, count(*) AS running FROM files.document WHERE lease_until > now() GROUP BY org
             ), retried_now AS (
                 SELECT 1 FROM files.document WHERE attempts > 1 AND lease_until > now()
             ), waiting AS (
                 SELECT d.id, d.file, d.due, d.attempts, d.bulk,
                        coalesce(busy.running, 0) + row_number() OVER (PARTITION BY d.org ORDER BY d.bulk, d.due) AS turn,
                        row_number() OVER (PARTITION BY d.attempts > 0 ORDER BY d.attempts, d.due) AS retry_turn
                 FROM files.document d LEFT JOIN busy USING (org)
                 WHERE d.failed IS NULL AND d.held IS NULL AND d.done < d.asked AND d.due <= now()
                   AND (d.lease_until IS NULL OR d.lease_until <= now())
                   AND ($3::boolean IS NULL OR (d.bulk AND NOT d.gone) = $3)
                   AND NOT EXISTS (SELECT FROM files.document worked WHERE worked.file = d.file AND worked.lease_until > now())
             ), ready AS (
                 SELECT id, bulk, turn, due, row_number() OVER (PARTITION BY file ORDER BY bulk, due, id) AS file_turn
                 FROM waiting
                 WHERE attempts = 0 OR (retry_turn = 1 AND NOT EXISTS (SELECT FROM retried_now))
             ), next AS (
                 SELECT id FROM ready WHERE file_turn = 1
                 ORDER BY bulk, turn, due
                 LIMIT $1
             ), mine AS (
                 SELECT id FROM files.document WHERE id IN (SELECT id FROM next)
                   AND (lease_until IS NULL OR lease_until <= now())
                 FOR UPDATE SKIP LOCKED
             )
             UPDATE files.document d
             SET lease_until = now() + make_interval(secs => $2), claim = d.claim + 1, attempts = d.attempts + 1, revision = files.next_revision(d.revision), progress = NULL
             FROM mine WHERE d.id = mine.id
             RETURNING d.id, d.claim",
        )
        .bind(most)
        .bind(lease.as_secs_f64())
        .bind(claims.only_bulk())
        .fetch_all(&self.pool)
        .await?;
        let ids: Vec<DocumentId> = claimed.iter().map(|(id, _)| *id).collect();
        let rows = sqlx::query(documents!("SELECT", "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = ANY($1)"));
        let mut documents = Vec::with_capacity(claimed.len());
        for (id, read) in decoded(rows.bind(&ids).fetch_all(&self.pool).await?) {
            match read {
                Ok(document) => documents.push(document),
                Err(error) => {
                    let claim = claimed.iter().find(|(claimed, _)| *claimed == id).map_or(0, |(_, claim)| *claim);
                    self.forget_or_fail_undecodable(id, claim, &error).await?;
                }
            }
        }
        Ok(documents)
    }

    async fn forget_or_fail_undecodable(&self, id: DocumentId, claim: i64, error: &sqlx::Error) -> Result<(), DbError> {
        let mut change = self.pool.begin().await?;
        let forgot =
            sqlx::query(AssertSqlSafe(format!("{FORGET_WHAT_A_READ_LEARNED} AND claim = $2"))).bind(vec![id]).bind(claim).execute(&mut *change).await?;
        let again = sqlx::query(documents!("SELECT", "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = $1"));
        let decodes = decoded(again.bind(id).fetch_all(&mut *change).await?).into_iter().all(|(_, read)| read.is_ok());
        if forgot.rows_affected() > 0 && decodes {
            change.commit().await?;
            warn!(document = %id.0, %error, "what an earlier read learned no longer decodes, and is forgotten so the document is read again");
            return Ok(());
        }
        change.rollback().await?;
        error!(document = %id.0, %error, "a claimed document cannot be read from its row, and its read fails");
        self.fail_undecodable(id, claim).await
    }

    async fn fail_undecodable(&self, id: DocumentId, claim: i64) -> Result<(), DbError> {
        sqlx::query(
            "UPDATE files.document SET failed = $3, attempts = 0, waiting = NULL, waiting_since = NULL, lease_until = NULL, revision = files.next_revision(revision), changed = now()
             WHERE id = $1 AND claim = $2",
        )
        .bind(id)
        .bind(claim)
        .bind(Failure::Crashed)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub(crate) async fn showing(&self, document: &Document) -> Result<(), DbError> {
        let marked = sqlx::query(
            "UPDATE files.document SET shown = $3, shown_file = NULL, shown_round = NULL
             WHERE id = $1 AND claim = $2 AND (shown IS DISTINCT FROM $3 OR shown_file IS DISTINCT FROM $4)",
        );
        marked.bind(document.id).bind(document.claim).bind(&document.scope).bind(document.file).execute(&self.pool).await?;
        Ok(())
    }

    pub(crate) async fn shown_so_far(&self, document: &Document, pages: i32, passages: i32) -> Result<bool, DbError> {
        let shown = sqlx::query(
            "UPDATE files.document SET shown = $3, shown_file = $4, shown_round = $5, pages = $6, passages = $7, learned = NULL,
                 revision = files.next_revision(revision), changed = now()
             WHERE id = $1 AND claim = $2",
        );
        let shown = shown.bind(document.id).bind(document.claim).bind(&document.scope).bind(document.file).bind(document.round).bind(pages).bind(passages);
        Ok(shown.execute(&self.pool).await?.rows_affected() > 0)
    }

    pub(crate) async fn progressed(&self, document: &Document, passages: Option<i32>, progress: &Progress) -> Result<bool, DbError> {
        let progressed = sqlx::query(
            "UPDATE files.document SET progress = $3, passages = coalesce($4, passages), revision = files.next_revision(revision), changed = now()
             WHERE id = $1 AND claim = $2",
        );
        let progressed = progressed.bind(document.id).bind(document.claim).bind(JsonWithoutNul(progress)).bind(passages);
        Ok(progressed.execute(&self.pool).await?.rows_affected() > 0)
    }

    pub(crate) fn crashed_too_often(document: &Document) -> bool {
        document.attempts > MAX_CRASHES
    }

    pub(crate) async fn extend(&self, document: &Document, lease: Duration) -> Result<bool, DbError> {
        let held = sqlx::query("UPDATE files.document SET lease_until = now() + make_interval(secs => $3) WHERE id = $1 AND claim = $2")
            .bind(document.id)
            .bind(document.claim)
            .bind(lease.as_secs_f64())
            .execute(&self.pool)
            .await?;
        Ok(held.rows_affected() > 0)
    }

    pub(crate) async fn settle(&self, document: &Document, outcome: &Outcome) -> Result<bool, DbError> {
        let settled = match outcome {
            Outcome::Searchable { pages, passages, screened, learned } => sqlx::query(
                "UPDATE files.document SET done = $3, shown = $4, shown_file = $5, shown_round = $6, pages = $7, passages = $8, learned = $9,
                     screened = $10, screened_with = $11, shown_label = $12, shown_cut = $13, recut_skipped = NULL, recut_skipped_why = NULL, recut_attempts = 0, attempts = 0, delays = 0, waiting = NULL, waiting_since = NULL, lease_until = NULL, revision = files.next_revision(revision),
                     changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(document.asked)
            .bind(&document.scope)
            .bind(document.file)
            .bind(document.round)
            .bind(pages)
            .bind(passages)
            .bind(JsonWithoutNul(learned))
            .bind(screened)
            .bind(JsonWithoutNul(&document.reading.0.screening))
            .bind(TextWithoutNul(&document.label()))
            .bind(Cut::current()),
            Outcome::Placed => sqlx::query(
                "UPDATE files.document SET done = $3, attempts = 0, delays = 0, waiting = NULL, waiting_since = NULL, lease_until = NULL,
                     revision = files.next_revision(revision), changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(document.asked),
            Outcome::Kept => sqlx::query(
                "UPDATE files.document SET done = $3, shown = NULL, shown_file = NULL, shown_round = NULL, passages = NULL, learned = NULL,
                     screened = NULL, screened_with = NULL, attempts = 0, delays = 0, waiting = NULL, waiting_since = NULL, lease_until = NULL, revision = files.next_revision(revision),
                     changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(document.asked),
            Outcome::Dropped => return self.drop_or_release(document).await,
            Outcome::Later(waiting) => sqlx::query(
                "UPDATE files.document SET waiting = CASE WHEN asked <> $6 THEN NULL ELSE $3 END,
                     waiting_since = CASE WHEN asked <> $6 THEN NULL ELSE coalesce(waiting_since, now()) END,
                     due = CASE WHEN asked <> $6 THEN now() ELSE now() + make_interval(secs => least($5, $4 * power(2, delays))) END,
                     delays = CASE WHEN asked <> $6 THEN 0 ELSE least(delays + 1, 30) END,
                     attempts = 0, lease_until = NULL, revision = files.next_revision(revision), changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(waiting)
            .bind(self.patience.seconds(FIRST_DELAY_SECONDS))
            .bind(self.patience.seconds(LONGEST_DELAY_SECONDS))
            .bind(document.asked),
            Outcome::Released { attempt_spent } => sqlx::query(
                "UPDATE files.document SET lease_until = NULL, attempts = CASE WHEN $3 THEN attempts ELSE greatest(attempts - 1, 0) END, due = now(),
                     revision = files.next_revision(revision), changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(attempt_spent),
            Outcome::Failed(failure) => sqlx::query(
                "UPDATE files.document SET failed = CASE WHEN gone OR asked <> $4 THEN NULL ELSE $3 END, shown = NULL, shown_file = NULL,
                     shown_round = NULL, passages = NULL, learned = NULL, screened = NULL, screened_with = NULL, waiting = NULL, waiting_since = NULL, attempts = 0,
                     lease_until = NULL, revision = files.next_revision(revision), changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(failure)
            .bind(document.asked),
            Outcome::Held(verdict) => sqlx::query(
                "UPDATE files.document SET held = CASE WHEN gone OR asked <> $4 THEN NULL ELSE $3 END, shown = NULL, shown_file = NULL,
                     shown_round = NULL, passages = NULL, learned = NULL, screened = NULL, screened_with = NULL, waiting = NULL, waiting_since = NULL, attempts = 0,
                     lease_until = NULL, revision = files.next_revision(revision), changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(JsonWithoutNul(verdict))
            .bind(document.asked),
        };
        Ok(settled.execute(&self.pool).await?.rows_affected() > 0)
    }

    async fn drop_or_release(&self, document: &Document) -> Result<bool, DbError> {
        let dropped = sqlx::query(
            "WITH dropped AS (
                 DELETE FROM files.document WHERE id = $1 AND claim = $2 AND gone
                 RETURNING id, org, file, scope, name, folder, wanted, round, reading, revision
             )
             INSERT INTO files.forgotten (id, org, file, scope, name, folder, wanted, round, reading, revision)
             SELECT id, org, file, scope, name, folder, wanted, round, reading, files.next_revision(revision) FROM dropped
             ON CONFLICT (id) DO UPDATE SET org = EXCLUDED.org, file = EXCLUDED.file, scope = EXCLUDED.scope, name = EXCLUDED.name,
                 folder = EXCLUDED.folder, wanted = EXCLUDED.wanted, round = EXCLUDED.round, reading = EXCLUDED.reading,
                 revision = EXCLUDED.revision, changed = now()",
        )
        .bind(document.id)
        .bind(document.claim)
        .execute(&self.pool)
        .await?;
        if dropped.rows_affected() > 0 {
            return Ok(true);
        }
        let declared_again = sqlx::query(
            "UPDATE files.document SET shown = NULL, shown_file = NULL, shown_round = NULL, attempts = 0, lease_until = NULL
             WHERE id = $1 AND claim = $2",
        );
        Ok(declared_again.bind(document.id).bind(document.claim).execute(&self.pool).await?.rows_affected() > 0)
    }
}
