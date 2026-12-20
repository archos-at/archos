use crate::world::{Desk, Fallible, Proof, Settings, World};
use bytes::Bytes;
use reqwest::StatusCode;
use std::time::{Duration, Instant};
use uuid::Uuid;

const OFFICE: &str = "office_removal";
const LOCKED: &[u8] = include_bytes!("../fixtures/locked.pdf");
const NOT_A_PDF_MEGABYTES: usize = 96;
const TRIES: usize = 8;
const LIMIT: Duration = Duration::from_secs(120);

async fn forgotten_while_worked(world: &World, desk: &Desk, name: &str, bytes: &Bytes) -> Fallible<Uuid> {
    for _ in 0..TRIES {
        let (file, document) = (Uuid::new_v4(), Uuid::new_v4());
        desk.send(file, document, name, bytes.clone()).await?;
        let started = Instant::now();
        while world.claim_in_flight(document).await?.is_none() && started.elapsed() < LIMIT {}
        assert_eq!(desk.forget(file).await?, StatusCode::NO_CONTENT);
        if world.forgotten_in_flight(document).await? {
            return Ok(document);
        }
    }
    Err(format!("{name} was never caught while it was being worked in {TRIES} tries").into())
}

#[tokio::test(flavor = "multi_thread")]
async fn a_removed_file_leaves_no_row_no_page_text_no_index_point_and_no_object() -> Proof {
    let world = World::open("removal").await?;
    let front = world.start("front", Settings { at_once: 0, ..Settings::default() }).await?;
    let desk = world.desk(&front, OFFICE);
    let waiting = world.cycle(6);
    let mut expected = desk.send_all(&waiting, 1).await?;
    for sent in waiting.iter().take(2) {
        assert_eq!(desk.forget(sent.file).await?, StatusCode::NO_CONTENT, "{} is removed while it waits", sent.sample.name);
        assert_eq!(desk.file(sent.file).await?.0, StatusCode::NOT_FOUND, "a removed file is gone for a reader at once");
        assert_eq!(desk.seen(sent.document).await?.0, StatusCode::NOT_FOUND, "its document is gone for a reader at once");
        assert_eq!(desk.forget(sent.file).await?, StatusCode::NOT_FOUND, "it cannot be removed twice");
        assert_eq!(desk.upload(sent.file, "", sent.sample.bytes.clone()).await?.status(), StatusCode::CONFLICT, "its id is not free until it is gone");
        expected.remove(&sent.document);
    }

    let worker = world.start("worker", Settings::default()).await?;
    let desk = world.desk(&worker, OFFICE);
    let survivors =
        world.until("the documents nobody removed are searchable", LIMIT, |rows| rows.len() == expected.len() && rows.iter().all(|row| row.settled())).await?;
    let read = survivors.iter().find(|row| row.searchable() && row.passages.unwrap_or(0) > 0).ok_or("nothing became searchable")?.clone();
    assert_eq!(desk.page(read.file, 1).await?, StatusCode::OK);
    assert_eq!(desk.forget(read.file).await?, StatusCode::NO_CONTENT, "a searchable file is removed");
    assert_eq!(desk.page(read.file, 1).await?, StatusCode::NOT_FOUND, "its page texts are gone for a reader at once");
    expected.remove(&read.id);

    let (locked_file, locked) = (Uuid::new_v4(), Uuid::new_v4());
    desk.send(locked_file, locked, "locked.pdf", Bytes::from_static(LOCKED)).await?;
    world.until("the locked file failed", LIMIT, |rows| rows.iter().any(|row| row.id == locked && row.failed.is_some())).await?;
    assert_eq!(desk.forget(locked_file).await?, StatusCode::NO_CONTENT, "a failed file is removed");

    let large = world.sample("brandschutz-bund")?;
    let read_in_vain = forgotten_while_worked(&world, &desk, large.name, &large.bytes).await?;
    let not_a_pdf = Bytes::from(vec![7; NOT_A_PDF_MEGABYTES << 20]);
    let failed_in_vain = forgotten_while_worked(&world, &desk, "not-a-pdf.bin", &not_a_pdf).await?;

    let gone = [locked, read.id, read_in_vain, failed_in_vain];
    let asked = Instant::now();
    world.until("only the documents nobody removed are left", LIMIT, |rows| rows.len() == expected.len()).await?;
    while world.stored().await?.len() > expected.len() {
        assert!(asked.elapsed() < LIMIT, "forgotten files were not erased: {:?}", world.stored().await?);
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let rows = world.all_searchable(&expected).await?;
    world.store_holds_exactly_the_files().await?;
    world.index_shows_exactly(&rows).await?;
    assert!(rows.iter().all(|row| !gone.contains(&row.id)));
    world.note("removed_while_waiting", 2)?;
    world.note("removed_after_becoming_searchable_or_failing", 2)?;
    world.note("removed_while_being_worked", 2)?;
    world.note("files_left", rows.len())?;
    world.close().await
}
