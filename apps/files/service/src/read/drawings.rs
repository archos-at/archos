use std::sync::Arc;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::task::JoinError;

const ROOM_UNIT: u64 = 1 << 20;
pub(crate) const DEFAULT_DRAWING_BYTES: u64 = 512 << 20;
pub(crate) const HELD_PER_SENT_BYTE: u64 = 4;

#[derive(Debug, Clone)]
pub(crate) struct Drawings {
    room: Arc<Semaphore>,
    units: u32,
    turns: Arc<Semaphore>,
}

#[derive(Debug)]
pub(crate) struct Claim(OwnedSemaphorePermit);

#[derive(Debug, thiserror::Error)]
pub(crate) enum Undrawable {
    #[error("drawing the page takes about {needs} bytes, more than the {room} bytes all drawings share")]
    TooLarge { needs: u64, room: u64 },
    #[error("the service is stopping")]
    Stopping,
    #[error("drawing the page stopped before it finished: {0}")]
    Stopped(#[from] JoinError),
}

impl Default for Drawings {
    fn default() -> Self {
        Self::new(DEFAULT_DRAWING_BYTES)
    }
}

impl Drawings {
    pub(crate) fn new(room: u64) -> Self {
        let turns = std::thread::available_parallelism().map_or(1, usize::from);
        Self::sharing(room, turns)
    }

    fn sharing(room: u64, turns: usize) -> Self {
        let units = u32::try_from(room.div_ceil(ROOM_UNIT)).unwrap_or(u32::MAX >> 4).clamp(1, u32::MAX >> 4);
        Self { room: Arc::new(Semaphore::new(units as usize)), units, turns: Arc::new(Semaphore::new(turns.max(1))) }
    }

    pub(crate) fn room(&self) -> u64 {
        u64::from(self.units) * ROOM_UNIT
    }

    pub(crate) async fn drawn<T: Send + 'static>(&self, needs: u64, work: impl FnOnce() -> T + Send + 'static) -> Result<(T, Claim), Undrawable> {
        let claim = self.claim(needs).await?;
        let turn = Arc::clone(&self.turns).acquire_owned().await.map_err(|_| Undrawable::Stopping)?;
        let done = tokio::task::spawn_blocking(move || {
            let done = work();
            drop(turn);
            (done, claim)
        });
        Ok(done.await?)
    }

    pub(crate) async fn turned<T: Send + 'static>(&self, work: impl FnOnce() -> T + Send + 'static) -> Result<T, Undrawable> {
        let turn = Arc::clone(&self.turns).acquire_owned().await.map_err(|_| Undrawable::Stopping)?;
        let done = tokio::task::spawn_blocking(move || {
            let done = work();
            drop(turn);
            done
        });
        Ok(done.await?)
    }

    async fn claim(&self, needs: u64) -> Result<Claim, Undrawable> {
        let units = needs.div_ceil(ROOM_UNIT).max(1);
        if units > u64::from(self.units) {
            return Err(Undrawable::TooLarge { needs, room: self.room() });
        }
        let units = u32::try_from(units).map_err(|_| Undrawable::TooLarge { needs, room: self.room() })?;
        Arc::clone(&self.room).acquire_many_owned(units).await.map(Claim).map_err(|_| Undrawable::Stopping)
    }
}

impl Claim {
    pub(crate) fn kept_for(mut self, bytes: u64) -> Self {
        let kept = usize::try_from(bytes.div_ceil(ROOM_UNIT).max(1)).unwrap_or(usize::MAX);
        let given_back = self.0.num_permits().saturating_sub(kept);
        drop(self.0.split(given_back));
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    const MIB: u64 = ROOM_UNIT;
    const DRAWING_TAKES: Duration = Duration::from_millis(40);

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

        fn give_back(&self, bytes: u64) {
            self.now.fetch_sub(bytes, Ordering::SeqCst);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn drawings_together_never_take_more_than_their_room_however_many_wait() -> Outcome {
        let drawings = Drawings::sharing(100 * MIB, 8);
        let held = Arc::new(Held::default());
        let sizes = [30, 60, 10, 90, 45, 5, 100, 20, 70, 15, 55, 35];
        let pages = sizes.map(|size| {
            let (drawings, held) = (drawings.clone(), Arc::clone(&held));
            tokio::spawn(async move {
                let needs = size * MIB;
                let (kept, claim) = drawings
                    .drawn(needs, {
                        let held = Arc::clone(&held);
                        move || {
                            held.take(needs);
                            std::thread::sleep(DRAWING_TAKES);
                            held.give_back(needs);
                            needs / 10
                        }
                    })
                    .await?;
                held.take(kept);
                let claim = claim.kept_for(kept);
                tokio::time::sleep(DRAWING_TAKES).await;
                held.give_back(kept);
                drop(claim);
                Ok::<_, Undrawable>(())
            })
        });
        for page in pages {
            page.await??;
        }
        assert!(held.most.load(Ordering::SeqCst) <= drawings.room(), "at most {} of {} bytes", held.most.load(Ordering::SeqCst), drawings.room());
        assert_eq!(drawings.room.available_permits(), 100, "every claim is given back");
        Ok(())
    }

    #[tokio::test]
    async fn a_drawing_larger_than_the_room_is_refused_before_it_starts() -> Outcome {
        let drawings = Drawings::sharing(64 * MIB, 2);
        let started = Arc::new(AtomicU64::new(0));
        let starting = Arc::clone(&started);
        let refused = drawings.drawn(65 * MIB, move || starting.fetch_add(1, Ordering::SeqCst)).await;
        assert!(matches!(refused, Err(Undrawable::TooLarge { .. })));
        assert_eq!(started.load(Ordering::SeqCst), 0);
        let (_, claim) = drawings.drawn(64 * MIB, || ()).await?;
        assert_eq!(drawings.room.available_permits(), 0);
        let claim = claim.kept_for(3 * MIB);
        assert_eq!(drawings.room.available_permits(), 61, "what the drawing no longer holds is given back");
        drop(claim);
        assert_eq!(drawings.room.available_permits(), 64);
        Ok(())
    }
}
