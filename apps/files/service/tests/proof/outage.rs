use crate::world::{Proof, Row, Settings, World, lasting, seconds, sized, storage};
use reqwest::StatusCode;
use serde_json::Value;
use std::time::{Duration, Instant};
use uuid::Uuid;

const OFFICE: &str = "office_outage";
const FULL_FILES: usize = 285;
const UPLOADS_AT_ONCE: usize = 16;
const SEARCHABLE_BEFORE_THE_OUTAGE_FULL: usize = 20;
const OUTAGE: Duration = Duration::from_secs(20);
const LIMIT: Duration = Duration::from_secs(900);
const RETRY_LOOK: Duration = Duration::from_millis(50);

fn left(rows: &[Row]) -> impl Iterator<Item = &Row> {
    rows.iter().filter(|row| row.left())
}

#[tokio::test(flavor = "multi_thread")]
async fn a_storage_outage_makes_documents_wait_and_fails_none() -> Proof {
    let world = World::open("outage").await?;
    let front = world.start("front", Settings { at_once: 0, ..Settings::default() }).await?;
    let desk = world.desk(&front, OFFICE);
    let bulk = world.cycle(sized(FULL_FILES));
    let expected = desk.send_all(&bulk, UPLOADS_AT_ONCE).await?;
    let _worker = world.start("worker", Settings::default()).await?;
    world.until("the bulk is under way", LIMIT, |rows| rows.iter().filter(|row| row.settled()).count() >= sized(SEARCHABLE_BEFORE_THE_OUTAGE_FULL)).await?;

    storage("kill").await?;
    let stopped = Instant::now();
    let waiting_when_it_stopped = left(&world.documents().await?).count();
    assert!(waiting_when_it_stopped > 0, "the outage must hit a bulk that is still in flight");
    world.note("documents_not_yet_searchable_when_storage_stopped", waiting_when_it_stopped)?;

    let refused_id = Uuid::new_v4();
    let asked = Instant::now();
    let refused = desk.upload(refused_id, "", world.sample("geg")?.bytes.clone()).await?;
    world.note("seconds_until_an_upload_is_refused_during_the_outage", seconds(asked))?;
    assert_eq!(refused.status(), StatusCode::SERVICE_UNAVAILABLE, "an upload during the outage is refused");
    assert_eq!(refused.json::<Value>().await?.pointer("/error"), Some(&"unavailable".into()));
    assert_eq!(desk.file(refused_id).await?.0, StatusCode::NOT_FOUND, "the refused upload left no file");
    let known = bulk.first().ok_or("no file was uploaded")?.document;
    assert_eq!(desk.seen(known).await?.0, StatusCode::OK, "state is still answered during the outage");

    let all_waiting = |rows: &[Row]| left(rows).all(|row| !row.active && row.waiting.as_deref() == Some("store_unreachable"));
    let during = world.until("every unfinished document waits for the store", LIMIT, all_waiting).await?;
    world.note("seconds_until_every_unfinished_document_waits_with_its_reason", seconds(stopped))?;
    assert!(during.iter().all(|row| row.failed.is_none()), "no document is failed by the outage");
    let waiting = left(&during).next().ok_or("nothing was left waiting")?.id;
    let between_retries = Instant::now();
    let seen = loop {
        let (_, seen) = desk.seen(waiting).await?;
        if seen.pointer("/state") != Some(&"reading".into()) || between_retries.elapsed() > LIMIT {
            break seen;
        }
        tokio::time::sleep(RETRY_LOOK).await;
    };
    assert_eq!(
        (seen.pointer("/state"), seen.pointer("/reason")),
        (Some(&"waiting".into()), Some(&"store_unreachable".into())),
        "a waiting document as a reader sees it"
    );
    world.note("documents_waiting_with_store_unreachable", left(&during).count())?;

    tokio::time::sleep(lasting(OUTAGE).saturating_sub(stopped.elapsed())).await;
    storage("start").await?;
    world.note("outage_seconds", seconds(stopped))?;
    while !world.storage_answers().await {}
    let back = Instant::now();
    world.note("seconds_storage_took_to_answer_again", seconds(stopped))?;
    world.until_settled(sized(FULL_FILES), LIMIT).await?;
    world.note("seconds_from_storage_back_until_everything_is_searchable", seconds(back))?;
    let rows = world.all_searchable(&expected).await?;
    world.store_holds_exactly_the_files().await?;
    world.index_shows_exactly(&rows).await?;
    world.note("most_claims_one_document_needed", rows.iter().map(|row| row.claim).max().unwrap_or_default())?;
    world.close().await
}
