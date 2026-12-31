use super::{Db, MOST_RECUT_ATTEMPTS, NotRecut, Recut};
use crate::api::wire::{Priority, Reading, Screened, Screening};
use crate::domain::{
    Admission, Admitted, Claims, Cut, Declaration, Digest, Document, DocumentId, FileId, Home, NotDeclared, Org, Outcome, PageText, Scope, Waiting, Wanted,
};
use crate::outside::changes::Listener;
use crate::outside::guard::spend::Spending;
use crate::outside::index::Facts;
use crate::read::references::{Reference, ReferenceKind};
use crate::read::understanding::title_block::TitleBlock;
use crate::read::understanding::{Coverage, Learned, PageRead, SheetFacts, Versions};
use sqlx::types::Json;
use sqlx::{AssertSqlSafe, PgPool};
use std::collections::HashSet;
use std::time::Duration;
use uuid::Uuid;

type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

const LEASE: Duration = Duration::from_secs(30);

fn setting(name: &str) -> Fallible<String> {
    std::env::var(name).map_err(|_| format!("{name} is not set: task files:stores:up starts the test stores and task files:test:index sets the names").into())
}

fn admission(org: &str, limit: Option<i64>) -> Fallible<Admission> {
    let id = FileId(Uuid::new_v4());
    Ok(Admission {
        id,
        org: Org::parse(org)?,
        home: Home::parse("project:one")?,
        media: "application/pdf".to_owned(),
        size: 4,
        sha256: Digest(vec![0; 32]),
        key: format!("{org}/{}", id.0),
        limit,
    })
}

struct World {
    db: Db,
    pool: PgPool,
}

impl World {
    async fn open() -> Fallible<Self> {
        let control_url = setting("FILES_FLOW_DATABASE_URL")?;
        let (server, _) = control_url.rsplit_once('/').ok_or("FILES_FLOW_DATABASE_URL names no database")?;
        let run = Uuid::new_v4().simple().to_string();
        let control = PgPool::connect(&control_url).await?;
        sqlx::query(AssertSqlSafe(format!("CREATE DATABASE db_{run}"))).execute(&control).await?;
        control.close().await;
        let url = format!("{server}/db_{run}");
        Ok(Self { db: Db::connect(&url, 4).await?, pool: PgPool::connect(&url).await? })
    }

    async fn with_a_plan() -> Fallible<(Self, FileId, DocumentId)> {
        let world = Self::open().await?;
        let (file, document) = (world.stored("org_owner").await?, DocumentId(Uuid::new_v4()));
        world.declared("org_owner", document, file, "Plan.pdf").await?;
        Ok((world, file, document))
    }

    async fn stored(&self, org: &str) -> Fallible<FileId> {
        let admission = admission(org, None)?;
        match self.db.admit(&admission).await? {
            Admitted::New(_) => Ok(admission.id),
            other => Err(format!("the file was not admitted: {other:?}").into()),
        }
    }

    async fn declared(&self, org: &str, id: DocumentId, file: FileId, name: &str) -> Fallible<Document> {
        self.declared_at(Priority::Normal, org, id, file, name).await
    }

    async fn declared_at(&self, priority: Priority, org: &str, id: DocumentId, file: FileId, name: &str) -> Fallible<Document> {
        let declaration = Declaration {
            id,
            file,
            scope: Scope::parse("proj_one")?,
            name: name.to_owned(),
            folder: String::new(),
            wanted: Wanted::Searchable,
            round: 0,
            reading: Reading { priority, facts: Default::default(), screening: Screening::Off },
        };
        match self.db.declare_all(&Org::parse(org)?, std::slice::from_ref(&declaration)).await? {
            Ok(mut documents) => Ok(documents.pop().ok_or("the document was not declared: its id is taken")?),
            Err(refused) => Err(format!("the document was not declared: {refused:?}").into()),
        }
    }

    async fn claimed(&self, id: DocumentId) -> Fallible<Document> {
        let claimed = self.db.claim(100, LEASE, Claims::All).await?;
        Ok(claimed.into_iter().find(|document| document.id == id).ok_or("the document was not claimed")?)
    }

    async fn seen(&self, org: &str, id: DocumentId) -> Fallible<Document> {
        Ok(self.db.document(&Org::parse(org)?, id).await?.ok_or("the document is not known")?)
    }

    async fn read(&self, name: &str) -> Fallible<DocumentId> {
        let (file, id) = (self.stored("org_owner").await?, DocumentId(Uuid::new_v4()));
        self.declared("org_owner", id, file, name).await?;
        let claimed = self.claimed(id).await?;
        let read = Outcome::Searchable { pages: 2, passages: 3, screened: Screened::Clean, learned: learned() };
        assert!(self.db.settle(&claimed, &read).await?, "the read of {name} settles");
        Ok(id)
    }

    async fn cut_before(&self, id: DocumentId) -> Fallible<()> {
        sqlx::query("UPDATE files.document SET shown_cut = $2 WHERE id = $1").bind(id.0).bind(Cut::current().0 - 1).execute(&self.pool).await?;
        Ok(())
    }

    async fn outdated(&self, most: i64) -> Fallible<Vec<Document>> {
        Ok(self.db.lease_outdated_cuts(most, LEASE, &[]).await?)
    }

    async fn lapse(&self, id: DocumentId) -> Fallible<()> {
        sqlx::query("UPDATE files.document SET lease_until = now() - interval '1 second' WHERE id = $1").bind(id.0).execute(&self.pool).await?;
        Ok(())
    }

    async fn skipped_why(&self, id: DocumentId) -> Fallible<Option<NotRecut>> {
        Ok(sqlx::query_scalar("SELECT recut_skipped_why FROM files.document WHERE id = $1").bind(id.0).fetch_one(&self.pool).await?)
    }
}

fn learned() -> Box<Learned> {
    Box::new(Learned { coverage: Coverage::default(), sheet: None, document: None, permit: None, references: Vec::new(), capture: None })
}

fn ids(documents: &[Document]) -> Vec<DocumentId> {
    documents.iter().map(|document| document.id).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_forgetting_a_file_under_another_office_drops_none_of_its_documents() -> Fallible<()> {
    let (world, file, document) = World::with_a_plan().await?;

    let forgotten = world.db.forget_file(&Org::parse("org_stranger")?, file).await?;

    assert!(!forgotten, "another office's file is not known to the stranger");
    let kept = world.seen("org_owner", document).await?;
    assert!(!kept.gone, "the owner's document is still there");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_document_declared_again_after_its_forgotten_life_was_told_outranks_every_revision_of_that_life() -> Fallible<()> {
    let world = World::open().await?;
    let org = Org::parse("org_owner")?;
    let model = world.read("Modell.ifc").await?;
    assert!(world.db.forget_file(&org, world.seen("org_owner", model).await?.file).await?);
    let gone = world.claimed(model).await?;
    assert!(world.db.settle(&gone, &Outcome::Dropped).await?, "the forgotten document is dropped");
    let forgotten = world.db.forgotten(Listener::WebApp, 100).await?;
    let last = forgotten.iter().find(|tombstone| tombstone.id == model).ok_or("the dropped document is told as forgotten")?.revision;
    for listener in [Listener::WebApp, Listener::AgentHost] {
        world.db.told(listener, &[(model, last)]).await?;
    }
    assert!(world.db.forgotten(Listener::WebApp, 100).await?.iter().all(|tombstone| tombstone.id != model), "both listeners heard it");

    let digest = world.stored("org_owner").await?;
    let again = world.declared("org_owner", model, digest, "Modell.ifc").await?;

    assert!(again.revision > last, "the new life starts at {} although the listeners hold {last}", again.revision);
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_document_refused_for_weeks_still_waits_no_longer_than_the_longest_wait() -> Fallible<()> {
    let (world, _, document) = World::with_a_plan().await?;
    world.db.refused(Listener::WebApp, &[document]).await?;
    sqlx::query("UPDATE files.refused SET refusals = 1022 WHERE id = $1").bind(document.0).execute(&world.pool).await?;

    assert_eq!(world.db.refused(Listener::WebApp, &[document]).await?, [(document, 1023)]);

    let waits: bool =
        sqlx::query_scalar("SELECT tell_after BETWEEN now() + interval '14 minutes' AND now() + interval '15 minutes' FROM files.refused WHERE id = $1")
            .bind(document.0)
            .fetch_one(&world.pool)
            .await?;
    assert!(waits, "the document is told again after the longest wait");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_document_a_replica_of_the_last_release_moved_past_the_revision_sequence_still_moves_forward() -> Fallible<()> {
    let (world, _, document) = World::with_a_plan().await?;
    let ahead: i64 = sqlx::query_scalar("UPDATE files.document SET revision = nextval('files.revision') + 1000 WHERE id = $1 RETURNING revision")
        .bind(document.0)
        .fetch_one(&world.pool)
        .await?;

    world.claimed(document).await?;

    let claimed: i64 = sqlx::query_scalar("SELECT revision FROM files.document WHERE id = $1").bind(document.0).fetch_one(&world.pool).await?;
    assert!(claimed > ahead, "the claim set revision {claimed}, below the {ahead} a replica of the last release wrote");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_declaration_made_during_a_read_that_waits_is_worked_on_at_once() -> Fallible<()> {
    let (world, file, document) = World::with_a_plan().await?;
    let claimed = world.claimed(document).await?;
    world.declared("org_owner", document, file, "Plan umbenannt.pdf").await?;

    assert!(world.db.settle(&claimed, &Outcome::Later(Waiting::ProviderBusy)).await?);

    let after: (bool, Option<String>) =
        sqlx::query_as("SELECT due <= now(), waiting FROM files.document WHERE id = $1").bind(document.0).fetch_one(&world.pool).await?;
    assert_eq!(after, (true, None), "the new declaration is due now and is not shown as waiting");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_released_read_is_due_again_and_counts_no_attempt() -> Fallible<()> {
    let (world, _, document) = World::with_a_plan().await?;
    let claimed = world.claimed(document).await?;

    assert!(world.db.settle(&claimed, &Outcome::Released { attempt_spent: false }).await?);

    let after: (Option<bool>, i16, bool, i64) =
        sqlx::query_as("SELECT lease_until IS NULL, attempts, due <= now(), revision FROM files.document WHERE id = $1")
            .bind(document.0)
            .fetch_one(&world.pool)
            .await?;
    assert_eq!((after.0, after.1, after.2), (Some(true), 0, true), "no lease is held, no attempt is counted, and the document is due");
    assert!(after.3 > claimed.revision, "the listener hears that the read was given back");
    let again = world.claimed(document).await?;
    assert_eq!(again.attempts, 1, "the next claim is a first attempt");

    assert!(world.db.settle(&again, &Outcome::Released { attempt_spent: true }).await?);
    let third = world.claimed(document).await?;
    assert_eq!(third.attempts, 2, "a read given back after it ran longer than its lease counts as an attempt");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_platform_outage_is_tried_and_ended_without_the_offices_that_wait_on_their_own_key() -> Fallible<()> {
    let world = World::open().await?;
    let mut waiting = Vec::new();
    for org in ["org_own_key", "org_platform"] {
        let (file, document) = (world.stored(org).await?, DocumentId(Uuid::new_v4()));
        world.declared(org, document, file, "Plan.pdf").await?;
        let claimed = world.claimed(document).await?;
        world.db.settle(&claimed, &Outcome::Later(Waiting::ProviderBusy)).await?;
        sqlx::query("UPDATE files.document SET due = now() + make_interval(mins => $2) WHERE id = $1")
            .bind(document.0)
            .bind(5 + 5 * i32::try_from(waiting.len())?)
            .execute(&world.pool)
            .await?;
        waiting.push(document);
    }
    let due = async |document: &DocumentId| -> Fallible<bool> {
        Ok(sqlx::query_scalar("SELECT due <= now() FROM files.document WHERE id = $1").bind(document.0).fetch_one(&world.pool).await?)
    };
    let [own, platform] = waiting.as_slice() else { return Err("two documents wait".into()) };
    let own_key = Org::parse("org_own_key")?;

    assert!(world.db.probe(Waiting::ProviderBusy, None, std::slice::from_ref(&own_key)).await?);
    assert_eq!((due(own).await?, due(platform).await?), (false, true), "the document that is due first waits on another key");
    assert_eq!(world.db.woken(Waiting::ProviderBusy, None, std::slice::from_ref(&own_key)).await?, 0);
    assert_eq!(world.db.woken(Waiting::ProviderBusy, Some(&own_key), &[]).await?, 1, "the office's own key answers again");
    assert!(due(own).await?);
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_document_remembers_when_it_began_to_wait_until_it_is_read() -> Fallible<()> {
    let (world, _, document) = World::with_a_plan().await?;
    let since = async || -> Fallible<Option<time::OffsetDateTime>> {
        Ok(sqlx::query_scalar("SELECT waiting_since FROM files.document WHERE id = $1").bind(document.0).fetch_one(&world.pool).await?)
    };
    let due_now = async || -> Fallible<()> {
        sqlx::query("UPDATE files.document SET due = now() WHERE id = $1").bind(document.0).execute(&world.pool).await?;
        Ok(())
    };

    let claimed = world.claimed(document).await?;
    world.db.settle(&claimed, &Outcome::Later(Waiting::IndexUnreachable)).await?;
    let first = since().await?.ok_or("the first wait is not remembered")?;
    due_now().await?;
    let claimed = world.claimed(document).await?;
    assert!(!claimed.waited_too_long());
    world.db.settle(&claimed, &Outcome::Later(Waiting::StoreUnreachable)).await?;
    assert_eq!(since().await?, Some(first), "a second wait keeps the time the first began");

    sqlx::query("UPDATE files.document SET waiting_since = now() - interval '25 hours', due = now() WHERE id = $1")
        .bind(document.0)
        .execute(&world.pool)
        .await?;
    let claimed = world.claimed(document).await?;
    assert!(claimed.waited_too_long(), "more than a day of waiting is too long");
    world.db.settle(&claimed, &Outcome::Placed).await?;
    assert_eq!(since().await?, None, "a read that ends forgets the wait");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_usage_one_replica_is_booking_is_neither_seen_nor_booked_by_another() -> Fallible<()> {
    let (world, _, document) = World::with_a_plan().await?;
    let org = Org::parse("org_owner")?;
    for generation in ["first", "second"] {
        let spending = Spending {
            role: "vision",
            requested: "model".to_owned(),
            model: "model".to_owned(),
            generation: generation.to_owned(),
            input_tokens: 10,
            cached_tokens: 0,
            output_tokens: 5,
            cost_usd: None,
            own_key: false,
        };
        world.db.spend(&org, document, &spending).await?;
    }
    let ids = |spent: &[crate::outside::guard::spend::Spent]| spent.iter().map(|one| one.id).collect::<Vec<_>>();

    let (mut booking, taken) = world.db.unbooked(1).await?;
    let (other, seen_meanwhile) = world.db.unbooked(10).await?;
    assert_eq!((taken.len(), seen_meanwhile.len()), (1, 1), "the second replica sees only what the first is not booking");
    assert!(ids(&taken).iter().all(|id| !ids(&seen_meanwhile).contains(id)));
    booking.booked(&ids(&taken)).await?;
    booking.done().await?;
    other.done().await?;

    let (_, left) = world.db.unbooked(10).await?;
    assert_eq!(ids(&left), ids(&seen_meanwhile), "what a replica took but did not book is there to book again");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_documents_declared_together_are_all_declared_or_none_is() -> Fallible<()> {
    let world = World::open().await?;
    let file = world.stored("org_owner").await?;
    let org = Org::parse("org_owner")?;
    let declaration = |id: DocumentId, file: FileId| -> Fallible<Declaration> {
        Ok(Declaration {
            id,
            file,
            scope: Scope::parse("proj_one")?,
            name: "Plan.pdf".to_owned(),
            folder: String::new(),
            wanted: Wanted::Searchable,
            round: 0,
            reading: Reading { priority: Default::default(), facts: Default::default(), screening: Screening::Off },
        })
    };
    let (first, second) = (DocumentId(Uuid::new_v4()), DocumentId(Uuid::new_v4()));

    let missing = [declaration(first, file)?, declaration(second, FileId(Uuid::new_v4()))?];
    assert_eq!(world.db.declare_all(&org, &missing).await?.err(), Some(NotDeclared::NoSuchFile));
    assert!(world.db.document(&org, first).await?.is_none(), "a batch with a missing file declares nothing");

    let elsewhere = world.stored("org_other").await?;
    world.declared("org_other", second, elsewhere, "Fremd.pdf").await?;
    let taken = [declaration(first, file)?, declaration(second, file)?];
    assert_eq!(world.db.declare_all(&org, &taken).await?.err(), Some(NotDeclared::IdTaken));
    assert!(world.db.document(&org, first).await?.is_none(), "a batch with an id another office holds declares nothing");

    let both = [declaration(first, file)?, declaration(DocumentId(Uuid::new_v4()), file)?];
    let declared = world.db.declare_all(&org, &both).await?.map_err(|not| format!("{not:?}"))?;
    assert_eq!(declared.iter().map(|document| document.id).collect::<Vec<_>>(), both.iter().map(|new| new.id).collect::<Vec<_>>());
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_role_the_migration_grants_to_reads_and_writes_the_rows_but_changes_no_table() -> Fallible<()> {
    let control_url = setting("FILES_FLOW_DATABASE_URL")?;
    let (server, _) = control_url.rsplit_once('/').ok_or("FILES_FLOW_DATABASE_URL names no database")?;
    let run = Uuid::new_v4().simple().to_string();
    let control = PgPool::connect(&control_url).await?;
    sqlx::query(AssertSqlSafe(format!("CREATE DATABASE db_{run}"))).execute(&control).await?;
    sqlx::query(AssertSqlSafe(format!("CREATE ROLE rw_{run} LOGIN PASSWORD 'rw'"))).execute(&control).await?;
    control.close().await;
    let owner_url = format!("{server}/db_{run}");
    Db::migrate(&owner_url, Some(&format!("rw_{run}"))).await?;
    let (_, at) = server.rsplit_once('@').ok_or("FILES_FLOW_DATABASE_URL names no host")?;
    let runtime_url = format!("postgres://rw_{run}:rw@{at}/db_{run}");

    let runtime = Db::reach(&runtime_url, 2).await?;
    assert!(matches!(runtime.admit(&admission("org_owner", None)?).await?, Admitted::New(_)), "the runtime role writes rows");
    assert_eq!(runtime.counted().await?.queued, 0, "the runtime role reads rows");

    let as_runtime = PgPool::connect(&runtime_url).await?;
    let refused =
        sqlx::query("ALTER TABLE files.file ADD COLUMN nothing int").execute(&as_runtime).await.err().map(|error| error.to_string()).unwrap_or_default();
    assert!(refused.contains("must be owner"), "{refused}");
    let refused = sqlx::query("CREATE TABLE files.nothing (id int)").execute(&as_runtime).await.err().map(|error| error.to_string()).unwrap_or_default();
    assert!(refused.contains("permission denied"), "{refused}");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_the_work_is_counted_by_state_for_the_meters() -> Fallible<()> {
    let world = World::open().await?;
    let file = world.stored("org_owner").await?;
    let read = DocumentId(Uuid::new_v4());
    world.declared("org_owner", read, file, "Plan.pdf").await?;
    world.claimed(read).await?;
    let queued = DocumentId(Uuid::new_v4());
    world.declared("org_owner", queued, file, "Schnitt.pdf").await?;

    let counted = world.db.counted().await?;

    assert_eq!((counted.queued, counted.working, counted.waiting, counted.failed), (1, 1, 0, 0), "{counted:?}");
    assert!(counted.oldest_queued_seconds >= 0.0, "{counted:?}");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_statement_that_waits_on_a_lock_gives_up_after_thirty_seconds() -> Fallible<()> {
    let world = World::open().await?;
    let org = "org_waits";
    let mut holder = world.pool.acquire().await?;
    sqlx::query("SELECT pg_advisory_lock(hashtextextended($1, 0))").bind(org).execute(&mut *holder).await?;

    let waited = tokio::time::timeout(Duration::from_secs(60), world.db.admit(&admission(org, Some(1 << 30))?)).await?;

    let refused = waited.err().map(|error| error.to_string()).unwrap_or_default();
    assert!(refused.contains("statement timeout"), "{refused}");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_claimed_document_whose_reading_no_longer_decodes_is_queued_to_be_read_again() -> Fallible<()> {
    let (world, _, document) = World::with_a_plan().await?;
    sqlx::query("UPDATE files.document SET learned = '{\"coverage\": \"written by no version\"}' WHERE id = $1").bind(document).execute(&world.pool).await?;

    let claimed = world.db.claim(100, LEASE, Claims::All).await?;

    assert!(claimed.iter().all(|claimed| claimed.id != document), "a row that does not decode is not handed out");
    let seen = world.seen("org_owner", document).await?;
    assert_eq!((seen.learned.is_none(), seen.failed, seen.active), (true, None, false), "{seen:?}");
    assert_eq!(world.claimed(document).await?.id, document, "the next claim takes it to read it again");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_bulk_replica_claims_the_bulk_reads_and_leaves_uploads_and_forgetting_to_the_others() -> Fallible<()> {
    let world = World::open().await?;
    let (upload, bulk, forgotten) = (DocumentId(Uuid::new_v4()), DocumentId(Uuid::new_v4()), DocumentId(Uuid::new_v4()));
    world.declared_at(Priority::Normal, "org_owner", upload, world.stored("org_owner").await?, "Upload.pdf").await?;
    world.declared_at(Priority::Bulk, "org_owner", bulk, world.stored("org_owner").await?, "Import.pdf").await?;
    world.declared_at(Priority::Bulk, "org_owner", forgotten, world.stored("org_owner").await?, "Gelöscht.pdf").await?;
    assert!(world.db.forget_document(&Org::parse("org_owner")?, forgotten).await?);

    let by_bulk = world.db.claim(100, LEASE, Claims::Bulk).await?;
    assert_eq!(ids(&by_bulk), vec![bulk], "a bulk replica takes the bulk read alone");
    let by_interactive: HashSet<_> = ids(&world.db.claim(100, LEASE, Claims::Interactive).await?).into_iter().collect();
    assert_eq!(by_interactive, HashSet::from([upload, forgotten]), "the upload and the forgetting go to the replicas that serve the office");
    assert!(world.db.claim(100, LEASE, Claims::All).await?.is_empty(), "each read was claimed once");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_only_a_document_cut_by_an_older_version_is_leased_to_be_cut_again_and_once_cut_is_current() -> Fallible<()> {
    let world = World::open().await?;
    let (outdated, current) = (world.read("Alt.pdf").await?, world.read("Neu.pdf").await?);
    world.cut_before(outdated).await?;
    let counted = world.db.counted().await?;
    assert_eq!((counted.outdated_cut_pending, counted.outdated_cut_skipped), (1, 0), "{counted:?}");

    let leased = world.outdated(100).await?;
    assert_eq!(ids(&leased), vec![outdated], "the current document is not leased");
    let before = world.seen("org_owner", outdated).await?;
    let first = leased.first().ok_or("one document is leased")?;
    let named = Reference { kind: ReferenceKind::Norm, key: "oib-rl 2".to_owned(), label: "OIB-Richtlinie 2".to_owned(), pages: vec![1] };
    let relearned = Learned { references: vec![named], ..*learned() };
    assert!(world.db.recut(first, &Recut::Cut { pages: 2, passages: 5, learned: Box::new(relearned.clone()) }).await?);

    let after = world.seen("org_owner", outdated).await?;
    assert_eq!((after.shown_cut, after.passages, after.active), (Some(Cut::current()), Some(5), false), "{after:?}");
    assert!(after.shows_this_cut() && after.revision > before.revision, "{after:?}");
    assert_eq!(after.learned.as_ref().map(|learned| &learned.0), Some(&relearned), "what the cut again read is kept with it");
    assert!(world.outdated(100).await?.is_empty(), "a document cut again is current");
    assert_eq!(world.seen("org_owner", current).await?.shown_cut, Some(Cut::current()));
    let counted = world.db.counted().await?;
    assert_eq!((counted.outdated_cut_pending, counted.outdated_cut_skipped), (0, 0), "{counted:?}");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_document_read_before_screening_existed_is_counted_and_cut_again_as_unchecked() -> Fallible<()> {
    let world = World::open().await?;
    let unscreened = world.read("Basiskorpus.pdf").await?;
    world.cut_before(unscreened).await?;
    sqlx::query("UPDATE files.document SET screened = NULL, screened_with = NULL WHERE id = $1").bind(unscreened.0).execute(&world.pool).await?;
    let counted = world.db.counted().await?;
    assert_eq!((counted.outdated_cut_pending, counted.outdated_cut_skipped, counted.outdated_cut_unswept), (1, 0, 0), "{counted:?}");

    let leased = world.outdated(100).await?;
    assert_eq!(ids(&leased), vec![unscreened], "a document never screened is cut again");
    let first = leased.first().ok_or("one document is leased")?;
    assert!(world.db.recut(first, &Recut::Cut { pages: 2, passages: 5, learned: learned() }).await?);
    let counted = world.db.counted().await?;
    assert_eq!((counted.outdated_cut_pending, counted.outdated_cut_skipped, counted.outdated_cut_unswept), (0, 0, 0), "{counted:?}");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_document_on_an_older_cut_the_sweep_cannot_take_is_counted_as_unswept() -> Fallible<()> {
    let world = World::open().await?;
    let (mismatched, unlearned) = (world.read("Anderer-Stand.pdf").await?, world.read("Ohne-Lernen.pdf").await?);
    world.cut_before(mismatched).await?;
    world.cut_before(unlearned).await?;
    sqlx::query("UPDATE files.document SET shown_round = round + 1 WHERE id = $1").bind(mismatched.0).execute(&world.pool).await?;
    sqlx::query("UPDATE files.document SET learned = NULL WHERE id = $1").bind(unlearned.0).execute(&world.pool).await?;
    let counted = world.db.counted().await?;
    assert_eq!((counted.outdated_cut_pending, counted.outdated_cut_unswept), (1, 1), "{counted:?}");
    assert_eq!(ids(&world.outdated(100).await?), vec![unlearned], "only the one that shows its own round is leased");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_no_document_is_cut_again_while_a_fresh_read_waits_or_runs() -> Fallible<()> {
    let world = World::open().await?;
    let outdated = world.read("Alt.pdf").await?;
    world.cut_before(outdated).await?;
    let (file, fresh) = (world.stored("org_owner").await?, DocumentId(Uuid::new_v4()));
    world.declared("org_owner", fresh, file, "Frisch.pdf").await?;

    assert!(world.outdated(100).await?.is_empty(), "a queued read goes first");
    let claimed = world.claimed(fresh).await?;
    assert!(world.outdated(100).await?.is_empty(), "a running read goes first");
    assert!(world.db.settle(&claimed, &Outcome::Kept).await?);
    assert_eq!(ids(&world.outdated(100).await?), vec![outdated], "once no read waits the sweep goes on");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_document_without_kept_page_reads_is_left_alone_and_counted() -> Fallible<()> {
    let world = World::open().await?;
    let outdated = world.read("Alt.pdf").await?;
    world.cut_before(outdated).await?;
    let before = world.seen("org_owner", outdated).await?;
    let leased = world.outdated(100).await?;
    let first = leased.first().ok_or("one document is leased")?;

    assert!(world.db.recut(first, &Recut::Skipped(NotRecut::KeptReadsMissing)).await?);

    let after = world.seen("org_owner", outdated).await?;
    assert_eq!((after.shown_cut, after.passages, after.revision, after.active), (before.shown_cut, before.passages, before.revision, false), "{after:?}");
    assert!(world.outdated(100).await?.is_empty(), "a skipped document is not leased again under this cut");
    assert_eq!(world.skipped_why(outdated).await?, Some(NotRecut::KeptReadsMissing));
    let counted = world.db.counted().await?;
    assert_eq!((counted.outdated_cut_pending, counted.outdated_cut_skipped), (0, 1), "{counted:?}");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_sweep_stopped_midway_resumes_with_what_it_had_leased_once_the_lease_lapses() -> Fallible<()> {
    let world = World::open().await?;
    let (one, other) = (world.read("Eins.pdf").await?, world.read("Zwei.pdf").await?);
    world.cut_before(one).await?;
    world.cut_before(other).await?;
    let stopped = world.outdated(1).await?;
    let unfinished = stopped.first().ok_or("one document is leased")?;

    let leased = world.outdated(100).await?;
    assert_eq!(leased.len(), 1, "a leased document is not leased twice: {:?}", ids(&leased));
    assert_ne!(leased.first().map(|document| document.id), Some(unfinished.id));
    world.lapse(unfinished.id).await?;

    let resumed = world.outdated(100).await?;
    assert_eq!(ids(&resumed), vec![unfinished.id], "the restarted sweep takes up what the stopped one held");
    assert!(!world.db.recut(unfinished, &Recut::Cut { pages: 2, passages: 4, learned: learned() }).await?, "the stopped sweep's claim settles nothing");
    let taken_up = resumed.first().ok_or("one document is leased again")?;
    assert!(world.db.recut(taken_up, &Recut::Cut { pages: 2, passages: 4, learned: learned() }).await?);
    assert_eq!(world.seen("org_owner", unfinished.id).await?.shown_cut, Some(Cut::current()));
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_document_whose_lease_lapses_three_times_is_skipped_on_the_fourth_pass_and_counted() -> Fallible<()> {
    let world = World::open().await?;
    let crashing = world.read("Absturz.pdf").await?;
    world.cut_before(crashing).await?;
    let before = world.seen("org_owner", crashing).await?;
    for pass in 1..=MOST_RECUT_ATTEMPTS {
        assert!(world.db.give_up_crashed_recuts().await?.is_empty(), "pass {pass} gives nothing up");
        assert_eq!(ids(&world.outdated(100).await?), vec![crashing], "pass {pass} leases the document again");
        world.lapse(crashing).await?;
    }

    assert_eq!(world.db.give_up_crashed_recuts().await?, vec![crashing], "the fourth pass gives the document up");
    assert!(world.outdated(100).await?.is_empty(), "and leases nothing");
    assert!(world.db.give_up_crashed_recuts().await?.is_empty(), "a document is given up once");
    let after = world.seen("org_owner", crashing).await?;
    assert_eq!((after.shown_cut, after.passages, after.revision), (before.shown_cut, before.passages, before.revision), "{after:?}");
    assert_eq!(world.skipped_why(crashing).await?, Some(NotRecut::Crashed));
    let counted = world.db.counted().await?;
    assert_eq!((counted.outdated_cut_pending, counted.outdated_cut_skipped), (0, 1), "{counted:?}");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_sweep_that_stops_for_a_dependency_spends_no_attempt() -> Fallible<()> {
    let world = World::open().await?;
    let outdated = world.read("Alt.pdf").await?;
    world.cut_before(outdated).await?;
    for _ in 0..=MOST_RECUT_ATTEMPTS {
        let leased = world.outdated(100).await?;
        let first = leased.first().ok_or("the document is leased again")?;
        assert!(world.db.recut(first, &Recut::Later).await?);
    }
    assert!(world.db.give_up_crashed_recuts().await?.is_empty(), "waiting for a dependency is no crash");
    assert_eq!(ids(&world.outdated(100).await?), vec![outdated]);
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_db_a_nul_whatever_source_it_came_from_is_dropped_where_it_is_written_and_the_write_holds() -> Fallible<()> {
    let world = World::open().await?;
    let (file, id, org) = (world.stored("org_owner").await?, DocumentId(Uuid::new_v4()), Org::parse("org_owner")?);
    let declaration = Declaration {
        id,
        file,
        scope: Scope::parse("proj_one")?,
        name: "Grund\0riss.pdf".to_owned(),
        folder: "Ent\0wurf".to_owned(),
        wanted: Wanted::Searchable,
        round: 0,
        reading: Reading { priority: Priority::Normal, facts: Facts { doc_class: Some("plan\0".to_owned()), ..Facts::default() }, screening: Screening::Off },
    };
    world.db.declare_all(&org, std::slice::from_ref(&declaration)).await?.map_err(|not| format!("{not:?}"))?;
    let titled = |title: &str| TitleBlock { title: Some(title.to_owned()), ..TitleBlock::default() };
    let page = |number: i32, text: &str| PageText {
        number,
        width: 595.0,
        height: 842.0,
        text: text.to_owned(),
        read: Some(Json(PageRead {
            page: number.unsigned_abs(),
            look: None,
            title_block: titled("Grund\0riss EG"),
            title_block_frame: None,
            transcript: Some(format!("{text}\0")),
            depiction: None,
            not_read: None,
            versions: Versions::default(),
        })),
    };

    world.db.keep_pages(file, &[page(1, "Erd\0geschoss")]).await?;
    world.db.keep_page(file, &page(2, "Ober\0geschoss")).await?;
    let claimed = world.claimed(id).await?;
    let learned = Box::new(Learned { sheet: Some(SheetFacts { page: 1, printed: titled("Grund\0riss EG") }), ..*learned() });
    let read = Outcome::Searchable { pages: 2, passages: 3, screened: Screened::Clean, learned };
    assert!(world.db.settle(&claimed, &read).await?, "the read settles");

    let texts: Vec<String> = world.db.pages(file, 1, 10).await?.into_iter().map(|page| page.text).collect();
    assert_eq!(texts, ["Erdgeschoss", "Obergeschoss"]);
    let reads = world.db.pages_read(file).await?;
    let printed: Vec<_> = reads.iter().map(|read| (read.transcript.as_deref(), read.title_block.title.as_deref())).collect();
    assert_eq!(printed, [(Some("Erdgeschoss"), Some("Grundriss EG")), (Some("Obergeschoss"), Some("Grundriss EG"))]);
    let seen = world.seen("org_owner", id).await?;
    assert_eq!((seen.name.as_str(), seen.folder.as_str(), seen.reading.0.facts.doc_class.as_deref()), ("Grundriss.pdf", "Entwurf", Some("plan")));
    let sheet = seen.learned.as_ref().and_then(|learned| learned.0.sheet.as_ref()).ok_or("what the read learned is kept")?;
    assert_eq!(sheet.printed.title.as_deref(), Some("Grundriss EG"));
    assert!(seen.shows_this_cut(), "the label kept is the one the kept name and class make: {seen:?}");
    Ok(())
}
