use crate::domain::{
    Admission, Admitted, Declaration, Declared, Document, DocumentId, Failure, File, FileId, Forgotten, Home, HomeUsage, NotDeclared, Org, Outcome, PageText,
    Waiting, Wanted,
};
use crate::patience::Patience;
use crate::spend::{Spending, Spent};
use crate::tell::Listener;
use crate::understanding::{PageRead, Progress};
use sqlx::postgres::{PgConnectOptions, PgConnection, PgPoolOptions, PgRow};
use sqlx::types::Json;
use sqlx::{AssertSqlSafe, Connection, FromRow, PgPool, Postgres, Row, Transaction};
use std::collections::HashMap;
use std::time::Duration;
use tracing::{error, warn};
use uuid::Uuid;

const SCHEMA: &str = "files";
const MIGRATIONS_APPLIED: &str = "files._sqlx_migrations";
const RUNTIME_GRANTS: [&str; 5] = [
    "GRANT USAGE ON SCHEMA files TO %I",
    "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA files TO %I",
    "GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA files TO %I",
    "ALTER DEFAULT PRIVILEGES IN SCHEMA files GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I",
    "ALTER DEFAULT PRIVILEGES IN SCHEMA files GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO %I",
];
const MAX_CRASHES: i16 = 3;
const FIRST_DELAY_SECONDS: f64 = 5.0;
const REFUSED_FIRST: Duration = Duration::from_secs(5);
const REFUSED_LONGEST: Duration = Duration::from_secs(900);
const LONGEST_DELAY_SECONDS: f64 = 900.0;
const TRANSIENT_CLASSES: [&str; 4] = ["08", "53", "57", "58"];
const TRANSIENT_STATES: [&str; 3] = ["40001", "40P01", "55P03"];
const ACQUIRE_WITHIN: Duration = Duration::from_secs(10);
const STATEMENT_TIMEOUT: &str = "30s";
const WAIT_FOR_A_FORM_MADE_ELSEWHERE: &str = "SET LOCAL statement_timeout = '300s'";

macro_rules! documents {
    ($prefix:literal, $suffix:literal) => {
        concat!(
            $prefix,
            " d.id, d.org, d.file, d.scope, d.name, d.folder, d.wanted, d.round, d.reading, d.gone, d.asked, d.done,
              d.shown, d.shown_file, d.shown_round, d.shown_label, d.pages, d.passages, d.learned, d.progress, d.claim, d.attempts, d.due,
              coalesce(d.lease_until > now(), false) AS active, d.waiting, d.waiting_since, d.failed, d.held, d.screened, d.screened_with, d.revision, d.changed,
              f.media, f.size, f.sha256, f.key ",
            $suffix
        )
    };
}

const FORGET_WHAT_A_READ_LEARNED: &str = "UPDATE files.document SET learned = NULL, progress = NULL, held = NULL, screened = NULL, screened_with = NULL,
     failed = NULL, waiting = NULL, waiting_since = NULL, shown_file = NULL, shown_round = NULL, lease_until = NULL, attempts = 0, due = now(),
     revision = revision + 1, changed = now()
     WHERE id = ANY($1)";
const USED: &str = "SELECT coalesce(sum(size), 0)::bigint FROM files.file WHERE org = $1 AND NOT gone";
const FORGET_DOCUMENTS: &str =
    "UPDATE files.document SET gone = true, asked = asked + 1, failed = NULL, held = NULL, waiting = NULL, waiting_since = NULL, due = now(), changed = now()";

#[derive(Debug, Clone, Copy, Default, PartialEq, sqlx::FromRow)]
pub struct Counted {
    pub queued: i64,
    pub working: i64,
    pub waiting: i64,
    pub held: i64,
    pub failed: i64,
    pub crashed: i64,
    pub oldest_queued_seconds: f64,
    pub untold_web_app: i64,
    pub untold_agent_host: i64,
    pub unbooked: i64,
}

#[derive(Debug, Clone)]
pub struct Db {
    pool: PgPool,
    patience: Patience,
}

#[derive(Debug, thiserror::Error)]
pub enum DbError {
    #[error("every database connection of this service is in use: {0}")]
    Busy(sqlx::Error),
    #[error("the database cannot be reached now: {0}")]
    Unreachable(sqlx::Error),
    #[error("the database refused or returned what this service cannot use: {0}")]
    Defect(sqlx::Error),
    #[error("database migration: {0}")]
    Migration(#[from] sqlx::migrate::MigrateError),
}

impl DbError {
    pub fn is_defect(&self) -> bool {
        matches!(self, Self::Defect(_) | Self::Migration(_))
    }
}

impl From<sqlx::Error> for DbError {
    fn from(error: sqlx::Error) -> Self {
        match &error {
            sqlx::Error::PoolTimedOut => Self::Busy(error),
            sqlx::Error::Io(_) | sqlx::Error::Tls(_) | sqlx::Error::PoolClosed | sqlx::Error::WorkerCrashed => Self::Unreachable(error),
            sqlx::Error::Database(refused) if refused.code().is_some_and(|code| transient(&code)) => Self::Unreachable(error),
            _ => Self::Defect(error),
        }
    }
}

fn transient(sql_state: &str) -> bool {
    TRANSIENT_CLASSES.iter().any(|class| sql_state.starts_with(class)) || TRANSIENT_STATES.contains(&sql_state)
}

impl Db {
    pub async fn connect(url: &str, connections: u32) -> Result<Self, DbError> {
        Self::migrate(url, None).await?;
        Self::reach(url, connections).await
    }

    pub async fn migrate(url: &str, runtime_role: Option<&str>) -> Result<(), DbError> {
        let reached: PgConnectOptions = url.parse()?;
        let mut owner = PgConnection::connect_with(&reached).await?;
        let mut migrations = sqlx::migrate!();
        migrations.create_schema(SCHEMA);
        migrations.dangerous_set_table_name(MIGRATIONS_APPLIED);
        migrations.run(&mut owner).await?;
        for grant in runtime_role.into_iter().flat_map(|role| RUNTIME_GRANTS.map(|grant| (grant, role))) {
            let granted: String = sqlx::query_scalar("SELECT format($1, $2::text)").bind(grant.0).bind(grant.1).fetch_one(&mut owner).await?;
            sqlx::query(AssertSqlSafe(granted)).execute(&mut owner).await?;
        }
        owner.close().await?;
        Ok(())
    }

    pub async fn reach(url: &str, connections: u32) -> Result<Self, DbError> {
        let reached: PgConnectOptions = url.parse()?;
        let bounded = reached.options([("statement_timeout", STATEMENT_TIMEOUT)]);
        let pool = PgPoolOptions::new().max_connections(connections).acquire_timeout(ACQUIRE_WITHIN).connect_with(bounded).await?;
        Ok(Self { pool, patience: Patience::FULL })
    }

    pub async fn reachable(&self) -> Result<(), DbError> {
        sqlx::query("SELECT 1").execute(&self.pool).await?;
        Ok(())
    }

    pub async fn counted(&self) -> Result<Counted, DbError> {
        Ok(sqlx::query_as::<_, Counted>(
            "SELECT
               count(*) FILTER (WHERE failed IS NULL AND held IS NULL AND waiting IS NULL AND done < asked AND due <= now()
                                  AND (lease_until IS NULL OR lease_until <= now())) AS queued,
               count(*) FILTER (WHERE lease_until > now()) AS working,
               count(*) FILTER (WHERE failed IS NULL AND held IS NULL AND waiting IS NOT NULL AND done < asked) AS waiting,
               count(*) FILTER (WHERE held IS NOT NULL) AS held,
               count(*) FILTER (WHERE failed IS NOT NULL) AS failed,
               count(*) FILTER (WHERE failed = 'crashed') AS crashed,
               coalesce(extract(epoch FROM now() - min(due) FILTER (
                 WHERE failed IS NULL AND held IS NULL AND waiting IS NULL AND done < asked AND due <= now()
                   AND (lease_until IS NULL OR lease_until <= now()))), 0)::float8 AS oldest_queued_seconds,
               count(*) FILTER (WHERE told < revision) + (SELECT count(*) FROM files.forgotten WHERE told < revision) AS untold_web_app,
               count(*) FILTER (WHERE told_agent < revision) + (SELECT count(*) FROM files.forgotten WHERE told_agent < revision) AS untold_agent_host,
               (SELECT count(*) FROM files.spent) AS unbooked
             FROM files.document WHERE NOT gone",
        )
        .fetch_one(&self.pool)
        .await?)
    }

    #[must_use]
    pub fn patient(self, patience: Patience) -> Self {
        Self { patience, ..self }
    }

    #[must_use]
    pub const fn patience(&self) -> Patience {
        self.patience
    }

    pub async fn probe(&self, waiting: Waiting, org: Option<&Org>) -> Result<bool, DbError> {
        let probed = sqlx::query(
            "UPDATE files.document SET due = now(), changed = now()
             WHERE id = (SELECT id FROM files.document
                         WHERE waiting = $1 AND ($2::text IS NULL OR org = $2) AND done < asked AND failed IS NULL AND held IS NULL
                           AND due > now() AND (lease_until IS NULL OR lease_until <= now())
                         ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED)",
        )
        .bind(waiting)
        .bind(org)
        .execute(&self.pool)
        .await?;
        Ok(probed.rows_affected() > 0)
    }

    pub async fn woken(&self, waiting: Waiting, org: Option<&Org>) -> Result<u64, DbError> {
        let woken = sqlx::query(
            "UPDATE files.document SET due = now(), delays = 0, changed = now()
             WHERE id IN (SELECT id FROM files.document
                          WHERE waiting = $1 AND ($2::text IS NULL OR org = $2) AND done < asked AND failed IS NULL AND held IS NULL AND due > now()
                          ORDER BY id FOR UPDATE SKIP LOCKED)",
        )
        .bind(waiting)
        .bind(org)
        .execute(&self.pool)
        .await?;
        Ok(woken.rows_affected())
    }

    pub async fn admit(&self, new: &Admission) -> Result<Admitted, DbError> {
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
        .bind(&new.media)
        .bind(new.size)
        .bind(&new.sha256)
        .bind(&new.key)
        .fetch_optional(&mut *change)
        .await?;
        change.commit().await?;
        Ok(admitted.map_or(Admitted::IdTaken, Admitted::New))
    }

    pub async fn used(&self, org: &Org) -> Result<i64, DbError> {
        Ok(sqlx::query_scalar(USED).bind(org).fetch_one(&self.pool).await?)
    }

    pub async fn file(&self, org: &Org, id: FileId) -> Result<Option<File>, DbError> {
        let found = sqlx::query_as::<_, File>("SELECT * FROM files.file WHERE id = $1 AND org = $2 AND NOT gone");
        Ok(found.bind(id).bind(org).fetch_optional(&self.pool).await?)
    }

    pub async fn file_id_taken(&self, id: FileId) -> Result<bool, DbError> {
        Ok(sqlx::query_scalar("SELECT EXISTS (SELECT FROM files.file WHERE id = $1)").bind(id).fetch_one(&self.pool).await?)
    }

    pub async fn forget_file(&self, org: &Org, id: FileId) -> Result<bool, DbError> {
        let mut change = self.pool.begin().await?;
        let forgotten =
            sqlx::query("UPDATE files.file SET gone = true WHERE id = $1 AND org = $2 AND NOT gone").bind(id).bind(org).execute(&mut *change).await?;
        sqlx::query(AssertSqlSafe(format!("{FORGET_DOCUMENTS} WHERE file = $1 AND org = $2 AND NOT gone"))).bind(id).bind(org).execute(&mut *change).await?;
        change.commit().await?;
        Ok(forgotten.rows_affected() > 0)
    }

    pub async fn forget_home(&self, org: &Org, home: &Home) -> Result<u64, DbError> {
        let mut change = self.pool.begin().await?;
        let of_home = "WHERE NOT gone AND file IN (SELECT id FROM files.file WHERE org = $1 AND home = $2)";
        let forgotten =
            sqlx::query("UPDATE files.file SET gone = true WHERE org = $1 AND home = $2 AND NOT gone").bind(org).bind(home).execute(&mut *change).await?;
        sqlx::query(AssertSqlSafe(format!("{FORGET_DOCUMENTS} {of_home}"))).bind(org).bind(home).execute(&mut *change).await?;
        change.commit().await?;
        Ok(forgotten.rows_affected())
    }

    pub async fn usage(&self, org: &Org) -> Result<Vec<HomeUsage>, DbError> {
        let usage = sqlx::query_as::<_, HomeUsage>(
            "SELECT home, count(*) AS files, coalesce(sum(size), 0)::bigint AS bytes FROM files.file
             WHERE org = $1 AND NOT gone GROUP BY home ORDER BY home",
        );
        Ok(usage.bind(org).fetch_all(&self.pool).await?)
    }

    pub async fn forgotten_files(&self, most: i64) -> Result<Vec<(FileId, String)>, DbError> {
        let forgotten = sqlx::query_as::<_, (FileId, String)>(
            "SELECT f.id, f.key FROM files.file f
             WHERE f.gone AND NOT EXISTS (SELECT FROM files.document d WHERE d.file = f.id) LIMIT $1",
        );
        Ok(forgotten.bind(most).fetch_all(&self.pool).await?)
    }

    pub async fn erase(&self, id: FileId) -> Result<(), DbError> {
        let erased = "DELETE FROM files.file f WHERE f.id = $1 AND f.gone AND NOT EXISTS (SELECT FROM files.document d WHERE d.file = f.id)";
        sqlx::query(erased).bind(id).execute(&self.pool).await?;
        Ok(())
    }

    pub async fn files(&self, org: &Org, ids: &[FileId]) -> Result<Vec<File>, DbError> {
        let found = sqlx::query_as::<_, File>("SELECT * FROM files.file WHERE id = ANY($1) AND org = $2 AND NOT gone");
        Ok(found.bind(ids).bind(org).fetch_all(&self.pool).await?)
    }

    pub async fn still_stored(&self, id: FileId) -> Result<bool, DbError> {
        Ok(sqlx::query_scalar("SELECT EXISTS (SELECT FROM files.file WHERE id = $1 AND NOT gone)").bind(id).fetch_one(&self.pool).await?)
    }

    pub async fn name_of(&self, id: FileId) -> Result<Option<String>, DbError> {
        let named = sqlx::query_scalar("SELECT name FROM files.document WHERE file = $1 AND NOT gone ORDER BY created, id LIMIT 1");
        Ok(named.bind(id).fetch_optional(&self.pool).await?)
    }

    pub async fn making_a_form_of(&self, id: FileId) -> Result<Transaction<'static, Postgres>, DbError> {
        let mut alone = self.pool.begin().await?;
        sqlx::query(WAIT_FOR_A_FORM_MADE_ELSEWHERE).execute(&mut *alone).await?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('form:' || $1::text, 0))").bind(id).execute(&mut *alone).await?;
        Ok(alone)
    }

    pub async fn spend(&self, org: &Org, document: DocumentId, spending: &Spending) -> Result<(), DbError> {
        sqlx::query(
            "INSERT INTO files.spent (org, document, role, requested, model, generation, input_tokens, cached_tokens, output_tokens, cost_usd, own_key)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
        )
        .bind(org)
        .bind(document)
        .bind(spending.role)
        .bind(&spending.requested)
        .bind(&spending.model)
        .bind(&spending.generation)
        .bind(spending.input_tokens)
        .bind(spending.cached_tokens)
        .bind(spending.output_tokens)
        .bind(spending.cost_usd)
        .bind(spending.own_key)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn unbooked(&self, most: i64) -> Result<(Booking, Vec<Spent>), DbError> {
        let mut change = self.pool.begin().await?;
        let unbooked = sqlx::query_as::<_, Spent>("SELECT * FROM files.spent ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED");
        let spent = unbooked.bind(most).fetch_all(&mut *change).await?;
        Ok((Booking(change), spent))
    }

    pub async fn keep_pages(&self, file: FileId, pages: &[PageText]) -> Result<(), DbError> {
        let numbers: Vec<i32> = pages.iter().map(|page| page.number).collect();
        let widths: Vec<f32> = pages.iter().map(|page| page.width).collect();
        let heights: Vec<f32> = pages.iter().map(|page| page.height).collect();
        let texts: Vec<&str> = pages.iter().map(|page| page.text.as_str()).collect();
        let reads: Vec<Option<Json<&PageRead>>> = pages.iter().map(|page| page.read.as_ref().map(|read| Json(&read.0))).collect();
        let mut change = self.pool.begin().await?;
        sqlx::query("DELETE FROM files.page WHERE file = $1").bind(file).execute(&mut *change).await?;
        sqlx::query(
            "INSERT INTO files.page (file, number, width, height, text, read)
             SELECT $1, * FROM unnest($2::integer[], $3::real[], $4::real[], $5::text[], $6::jsonb[])",
        )
        .bind(file)
        .bind(numbers)
        .bind(widths)
        .bind(heights)
        .bind(texts)
        .bind(reads)
        .execute(&mut *change)
        .await?;
        sqlx::query("UPDATE files.file SET pages = $2 WHERE id = $1").bind(file).bind(pages.len() as i32).execute(&mut *change).await?;
        Ok(change.commit().await?)
    }

    pub async fn keep_page(&self, file: FileId, page: &PageText) -> Result<(), DbError> {
        sqlx::query(
            "INSERT INTO files.page (file, number, width, height, text, read) VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (file, number) DO UPDATE SET width = EXCLUDED.width, height = EXCLUDED.height, text = EXCLUDED.text, read = EXCLUDED.read",
        )
        .bind(file)
        .bind(page.number)
        .bind(page.width)
        .bind(page.height)
        .bind(&page.text)
        .bind(page.read.as_ref().map(|read| Json(&read.0)))
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn forget_pages(&self, file: FileId) -> Result<(), DbError> {
        sqlx::query("DELETE FROM files.page WHERE file = $1").bind(file).execute(&self.pool).await?;
        Ok(())
    }

    pub async fn pages_read(&self, file: FileId) -> Result<Vec<PageRead>, DbError> {
        let read = sqlx::query_scalar::<_, Json<PageRead>>("SELECT read FROM files.page WHERE file = $1 AND read IS NOT NULL ORDER BY number");
        Ok(read.bind(file).fetch_all(&self.pool).await?.into_iter().map(|read| read.0).collect())
    }

    pub async fn topics(&self, org: &Org, most: i64) -> Result<Vec<String>, DbError> {
        let known = sqlx::query_scalar::<_, String>(
            "SELECT DISTINCT topic FROM files.document d, jsonb_array_elements_text(d.learned #> '{document,facts,topics}') AS topic
             WHERE d.org = $1 AND NOT d.gone ORDER BY topic LIMIT $2",
        );
        Ok(known.bind(org).bind(most).fetch_all(&self.pool).await?)
    }

    pub async fn page(&self, org: &Org, id: FileId, number: i32) -> Result<Option<PageText>, DbError> {
        let page = sqlx::query_as::<_, PageText>(
            "SELECT p.number, p.width, p.height, p.text, p.read FROM files.page p JOIN files.file f ON f.id = p.file
             WHERE f.id = $1 AND f.org = $2 AND NOT f.gone AND p.number = $3",
        )
        .bind(id)
        .bind(org)
        .bind(number)
        .fetch_optional(&self.pool)
        .await?;
        Ok(page)
    }

    pub async fn pages(&self, id: FileId, from: i32, limit: i32) -> Result<Vec<PageText>, DbError> {
        let pages =
            sqlx::query_as::<_, PageText>("SELECT number, width, height, text, read FROM files.page WHERE file = $1 AND number >= $2 ORDER BY number LIMIT $3")
                .bind(id)
                .bind(from)
                .bind(limit)
                .fetch_all(&self.pool)
                .await?;
        Ok(pages)
    }

    pub async fn declare(&self, new: &Declaration) -> Result<Declared, DbError> {
        Ok(match self.declare_all(&new.org, std::slice::from_ref(new)).await? {
            Ok(mut documents) => documents.pop().map_or(Declared::IdTaken, |document| Declared::Known(Box::new(document))),
            Err(NotDeclared::NoSuchFile) => Declared::NoSuchFile,
            Err(NotDeclared::IdTaken) => Declared::IdTaken,
        })
    }

    pub async fn declare_all(&self, org: &Org, all: &[Declaration]) -> Result<Result<Vec<Document>, NotDeclared>, DbError> {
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
        .bind(all.iter().map(|new| new.reading.priority == crate::api::Priority::Bulk).collect::<Vec<_>>())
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

    pub async fn document(&self, org: &Org, id: DocumentId) -> Result<Option<Document>, DbError> {
        let found = sqlx::query_as::<_, Document>(documents!(
            "SELECT",
            "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = $1 AND d.org = $2 AND NOT d.gone"
        ));
        Ok(found.bind(id).bind(org).fetch_optional(&self.pool).await?)
    }

    pub async fn documents(&self, org: &Org, ids: &[DocumentId]) -> Result<Vec<Document>, DbError> {
        let found =
            sqlx::query(documents!("SELECT", "FROM files.document d JOIN files.file f ON f.id = d.file WHERE d.id = ANY($1) AND d.org = $2 AND NOT d.gone"));
        Ok(readable(found.bind(ids).bind(org).fetch_all(&self.pool).await?))
    }

    pub async fn forget_document(&self, org: &Org, id: DocumentId) -> Result<bool, DbError> {
        let forgotten =
            sqlx::query(AssertSqlSafe(format!("{FORGET_DOCUMENTS} WHERE id = $1 AND org = $2 AND NOT gone"))).bind(id).bind(org).execute(&self.pool).await?;
        Ok(forgotten.rows_affected() > 0)
    }

    pub async fn claim(&self, most: i64, lease: Duration) -> Result<Vec<Document>, DbError> {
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
             SET lease_until = now() + make_interval(secs => $2), claim = d.claim + 1, attempts = d.attempts + 1, revision = d.revision + 1, progress = NULL
             FROM mine WHERE d.id = mine.id
             RETURNING d.id, d.claim",
        )
        .bind(most)
        .bind(lease.as_secs_f64())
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
            "UPDATE files.document SET failed = $3, attempts = 0, waiting = NULL, waiting_since = NULL, lease_until = NULL, revision = revision + 1, changed = now()
             WHERE id = $1 AND claim = $2",
        )
        .bind(id)
        .bind(claim)
        .bind(Failure::Crashed)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn showing(&self, document: &Document) -> Result<(), DbError> {
        let marked = sqlx::query(
            "UPDATE files.document SET shown = $3, shown_file = NULL, shown_round = NULL
             WHERE id = $1 AND claim = $2 AND (shown IS DISTINCT FROM $3 OR shown_file IS DISTINCT FROM $4)",
        );
        marked.bind(document.id).bind(document.claim).bind(&document.scope).bind(document.file).execute(&self.pool).await?;
        Ok(())
    }

    pub async fn shown_so_far(&self, document: &Document, pages: i32, passages: i32) -> Result<bool, DbError> {
        let shown = sqlx::query(
            "UPDATE files.document SET shown = $3, shown_file = $4, shown_round = $5, pages = $6, passages = $7, learned = NULL,
                 revision = revision + 1, changed = now()
             WHERE id = $1 AND claim = $2",
        );
        let shown = shown.bind(document.id).bind(document.claim).bind(&document.scope).bind(document.file).bind(document.round).bind(pages).bind(passages);
        Ok(shown.execute(&self.pool).await?.rows_affected() > 0)
    }

    pub async fn progressed(&self, document: &Document, passages: Option<i32>, progress: &Progress) -> Result<bool, DbError> {
        let progressed = sqlx::query(
            "UPDATE files.document SET progress = $3, passages = coalesce($4, passages), revision = revision + 1, changed = now()
             WHERE id = $1 AND claim = $2",
        );
        let progressed = progressed.bind(document.id).bind(document.claim).bind(Json(progress)).bind(passages);
        Ok(progressed.execute(&self.pool).await?.rows_affected() > 0)
    }

    pub fn crashed_too_often(document: &Document) -> bool {
        document.attempts > MAX_CRASHES
    }

    pub async fn extend(&self, document: &Document, lease: Duration) -> Result<bool, DbError> {
        let held = sqlx::query("UPDATE files.document SET lease_until = now() + make_interval(secs => $3) WHERE id = $1 AND claim = $2")
            .bind(document.id)
            .bind(document.claim)
            .bind(lease.as_secs_f64())
            .execute(&self.pool)
            .await?;
        Ok(held.rows_affected() > 0)
    }

    pub async fn settle(&self, document: &Document, outcome: &Outcome) -> Result<bool, DbError> {
        let settled = match outcome {
            Outcome::Searchable { pages, passages, screened, learned } => sqlx::query(
                "UPDATE files.document SET done = $3, shown = $4, shown_file = $5, shown_round = $6, pages = $7, passages = $8, learned = $9,
                     screened = $10, screened_with = $11, shown_label = $12, attempts = 0, delays = 0, waiting = NULL, waiting_since = NULL, lease_until = NULL, revision = revision + 1,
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
            .bind(Json(learned))
            .bind(screened)
            .bind(Json(&document.reading.0.screening))
            .bind(document.label()),
            Outcome::Placed => sqlx::query(
                "UPDATE files.document SET done = $3, attempts = 0, delays = 0, waiting = NULL, waiting_since = NULL, lease_until = NULL,
                     revision = revision + 1, changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(document.asked),
            Outcome::Kept => sqlx::query(
                "UPDATE files.document SET done = $3, shown = NULL, shown_file = NULL, shown_round = NULL, passages = NULL, learned = NULL,
                     screened = NULL, screened_with = NULL, attempts = 0, delays = 0, waiting = NULL, waiting_since = NULL, lease_until = NULL, revision = revision + 1,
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
                     attempts = 0, lease_until = NULL, revision = revision + 1, changed = now()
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
                     revision = revision + 1, changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(attempt_spent),
            Outcome::Failed(failure) => sqlx::query(
                "UPDATE files.document SET failed = CASE WHEN gone OR asked <> $4 THEN NULL ELSE $3 END, shown = NULL, shown_file = NULL,
                     shown_round = NULL, passages = NULL, learned = NULL, screened = NULL, screened_with = NULL, waiting = NULL, waiting_since = NULL, attempts = 0,
                     lease_until = NULL, revision = revision + 1, changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(failure)
            .bind(document.asked),
            Outcome::Held(verdict) => sqlx::query(
                "UPDATE files.document SET held = CASE WHEN gone OR asked <> $4 THEN NULL ELSE $3 END, shown = NULL, shown_file = NULL,
                     shown_round = NULL, passages = NULL, learned = NULL, screened = NULL, screened_with = NULL, waiting = NULL, waiting_since = NULL, attempts = 0,
                     lease_until = NULL, revision = revision + 1, changed = now()
                 WHERE id = $1 AND claim = $2",
            )
            .bind(document.id)
            .bind(document.claim)
            .bind(Json(verdict))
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
             SELECT id, org, file, scope, name, folder, wanted, round, reading, revision + 1 FROM dropped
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

    pub async fn untold(&self, listener: Listener, most: i64) -> Result<Vec<Document>, DbError> {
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

    pub async fn forgotten(&self, listener: Listener, most: i64) -> Result<Vec<Forgotten>, DbError> {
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

    pub async fn told(&self, listener: Listener, told: &[(DocumentId, i64)]) -> Result<(), DbError> {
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

    pub async fn refused(&self, listener: Listener, refused: &[DocumentId]) -> Result<Vec<(DocumentId, i32)>, DbError> {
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

#[derive(Debug)]
pub struct Booking(Transaction<'static, Postgres>);

impl Booking {
    pub async fn booked(&mut self, ids: &[i64]) -> Result<(), DbError> {
        sqlx::query("DELETE FROM files.spent WHERE id = ANY($1)").bind(ids).execute(&mut *self.0).await?;
        Ok(())
    }

    pub async fn done(self) -> Result<(), DbError> {
        Ok(self.0.commit().await?)
    }
}

fn decoded(rows: Vec<PgRow>) -> Vec<(DocumentId, Result<Document, sqlx::Error>)> {
    rows.into_iter().filter_map(|row| Some((row.try_get("id").ok()?, Document::from_row(&row)))).collect()
}

fn readable(rows: Vec<PgRow>) -> Vec<Document> {
    let read = decoded(rows).into_iter().map(|(id, read)| read.inspect_err(|error| error!(document = %id.0, %error, "a document cannot be read from its row")));
    read.filter_map(Result::ok).collect()
}
