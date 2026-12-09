use memory::Room;
use std::time::{Duration, Instant};
use testing::bulk::{self, ANSWERING, Failure, PAGES_AT_ONCE};
use testing::resident::pod_budget;

const UNBOUNDED: u64 = 1 << 50;
const EVERY_TURN: usize = 1 << 20;
const NOISE: f64 = 1.5;

async fn took(room: &Room) -> Result<Duration, Failure> {
    let documents = bulk::office_documents(1)?;
    let started = Instant::now();
    let read = bulk::read_together(room, documents, ANSWERING).await?;
    assert_eq!(read.pages, PAGES_AT_ONCE);
    Ok(started.elapsed())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_ordinary_document_is_read_no_slower_in_a_room() -> Result<(), Failure> {
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    let today = took(&Room::new(UNBOUNDED, EVERY_TURN)).await?;
    let now = took(&Room::new(pod_budget().work, cores)).await?;
    eprintln!("| one office document of {PAGES_AT_ONCE} pages | took |");
    eprintln!("|---|---|");
    eprintln!("| today: every page at once | {:.2} s |", today.as_secs_f64());
    eprintln!("| now: in a room, {cores} at the CPU at once | {:.2} s |", now.as_secs_f64());
    assert!(now.as_secs_f64() <= today.as_secs_f64() * NOISE, "reading in a room took {now:?}, today {today:?}");
    Ok(())
}
