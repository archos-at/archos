use crate::world::{Proof, Row, Settings, Trouble, World, seconds, sized};
use std::time::{Duration, Instant};

const OFFICE: &str = "office_provider";
const FULL_FILES: usize = 57;
const UPLOADS_AT_ONCE: usize = 16;
const LIMIT: Duration = Duration::from_secs(900);

fn left(rows: &[Row]) -> impl Iterator<Item = &Row> {
    rows.iter().filter(|row| row.left())
}

fn all_wait_with(reason: &'static str) -> impl FnMut(&[Row]) -> bool {
    move |rows| left(rows).all(|row| !row.active && row.waiting.as_deref() == Some(reason))
}

#[tokio::test(flavor = "multi_thread")]
async fn a_provider_that_is_busy_or_wants_payment_makes_documents_wait_and_fails_none() -> Proof {
    let world = World::open("provider").await?;
    let front = world.start("front", Settings { at_once: 0, ..Settings::default() }).await?;
    let desk = world.desk(&front, OFFICE);
    let expected = desk.send_all(&world.cycle(sized(FULL_FILES)), UPLOADS_AT_ONCE).await?;

    world.outside.provider(Trouble::Busy);
    let _worker = world.start("worker", Settings::default()).await?;
    let busy = Instant::now();
    let during = world
        .until("every document with text waits for the busy provider", LIMIT, |rows| {
            rows.iter().all(|row| row.claim > 0) && all_wait_with("provider_busy")(rows)
        })
        .await?;
    world.note("seconds_until_every_document_waits_with_provider_busy", seconds(busy))?;
    world.note("documents_waiting_with_provider_busy", left(&during).count())?;
    world.note("documents_without_text_that_needed_no_provider", during.len() - left(&during).count())?;
    assert!(left(&during).count() > 0 && during.iter().all(|row| row.failed.is_none()), "the busy provider fails no document");
    let (_, seen) = desk.seen(left(&during).next().ok_or("nothing was left waiting")?.id).await?;
    assert_eq!(
        (seen.pointer("/state"), seen.pointer("/reason")),
        (Some(&"waiting".into()), Some(&"provider_busy".into())),
        "a waiting document as a reader sees it"
    );

    world.outside.provider(Trouble::WantsPayment);
    let unpaid = Instant::now();
    let during = world.until("every document with text waits for payment", LIMIT, all_wait_with("provider_refused_payment")).await?;
    world.note("seconds_until_every_document_waits_with_provider_refused_payment", seconds(unpaid))?;
    world.note("documents_waiting_with_provider_refused_payment", left(&during).count())?;
    assert!(left(&during).count() > 0 && during.iter().all(|row| row.failed.is_none()), "a provider that wants payment fails no document");
    assert_eq!(world.outside.embedded(), 0, "nothing was embedded while the provider refused");

    world.outside.provider(Trouble::None);
    let back = Instant::now();
    let settled = world.until_settled(sized(FULL_FILES), LIMIT).await?;
    world.note("seconds_from_the_provider_back_until_everything_is_searchable", seconds(back))?;
    assert!(settled.iter().all(|row| row.failed.is_none()), "nothing failed for good");
    let rows = world.all_searchable(&expected).await?;
    world.note("passages_shown_by_the_index", world.index_shows_exactly(&rows).await?)?;
    world.note("most_claims_one_document_needed", rows.iter().map(|row| row.claim).max().unwrap_or_default())?;
    world.close().await
}
