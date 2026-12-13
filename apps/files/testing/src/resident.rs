use crate::bulk::{self, Failure};
use memory::{Budget, Room};
use std::fs;
use std::time::{Duration, Instant};

const KIB: u64 = 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Resident {
    pub now: u64,
    pub peak: u64,
}

pub fn resident() -> std::io::Result<Resident> {
    let status = fs::read_to_string("/proc/self/status")?;
    let field = |name: &str| {
        let kib = status.lines().find_map(|line| line.strip_prefix(name)).and_then(|value| value.trim().trim_end_matches("kB").trim().parse::<u64>().ok());
        kib.map_or(0, |kib| kib * KIB)
    };
    Ok(Resident { now: field("VmRSS:"), peak: field("VmHWM:") })
}

pub fn forget_peak() -> std::io::Result<()> {
    fs::write("/proc/self/clear_refs", "5")
}

const MIB: u64 = 1 << 20;
const POD: u64 = 2048 * MIB;
const FILES: u64 = 512 * MIB;
pub const POD_TURNS: usize = 2;
const SETTLING: Duration = Duration::from_secs(12);

pub fn pod_budget() -> Budget {
    Budget::within(POD, FILES)
}

pub fn pod_room() -> Room {
    Room::new(pod_budget().work, POD_TURNS)
}

pub async fn bulk_read_within_the_pod(allocator: &str) -> Result<(), Failure> {
    let documents = bulk::mix()?;
    let room = pod_room();
    forget_peak()?;
    let started = Instant::now();
    let read = bulk::read_together(&room, documents, bulk::ANSWERING).await?;
    let took = started.elapsed();
    let done = resident()?;
    tokio::time::sleep(SETTLING).await;
    let settled = resident()?;
    eprintln!("| allocator | pages | took | peak resident | resident when done | resident {} s later |", SETTLING.as_secs());
    eprintln!("|---|---|---|---|---|---|");
    eprintln!("| {allocator} | {} | {:.1} s | {} MiB | {} MiB | {} MiB |", read.pages, took.as_secs_f64(), done.peak / MIB, done.now / MIB, settled.now / MIB);
    assert_eq!(read.pages, bulk::FILES_AT_ONCE * bulk::PAGES_AT_ONCE);
    assert!(done.peak <= POD, "{allocator}: {} MiB resident at the peak, more than the {} MiB pod", done.peak / MIB, POD / MIB);
    Ok(())
}
