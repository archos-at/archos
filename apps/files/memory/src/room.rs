use crate::cgroup::Pressure;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::task::JoinError;

pub const UNIT: u64 = 1 << 20;
const MOST_UNITS: u32 = u32::MAX >> 4;
const CALM_CHECK: Duration = Duration::from_millis(250);

#[derive(Debug, Clone)]
pub struct Room {
    units: Arc<Semaphore>,
    size: u32,
    turns: Arc<Semaphore>,
    pressure: Option<Pressure>,
}

#[derive(Debug)]
pub struct Claim {
    permit: OwnedSemaphorePermit,
}

#[derive(Debug, thiserror::Error)]
pub enum Stopped {
    #[error("the room was closed")]
    Closed,
    #[error("the work stopped before it finished: {0}")]
    Failed(#[from] JoinError),
}

impl Room {
    pub fn new(bytes: u64, turns: usize) -> Self {
        let size = u32::try_from(units_of(bytes)).unwrap_or(MOST_UNITS).clamp(1, MOST_UNITS);
        Self { units: Arc::new(Semaphore::new(size as usize)), size, turns: Arc::new(Semaphore::new(turns.max(1))), pressure: None }
    }

    #[must_use]
    pub fn with_pressure(mut self, pressure: Pressure) -> Self {
        self.pressure = Some(pressure);
        self
    }

    pub fn bytes(&self) -> u64 {
        u64::from(self.size) * UNIT
    }

    pub fn free(&self) -> u64 {
        u64::try_from(self.units.available_permits()).unwrap_or(u64::MAX).saturating_mul(UNIT)
    }

    pub async fn claim(&self, bytes: u64) -> Result<Claim, Stopped> {
        self.calmed().await;
        let units = u32::try_from(units_of(bytes)).unwrap_or(self.size).clamp(1, self.size);
        let permit = Arc::clone(&self.units).acquire_many_owned(units).await.map_err(|_| Stopped::Closed)?;
        Ok(Claim { permit })
    }

    pub async fn run<T: Send + 'static>(&self, bytes: u64, work: impl FnOnce() -> T + Send + 'static) -> Result<(T, Claim), Stopped> {
        let claim = self.claim(bytes).await?;
        let turn = Arc::clone(&self.turns).acquire_owned().await.map_err(|_| Stopped::Closed)?;
        let done = tokio::task::spawn_blocking(move || {
            let done = work();
            drop(turn);
            (done, claim)
        });
        Ok(done.await?)
    }

    pub async fn turn<T: Send + 'static>(&self, work: impl FnOnce() -> T + Send + 'static) -> Result<T, Stopped> {
        let turn = Arc::clone(&self.turns).acquire_owned().await.map_err(|_| Stopped::Closed)?;
        let done = tokio::task::spawn_blocking(move || {
            let done = work();
            drop(turn);
            done
        });
        Ok(done.await?)
    }

    async fn calmed(&self) {
        let Some(pressure) = &self.pressure else {
            return;
        };
        while self.free() < self.bytes() && pressure.high() {
            tokio::time::sleep(CALM_CHECK).await;
        }
    }
}

impl Claim {
    pub fn bytes(&self) -> u64 {
        u64::try_from(self.permit.num_permits()).unwrap_or(u64::MAX).saturating_mul(UNIT)
    }

    pub fn shrink_to(&mut self, bytes: u64) {
        let kept = usize::try_from(units_of(bytes).max(1)).unwrap_or(usize::MAX);
        let surplus = self.permit.num_permits().saturating_sub(kept);
        if surplus > 0 {
            drop(self.permit.split(surplus));
        }
    }
}

fn units_of(bytes: u64) -> u64 {
    bytes.div_ceil(UNIT)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cgroup::Cgroup;
    use std::sync::atomic::{AtomicU64, Ordering};

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    const MIB: u64 = UNIT;
    const WORKING: Duration = Duration::from_millis(30);

    #[derive(Debug, Default)]
    struct Held {
        now: AtomicU64,
        most: AtomicU64,
    }

    impl Held {
        fn take(&self, bytes: u64) {
            let now = self.now.fetch_add(bytes, Ordering::SeqCst) + bytes;
            self.most.fetch_max(now, Ordering::SeqCst);
        }

        fn give(&self, bytes: u64) {
            self.now.fetch_sub(bytes, Ordering::SeqCst);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn work_together_never_holds_more_than_the_room_however_much_waits() -> Outcome {
        let room = Room::new(100 * MIB, 8);
        let held = Arc::new(Held::default());
        let mut running = Vec::new();
        for at in 0..40_u64 {
            let (room, held) = (room.clone(), Arc::clone(&held));
            running.push(tokio::spawn(async move {
                let needs = (at % 7 + 1) * 13 * MIB;
                let (_, claim) = room
                    .run(needs, move || {
                        held.take(needs);
                        std::thread::sleep(WORKING);
                        held.give(needs);
                    })
                    .await?;
                Ok::<_, Stopped>(claim.bytes())
            }));
        }
        for work in running {
            assert!(work.await?? >= MIB);
        }
        assert!(held.most.load(Ordering::SeqCst) <= room.bytes(), "{} of {} bytes", held.most.load(Ordering::SeqCst), room.bytes());
        assert_eq!(room.free(), room.bytes(), "every claim is given back");
        Ok(())
    }

    #[tokio::test]
    async fn a_claim_larger_than_the_room_waits_for_the_whole_room_and_is_never_refused() -> Outcome {
        let room = Room::new(64 * MIB, 2);
        let small = room.claim(MIB).await?;
        let waiting = tokio::spawn({
            let room = room.clone();
            async move { room.claim(65 * MIB).await.map(|claim| claim.bytes()) }
        });
        tokio::time::sleep(WORKING).await;
        assert!(!waiting.is_finished(), "the whole room is not free while another claim holds part of it");
        drop(small);
        assert_eq!(waiting.await??, 64 * MIB, "it holds the whole room and so runs alone");
        assert_eq!(room.free(), room.bytes());
        Ok(())
    }

    #[tokio::test]
    async fn a_claim_gives_back_what_its_result_no_longer_needs() -> Outcome {
        let room = Room::new(64 * MIB, 1);
        let (_, mut claim) = room.run(64 * MIB, || ()).await?;
        assert_eq!(room.free(), 0);
        claim.shrink_to(3 * MIB);
        assert_eq!((claim.bytes(), room.free()), (3 * MIB, 61 * MIB));
        claim.shrink_to(0);
        assert_eq!(claim.bytes(), MIB, "a claim keeps at least one unit until it is dropped");
        drop(claim);
        assert_eq!(room.free(), 64 * MIB);
        Ok(())
    }

    #[tokio::test]
    async fn no_new_work_is_admitted_while_the_group_is_above_its_high_water_mark() -> Outcome {
        let root = std::env::temp_dir().join(format!("memory-room-pressure-{}", std::process::id()));
        std::fs::create_dir_all(&root)?;
        std::fs::write(root.join("memory.current"), "900")?;
        let room = Room::new(64 * MIB, 2).with_pressure(Pressure::new(Cgroup::at(&root), 800));
        let first = room.claim(MIB).await?;
        let second = tokio::spawn({
            let room = room.clone();
            async move { room.claim(MIB).await.map(|claim| claim.bytes()) }
        });
        tokio::time::sleep(CALM_CHECK * 2).await;
        assert!(!second.is_finished(), "new work waits while memory is high and other work holds the room");
        std::fs::write(root.join("memory.current"), "700")?;
        assert_eq!(second.await??, MIB);
        drop(first);
        std::fs::write(root.join("memory.current"), "900")?;
        assert_eq!(room.claim(MIB).await?.bytes(), MIB, "an idle room admits work whatever the pressure");
        Ok(())
    }
}
