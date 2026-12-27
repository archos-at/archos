use memory::Room;
use std::time::{Duration, Instant};
use testing::bulk::{self, ANSWERING, Failure, PAGES_AT_ONCE, Read};
use testing::resident::pod_budget;

const NOISE: f64 = 1.5;

async fn took(reading: impl Future<Output = Result<Read, Failure>>) -> Result<Duration, Failure> {
    let started = Instant::now();
    let read = reading.await?;
    assert_eq!(read.pages, PAGES_AT_ONCE);
    Ok(started.elapsed())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_ordinary_document_is_read_no_slower_in_a_room() -> Result<(), Failure> {
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    let today = took(bulk::read_as_today(cores, bulk::office_documents(1)?, ANSWERING)).await?;
    let room = Room::new(pod_budget().work, cores);
    let now = took(bulk::read_together(&room, bulk::office_documents(1)?, ANSWERING)).await?;
    eprintln!("| one office document of {PAGES_AT_ONCE} pages | took |");
    eprintln!("|---|---|");
    eprintln!("| today: each page drawn whole, {cores} at the CPU at once | {:.2} s |", today.as_secs_f64());
    eprintln!("| now: measured, then drawn in a room, {cores} at the CPU at once | {:.2} s |", now.as_secs_f64());
    assert!(now.as_secs_f64() <= today.as_secs_f64() * NOISE, "reading in a room took {now:?}, today {today:?}");
    Ok(())
}
