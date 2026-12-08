use crate::domain::{Org, Waiting};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tokio::time::Instant;

const FIRST_PAUSE: Duration = Duration::from_secs(15);
const LONGEST_PAUSE: Duration = Duration::from_secs(900);

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Dependency {
    pub waiting: Waiting,
    pub own_key: Option<Org>,
}

#[derive(Debug, Clone, Copy)]
struct Open {
    until: Instant,
    pause: Duration,
}

#[derive(Debug, Clone, Default)]
pub struct Breakers {
    open: Arc<Mutex<HashMap<Dependency, Open>>>,
}

impl Breakers {
    pub fn tripped(&self, dependency: Dependency) {
        let now = Instant::now();
        let mut open = self.open();
        let pause = open.get(&dependency).map_or(FIRST_PAUSE, |known| if known.until > now { known.pause } else { (known.pause * 2).min(LONGEST_PAUSE) });
        open.insert(dependency, Open { until: now + pause, pause });
    }

    pub fn answered(&self, dependency: &Dependency) {
        self.open().remove(dependency);
    }

    pub fn first_open<'a>(&self, dependencies: impl IntoIterator<Item = &'a Dependency>) -> Option<Waiting> {
        let now = Instant::now();
        let open = self.open();
        dependencies.into_iter().find(|dependency| open.get(*dependency).is_some_and(|known| known.until > now)).map(|dependency| dependency.waiting)
    }

    fn open(&self) -> MutexGuard<'_, HashMap<Dependency, Open>> {
        self.open.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn platform(waiting: Waiting) -> Dependency {
        Dependency { waiting, own_key: None }
    }

    #[tokio::test(start_paused = true)]
    async fn an_outage_found_once_is_not_found_again_until_the_pause_ends() {
        let breakers = Breakers::default();
        let provider = platform(Waiting::ProviderBusy);
        breakers.tripped(provider.clone());
        assert_eq!(breakers.first_open([&platform(Waiting::IndexUnreachable), &provider]), Some(Waiting::ProviderBusy));
        tokio::time::sleep(FIRST_PAUSE).await;
        assert_eq!(breakers.first_open([&provider]), None, "after the pause one read tries again");
    }

    #[tokio::test(start_paused = true)]
    async fn an_outage_that_lasts_is_tried_ever_more_rarely_and_forgotten_once_it_answers() {
        let breakers = Breakers::default();
        let index = platform(Waiting::IndexUnreachable);
        breakers.tripped(index.clone());
        tokio::time::sleep(FIRST_PAUSE).await;
        breakers.tripped(index.clone());
        tokio::time::sleep(FIRST_PAUSE).await;
        assert_eq!(breakers.first_open([&index]), Some(Waiting::IndexUnreachable), "the second pause is twice as long");
        breakers.answered(&index);
        assert_eq!(breakers.first_open([&index]), None);
        for _ in 0..20 {
            breakers.tripped(index.clone());
            tokio::time::sleep(LONGEST_PAUSE).await;
        }
        breakers.tripped(index.clone());
        tokio::time::sleep(LONGEST_PAUSE).await;
        assert_eq!(breakers.first_open([&index]), None, "no pause is longer than the longest");
    }

    #[tokio::test(start_paused = true)]
    async fn an_office_whose_own_provider_is_down_does_not_stop_the_others() -> Result<(), crate::domain::BadName> {
        let breakers = Breakers::default();
        let own = Dependency { waiting: Waiting::ProviderBusy, own_key: Some(Org::parse("org_own")?) };
        breakers.tripped(own.clone());
        assert_eq!(breakers.first_open([&platform(Waiting::ProviderBusy)]), None);
        assert_eq!(breakers.first_open([&own]), Some(Waiting::ProviderBusy));
        Ok(())
    }
}
