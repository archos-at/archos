use crate::config::Patience;
use crate::domain::{Cut, Document, DocumentId};
use sqlx::postgres::{PgConnectOptions, PgConnection, PgPoolOptions, PgRow};
use sqlx::{AssertSqlSafe, Connection, FromRow, PgPool, Row};
use std::time::Duration;
use tracing::error;

const SCHEMA: &str = "files";
const MIGRATIONS_APPLIED: &str = "files._sqlx_migrations";
const RUNTIME_GRANTS: [&str; 5] = [
    "GRANT USAGE ON SCHEMA files TO %I",
    "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA files TO %I",
    "GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA files TO %I",
    "ALTER DEFAULT PRIVILEGES IN SCHEMA files GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I",
    "ALTER DEFAULT PRIVILEGES IN SCHEMA files GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO %I",
];
const TRANSIENT_CLASSES: [&str; 4] = ["08", "53", "57", "58"];
const TRANSIENT_STATES: [&str; 3] = ["40001", "40P01", "55P03"];
const ACQUIRE_WITHIN: Duration = Duration::from_secs(10);
const STATEMENT_TIMEOUT: &str = "30s";

macro_rules! documents {
    ($prefix:literal, $suffix:literal) => {
        concat!(
            $prefix,
            " d.id, d.org, d.file, d.scope, d.name, d.folder, d.wanted, d.round, d.reading, d.gone, d.asked, d.done,
              d.shown, d.shown_file, d.shown_round, d.shown_label, d.shown_cut, d.pages, d.passages, d.learned, d.progress, d.claim, d.attempts, d.due,
              coalesce(d.lease_until > now(), false) AS active, d.waiting, d.waiting_since, d.failed, d.held, d.screened, d.screened_with, d.revision, d.changed,
              f.media, f.size, f.sha256, f.key ",
            $suffix
        )
    };
}

macro_rules! holds_an_older_cut {
    () => {
        "NOT gone AND wanted = 'searchable' AND shown IS NOT NULL AND coalesce(shown_cut, 0) < $1"
    };
}

macro_rules! cut_by_an_older_version {
    () => {
        concat!(holds_an_older_cut!(), " AND failed IS NULL AND held IS NULL AND done >= asked AND shown = scope AND shown_file = file AND shown_round = round")
    };
}

const FORGET_WHAT_A_READ_LEARNED: &str = "UPDATE files.document SET learned = NULL, progress = NULL, held = NULL, screened = NULL, screened_with = NULL,
     failed = NULL, waiting = NULL, waiting_since = NULL, shown_file = NULL, shown_round = NULL, lease_until = NULL, attempts = 0, due = now(),
     revision = files.next_revision(revision), changed = now()
     WHERE id = ANY($1)";
const FORGET_DOCUMENTS: &str =
    "UPDATE files.document SET gone = true, asked = asked + 1, failed = NULL, held = NULL, waiting = NULL, waiting_since = NULL, due = now(), changed = now()";

#[derive(Debug, Clone, Copy, Default, PartialEq, sqlx::FromRow)]
pub(crate) struct Counted {
    pub(crate) queued: i64,
    pub(crate) working: i64,
    pub(crate) waiting: i64,
    pub(crate) held: i64,
    pub(crate) failed: i64,
    pub(crate) crashed: i64,
    pub(crate) oldest_queued_seconds: f64,
    pub(crate) untold_web_app: i64,
    pub(crate) untold_agent_host: i64,
    pub(crate) unbooked: i64,
    pub(crate) outdated_cut_pending: i64,
    pub(crate) outdated_cut_skipped: i64,
    pub(crate) outdated_cut_unswept: i64,
}

#[derive(Debug, Clone)]
pub(crate) struct Db {
    pool: PgPool,
    patience: Patience,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum DbError {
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
    pub(crate) fn is_defect(&self) -> bool {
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

#[cfg(test)]
mod against_stores;
mod changes;
mod claims;
mod documents;
mod files;
mod pages;
mod recut;
mod spent;
mod without_nul;

pub(crate) use recut::{MOST_RECUT_ATTEMPTS, NotRecut, Recut};
use without_nul::{JsonWithoutNul, TextWithoutNul};

impl Db {
    pub(crate) async fn connect(url: &str, connections: u32) -> Result<Self, DbError> {
        Self::migrate(url, None).await?;
        Self::reach(url, connections).await
    }

    pub(crate) async fn migrate(url: &str, runtime_role: Option<&str>) -> Result<(), DbError> {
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

    pub(crate) async fn reach(url: &str, connections: u32) -> Result<Self, DbError> {
        let reached: PgConnectOptions = url.parse()?;
        let bounded = reached.options([("statement_timeout", STATEMENT_TIMEOUT)]);
        let pool = PgPoolOptions::new().max_connections(connections).acquire_timeout(ACQUIRE_WITHIN).connect_with(bounded).await?;
        Ok(Self { pool, patience: Patience::FULL })
    }

    pub(crate) async fn reachable(&self) -> Result<(), DbError> {
        sqlx::query("SELECT 1").execute(&self.pool).await?;
        Ok(())
    }

    pub(crate) async fn counted(&self) -> Result<Counted, DbError> {
        Ok(sqlx::query_as::<_, Counted>(concat!(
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
               (SELECT count(*) FROM files.spent) AS unbooked,
               count(*) FILTER (WHERE ",
            cut_by_an_older_version!(),
            " AND coalesce(recut_skipped, 0) < $1) AS outdated_cut_pending,
               count(*) FILTER (WHERE ",
            cut_by_an_older_version!(),
            " AND recut_skipped >= $1) AS outdated_cut_skipped,
               count(*) FILTER (WHERE ",
            holds_an_older_cut!(),
            " AND NOT coalesce(",
            cut_by_an_older_version!(),
            ", false)) AS outdated_cut_unswept
             FROM files.document WHERE NOT gone"
        ))
        .bind(Cut::current())
        .fetch_one(&self.pool)
        .await?)
    }

    #[must_use]
    pub(crate) fn patient(self, patience: Patience) -> Self {
        Self { patience, ..self }
    }

    #[must_use]
    pub(crate) const fn patience(&self) -> Patience {
        self.patience
    }
}

fn decoded(rows: Vec<PgRow>) -> Vec<(DocumentId, Result<Document, sqlx::Error>)> {
    rows.into_iter().filter_map(|row| Some((row.try_get("id").ok()?, Document::from_row(&row)))).collect()
}

fn readable(rows: Vec<PgRow>) -> Vec<Document> {
    let read = decoded(rows).into_iter().map(|(id, read)| read.inspect_err(|error| error!(document = %id.0, %error, "a document cannot be read from its row")));
    read.filter_map(Result::ok).collect()
}
