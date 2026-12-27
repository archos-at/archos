use crate::world::{Proof, Row, Settings, World, searchable, seconds, sized};
use futures::StreamExt;
use reqwest::StatusCode;
use std::collections::HashSet;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use uuid::Uuid;

const OFFICE: &str = "office_death";
const FULL_FILES: usize = 556;
const UPLOADS_AT_ONCE: usize = 16;
const KILL_AFTER_FULL_FILES: usize = 150;
const DOWN_FOR: Duration = Duration::from_secs(1);
const TRY_AGAIN: Duration = Duration::from_millis(100);
const LIMIT: Duration = Duration::from_secs(1800);

fn done(rows: &[Row]) -> usize {
    rows.iter().filter(|row| row.settled()).count()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_killed_service_loses_no_file_and_finishes_each_once() -> Proof {
    let world = World::open("death").await?;
    let settings = Settings { lease: 3, ..Settings::default() };
    let mut service = world.start("only", settings).await?;
    let desk = world.desk(&service, OFFICE);
    let bulk = world.cycle(sized(FULL_FILES));
    let (stored, declared) = (Mutex::new(HashSet::new()), Mutex::new(HashSet::new()));
    let uploading = futures::stream::iter(&bulk).for_each_concurrent(UPLOADS_AT_ONCE, |sent| {
        let (desk, stored, declared) = (&desk, &stored, &declared);
        async move {
            loop {
                match desk.upload(sent.file, "", sent.sample.bytes.clone()).await.map(|answer| answer.status()) {
                    Ok(StatusCode::CREATED) => break drop(stored.lock().map(|mut stored| stored.insert(sent.file))),
                    Ok(StatusCode::CONFLICT) => break,
                    _ => tokio::time::sleep(TRY_AGAIN).await,
                }
            }
            let wanted = searchable(sent.file, &desk.scope(), sent.sample.name);
            while !matches!(desk.declare(sent.document, &wanted).await, Ok((StatusCode::OK, _))) {
                tokio::time::sleep(TRY_AGAIN).await;
            }
            drop(declared.lock().map(|mut declared| declared.insert(sent.document)));
        }
    });
    let dying = async {
        while world.documents().await?.len() < sized(KILL_AFTER_FULL_FILES) || world.in_flight().await?.is_empty() {}
        service.kill().await?;
        let killed = Instant::now();
        let promised_files: Vec<Uuid> = stored.lock().map_err(|_| "an upload panicked")?.iter().copied().collect();
        let promised: Vec<Uuid> = declared.lock().map_err(|_| "an upload panicked")?.iter().copied().collect();
        let (files, before) = (world.stored().await?, world.documents().await?);
        let orphaned = world.in_flight().await?;
        let lost_files = promised_files.iter().filter(|id| !files.iter().any(|file| file.id == **id)).count();
        let lost = promised.iter().filter(|id| !before.iter().any(|row| row.id == **id)).count();
        assert_eq!((lost_files, lost), (0, 0), "every upload answered 201 has its file row and every declaration answered 200 its document row");
        world.note("uploads_answered_before_the_kill", promised_files.len())?;
        world.note("declarations_answered_before_the_kill", promised.len())?;
        world.note("document_rows_at_the_kill", before.len())?;
        world.note("documents_in_flight_at_the_kill", orphaned.len())?;
        tokio::time::sleep(DOWN_FOR.saturating_sub(killed.elapsed())).await;
        let restarted = Instant::now();
        service.revive(&world.http).await?;
        world.note("seconds_from_restart_until_the_service_answers", seconds(restarted))?;
        let done_before = done(&before);
        world.until("the backlog moves again", LIMIT, |rows| done(rows) > done_before).await?;
        world.note("seconds_from_restart_until_the_backlog_moves", seconds(restarted))?;
        world
            .until("the documents in flight at the kill are done", LIMIT, |rows| rows.iter().filter(|row| orphaned.contains(&row.id)).all(Row::settled))
            .await?;
        world.note("seconds_from_restart_until_the_documents_in_flight_are_done", seconds(restarted))?;
        Ok::<_, Box<dyn std::error::Error + Send + Sync>>(orphaned)
    };
    let (orphaned, ()) = tokio::time::timeout(LIMIT, async { tokio::join!(dying, uploading) }).await?;
    let orphaned = orphaned?;
    world.until_settled(sized(FULL_FILES), LIMIT).await?;
    let expected = bulk.iter().map(|sent| (sent.document, sent.sample.pages)).collect();
    let rows = world.all_searchable(&expected).await?;
    world.note("passages_shown_by_the_index", world.index_shows_exactly(&rows).await?)?;
    let settlements = world.settlements()?;
    for row in &rows {
        let claims = if orphaned.contains(&row.id) { 2 } else { 1 };
        assert_eq!(row.claim, claims, "{} was claimed {claims} times", row.name);
        assert_eq!(settlements.get(&row.id).map(Vec::len), Some(1), "{} was settled once", row.name);
    }
    let told = world.until_told(LIMIT).await?;
    world.heard_every_last_revision(&told)?;
    let (kept, files) = (world.keys().await?, world.stored().await?);
    assert!(files.iter().all(|file| kept.contains(&file.key)), "every row has its object");
    world.note("objects_without_a_row_after_the_kill", kept.len() - files.len())?;
    world.note("multipart_uploads_left_open_after_the_kill", world.open_uploads().await?)?;
    world.close().await
}
