use testing::bulk::{self, ANSWERING, FILES_AT_ONCE, Failure, PAGES_AT_ONCE, Read};
use testing::resident::{POD_TURNS, pod_room};

#[global_allocator]
static HEAP: dhat::Alloc = dhat::Alloc;

const MIB: u64 = 1 << 20;
const OUTSIDE_ANY_ROOM: u64 = 64 * MIB;

async fn peak_of(reading: impl Future<Output = Result<Read, Failure>>) -> Result<(u64, Read), Failure> {
    let profiler = dhat::Profiler::builder().testing().trim_backtraces(Some(4)).build();
    let read = reading.await;
    let peak = u64::try_from(dhat::HeapStats::get().max_bytes)?;
    drop(profiler);
    Ok((peak, read?))
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_bulk_read_at_full_concurrency_holds_no_more_than_its_room() -> Result<(), Failure> {
    let (today, before) = peak_of(bulk::read_as_today(POD_TURNS, bulk::mix()?, ANSWERING)).await?;
    let room = pod_room();
    let (now, all) = peak_of(bulk::read_together(&room, bulk::mix()?, ANSWERING)).await?;
    eprintln!("| bulk read | documents | pages | peak heap |");
    eprintln!("|---|---|---|---|");
    eprintln!(
        "| today: each page drawn whole, one per CPU of the pod ({POD_TURNS}), no bound on bytes | {} | {} | {} MiB |",
        before.documents,
        before.pages,
        today / MIB
    );
    eprintln!("| now: measured, banded, in the pod's room of {} MiB | {} | {} | {} MiB |", room.bytes() / MIB, all.documents, all.pages, now / MIB);
    assert_eq!(all.pages, FILES_AT_ONCE * PAGES_AT_ONCE);
    assert!(now <= room.bytes() + OUTSIDE_ANY_ROOM, "{} MiB held at once, more than the room of {} MiB", now / MIB, room.bytes() / MIB);
    Ok(())
}
