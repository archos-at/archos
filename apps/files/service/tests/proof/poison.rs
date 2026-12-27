use crate::world::{Proof, Sent, Settings, World, seconds};
use reqwest::StatusCode;
use std::time::{Duration, Instant};
use uuid::Uuid;

const OFFICE: &str = "office_poison";
const FILES: usize = 12;
const AT_ONCE: usize = 4;
const ALLOWED_DEATHS: usize = 3;
const LIMIT: Duration = Duration::from_secs(300);

#[tokio::test(flavor = "multi_thread")]
async fn a_document_that_kills_the_service_is_failed_and_takes_no_other_with_it() -> Proof {
    let world = World::open("poison").await?;
    let front = world.start("front", Settings { at_once: 0, ..Settings::default() }).await?;
    let desk = world.desk(&front, OFFICE);
    let mut files = Vec::new();
    for name in ["brandschutz-bund", "scan-paderborn-b", "plan-kita-heilbronn", "hoai"] {
        files.push(Sent { file: Uuid::new_v4(), document: Uuid::new_v4(), sample: world.sample(name)?.clone() });
    }
    files.extend(world.cycle(FILES - files.len()));
    let mut expected = desk.send_all(&files, 1).await?;
    let poison = files.first().ok_or("no file was uploaded")?.document;

    let mut worker = world.start("worker", Settings { at_once: AT_ONCE, lease: 2, ..Settings::default() }).await?;
    let started = Instant::now();
    let (mut deaths, mut last_claim) = (0, 0);
    while deaths < ALLOWED_DEATHS {
        assert!(started.elapsed() < LIMIT, "the poisonous document was claimed only {deaths} times");
        if let Some(claim) = world.claim_in_flight(poison).await?.filter(|claim| *claim > last_claim) {
            worker.kill().await?;
            (deaths, last_claim) = (deaths + 1, claim);
            world.note("other_documents_in_flight_when_the_service_died", world.in_flight().await?.len() - 1)?;
            worker.revive(&world.http).await?;
        }
    }
    let settled = world.until_settled(FILES, LIMIT).await?;
    world.note("seconds_until_the_poisonous_document_is_failed_and_the_rest_done", seconds(started))?;
    let poisonous = settled.iter().find(|row| row.id == poison).ok_or("the poisonous document lost its row")?;
    assert_eq!(poisonous.failed.as_deref(), Some("crashed"), "the poisonous document is failed as crashed");
    let (status, seen) = desk.seen(poison).await?;
    assert_eq!(
        (status, seen.pointer("/state"), seen.pointer("/reason")),
        (StatusCode::OK, Some(&"failed".into()), Some(&"crashed".into())),
        "the poisonous document as a reader sees it"
    );
    world.note("deaths_before_the_document_was_failed", deaths)?;
    let wrongly_failed: Vec<&str> = settled.iter().filter(|row| row.id != poison && row.failed.is_some()).map(|row| row.name.as_str()).collect();
    assert!(wrongly_failed.is_empty(), "healthy documents were failed with the poisonous one: {wrongly_failed:?}");
    expected.remove(&poison);
    world.all_searchable(&expected).await?;
    world.index_shows_exactly(&settled).await?;
    world.close().await
}
