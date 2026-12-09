use crate::world::{Proof, Row, Settings, World, index, lasting, seconds, sized};
use std::time::{Duration, Instant};

const OFFICE: &str = "office_indexdown";
const FULL_FILES: usize = 114;
const UPLOADS_AT_ONCE: usize = 16;
const SEARCHABLE_BEFORE_THE_OUTAGE_FULL: usize = 10;
const OUTAGE: Duration = Duration::from_secs(20);
const LIMIT: Duration = Duration::from_secs(900);

fn left(rows: &[Row]) -> impl Iterator<Item = &Row> {
    rows.iter().filter(|row| row.left())
}

#[tokio::test(flavor = "multi_thread")]
async fn an_index_outage_makes_documents_wait_and_fails_none() -> Proof {
    let world = World::open("indexdown").await?;
    let front = world.start("front", Settings { at_once: 0, ..Settings::default() }).await?;
    let desk = world.desk(&front, OFFICE);
    let expected = desk.send_all(&world.cycle(sized(FULL_FILES)), UPLOADS_AT_ONCE).await?;
    let _worker = world.start("worker", Settings::default()).await?;
    world.until("the bulk is under way", LIMIT, |rows| rows.iter().filter(|row| row.settled()).count() >= sized(SEARCHABLE_BEFORE_THE_OUTAGE_FULL)).await?;

    index("kill").await?;
    let stopped = Instant::now();
    let unfinished = left(&world.documents().await?).count();
    assert!(unfinished > 0, "the outage must hit a bulk that is still in flight");
    world.note("documents_not_yet_searchable_when_the_index_stopped", unfinished)?;
    let all_waiting = |rows: &[Row]| left(rows).all(|row| !row.active && row.waiting.as_deref() == Some("index_unreachable"));
    let during = world.until("every unfinished document waits for the index", LIMIT, all_waiting).await?;
    world.note("seconds_until_every_unfinished_document_waits_with_its_reason", seconds(stopped))?;
    assert!(during.iter().all(|row| row.failed.is_none()), "no document is failed by the outage");
    let (_, seen) = desk.seen(left(&during).next().ok_or("nothing was left waiting")?.id).await?;
    assert_eq!(
        (seen.pointer("/state"), seen.pointer("/reason")),
        (Some(&"waiting".into()), Some(&"index_unreachable".into())),
        "a waiting document as a reader sees it"
    );
    world.note("documents_waiting_with_index_unreachable", left(&during).count())?;

    tokio::time::sleep(lasting(OUTAGE).saturating_sub(stopped.elapsed())).await;
    index("start").await?;
    world.note("outage_seconds", seconds(stopped))?;
    while !world.index_answers().await {}
    let back = Instant::now();
    world.note("seconds_the_index_took_to_answer_again", seconds(stopped))?;
    let settled = world.until_settled(sized(FULL_FILES), LIMIT).await?;
    world.note("seconds_from_the_index_back_until_everything_is_searchable", seconds(back))?;
    assert!(settled.iter().all(|row| row.failed.is_none()), "nothing failed for good");
    let rows = world.all_searchable(&expected).await?;
    world.note("passages_shown_by_the_index", world.index_shows_exactly(&rows).await?)?;
    world.note("most_claims_one_document_needed", rows.iter().map(|row| row.claim).max().unwrap_or_default())?;
    world.close().await
}
