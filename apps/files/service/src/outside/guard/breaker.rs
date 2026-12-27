use crate::config::Patience;
use crate::domain::{Org, Waiting};
use crate::outside::provider::KeyOwner;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tokio::time::Instant;

const FIRST_PAUSE: Duration = Duration::from_secs(15);
const LONGEST_PAUSE: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct Dependency {
    pub(crate) waiting: Waiting,
    pub(crate) office: Option<Org>,
}

impl Dependency {
    pub(crate) fn shared(waiting: Waiting) -> Self {
        Self { waiting, office: None }
    }

    pub(crate) fn of_a_call(waiting: Waiting, owner: KeyOwner, org: &Org) -> Self {
        let the_office_s_alone = match waiting {
            Waiting::ProviderBusy => owner == KeyOwner::Office,
            Waiting::ProviderRefusedPayment => owner != KeyOwner::Deployment,
            _ => false,
        };
        Self { waiting, office: the_office_s_alone.then(|| org.clone()) }
    }
}

#[derive(Debug, Clone, Copy)]
struct Open {
    until: Instant,
    pause: Duration,
    probed: bool,
}

#[derive(Debug, Clone, Default)]
pub(crate) struct Breakers {
    open: Arc<Mutex<HashMap<Dependency, Open>>>,
    patience: Patience,
}

impl Breakers {
    #[must_use]
    pub(crate) fn new(patience: Patience) -> Self {
        Self { open: Arc::default(), patience }
    }

    pub(crate) fn tripped(&self, dependency: Dependency) {
        let now = Instant::now();
        let (first, longest) = (self.patience.waited(FIRST_PAUSE), self.patience.waited(LONGEST_PAUSE));
        let mut open = self.open();
        let pause = open.get(&dependency).map_or(first, |known| if known.until > now { known.pause } else { (known.pause * 2).min(longest) });
        open.insert(dependency, Open { until: now + pause, pause, probed: false });
    }

    #[must_use]
    pub(crate) fn answered(&self, dependency: &Dependency) -> bool {
        self.open().remove(dependency).is_some()
    }

    pub(crate) fn probes_due(&self) -> Vec<Dependency> {
        let now = Instant::now();
        let mut open = self.open();
        let due = open.iter_mut().filter(|(_, known)| known.until <= now && !known.probed);
        due.map(|(dependency, known)| {
            known.probed = true;
            dependency.clone()
        })
        .collect()
    }

    pub(crate) fn offices_waiting_alone(&self, dependency: &Dependency) -> Vec<Org> {
        let open = self.open();
        let alike = open.keys().filter(|known| dependency.office.is_none() && known.waiting == dependency.waiting);
        alike.filter_map(|known| known.office.clone()).collect()
    }

    pub(crate) fn offices_held_back(&self) -> Vec<Org> {
        let now = Instant::now();
        let open = self.open();
        open.iter().filter(|(_, known)| known.until > now).filter_map(|(dependency, _)| dependency.office.clone()).collect()
    }

    pub(crate) fn first_open<'a>(&self, dependencies: impl IntoIterator<Item = &'a Dependency>) -> Option<Waiting> {
        let now = Instant::now();
        let open = self.open();
        dependencies.into_iter().find(|dependency| open.get(*dependency).is_some_and(|known| known.until > now)).map(|dependency| dependency.waiting)
    }

    pub(crate) fn open_now(&self) -> HashMap<Waiting, usize> {
        let now = Instant::now();
        self.open().iter().filter(|(_, known)| known.until > now).fold(HashMap::new(), |mut open, (dependency, _)| {
            *open.entry(dependency.waiting).or_default() += 1;
            open
        })
    }

    fn open(&self) -> MutexGuard<'_, HashMap<Dependency, Open>> {
        self.open.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(start_paused = true)]
    async fn one_probe_is_due_when_a_pause_ends_and_none_again_until_it_trips_anew() {
        let breakers = Breakers::default();
        let store = platform(Waiting::StoreUnreachable);
        breakers.tripped(store.clone());
        assert!(breakers.probes_due().is_empty(), "no probe while the pause lasts");
        tokio::time::sleep(FIRST_PAUSE).await;
        assert_eq!(breakers.probes_due(), vec![store.clone()]);
        assert!(breakers.probes_due().is_empty(), "one probe per pause");
        breakers.tripped(store.clone());
        tokio::time::sleep(FIRST_PAUSE * 2).await;
        assert_eq!(breakers.probes_due(), vec![store], "a failed probe pauses twice as long, then probes again");
    }

    #[tokio::test(start_paused = true)]
    async fn less_patience_pauses_for_less() {
        let breakers = Breakers::new(Patience::share(0.01).unwrap_or_default());
        let index = platform(Waiting::IndexUnreachable);
        breakers.tripped(index.clone());
        tokio::time::sleep(FIRST_PAUSE / 100).await;
        assert_eq!(breakers.first_open([&index]), None);
    }

    fn platform(waiting: Waiting) -> Dependency {
        Dependency::shared(waiting)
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
        assert!(breakers.answered(&index), "it was down, so its documents are woken");
        assert!(!breakers.answered(&index), "an answer from a dependency that never failed wakes nobody");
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
        let own = Dependency { waiting: Waiting::ProviderBusy, office: Some(Org::parse("org_own")?) };
        breakers.tripped(own.clone());
        assert_eq!(breakers.first_open([&platform(Waiting::ProviderBusy)]), None);
        assert_eq!(breakers.first_open([&own]), Some(Waiting::ProviderBusy));
        Ok(())
    }

    #[tokio::test(start_paused = true)]
    async fn a_platform_outage_is_not_tried_with_an_office_whose_own_provider_is_down_too() -> Result<(), crate::domain::BadName> {
        let breakers = Breakers::default();
        let own = Dependency { waiting: Waiting::ProviderBusy, office: Some(Org::parse("org_own")?) };
        breakers.tripped(own.clone());
        breakers.tripped(platform(Waiting::ProviderBusy));
        tokio::time::sleep(FIRST_PAUSE).await;
        assert_eq!(breakers.probes_due().len(), 2);
        assert_eq!(breakers.offices_waiting_alone(&platform(Waiting::ProviderBusy)), [Org::parse("org_own")?]);
        assert!(breakers.offices_waiting_alone(&platform(Waiting::ProviderRefusedPayment)).is_empty(), "this office waits for something else");
        assert!(breakers.offices_waiting_alone(&own).is_empty(), "the office's own documents try its own key");
        assert!(breakers.answered(&own));
        assert!(breakers.offices_waiting_alone(&platform(Waiting::ProviderBusy)).is_empty());
        Ok(())
    }

    #[tokio::test(start_paused = true)]
    async fn a_spent_key_of_one_office_holds_back_that_office_alone_and_a_busy_account_every_office_on_it() -> Result<(), crate::domain::BadName> {
        let (spent, other) = (Org::parse("org_spent")?, Org::parse("org_other")?);
        let refused = |owner, org| Dependency::of_a_call(Waiting::ProviderRefusedPayment, owner, org);
        let busy = |owner, org| Dependency::of_a_call(Waiting::ProviderBusy, owner, org);
        let breakers = Breakers::default();
        breakers.tripped(refused(KeyOwner::HeldForOffice, &spent));
        assert_eq!(breakers.first_open([&refused(KeyOwner::HeldForOffice, &spent)]), Some(Waiting::ProviderRefusedPayment));
        assert_eq!(breakers.first_open([&refused(KeyOwner::HeldForOffice, &other), &refused(KeyOwner::Deployment, &other)]), None);
        assert_eq!(breakers.offices_held_back(), std::slice::from_ref(&spent));
        breakers.tripped(busy(KeyOwner::HeldForOffice, &spent));
        assert_eq!(breakers.first_open([&busy(KeyOwner::HeldForOffice, &other)]), Some(Waiting::ProviderBusy));
        assert_eq!(busy(KeyOwner::Office, &spent).office, Some(spent));
        assert_eq!(Dependency::of_a_call(Waiting::IndexUnreachable, KeyOwner::Office, &other), platform(Waiting::IndexUnreachable));
        tokio::time::sleep(FIRST_PAUSE).await;
        assert!(breakers.offices_held_back().is_empty(), "after its pause an office is tried again");
        Ok(())
    }

    #[tokio::test(start_paused = true)]
    async fn the_open_breakers_are_counted_by_what_they_wait_for_and_a_closed_one_not_at_all() -> Result<(), crate::domain::BadName> {
        let breakers = Breakers::default();
        breakers.tripped(platform(Waiting::ProviderBusy));
        breakers.tripped(Dependency { waiting: Waiting::ProviderBusy, office: Some(Org::parse("org_own")?) });
        breakers.tripped(platform(Waiting::StoreUnreachable));
        assert_eq!(breakers.open_now(), HashMap::from([(Waiting::ProviderBusy, 2), (Waiting::StoreUnreachable, 1)]));
        tokio::time::sleep(FIRST_PAUSE).await;
        assert!(breakers.open_now().is_empty(), "a breaker whose pause ended is closed until its probe trips it again");
        Ok(())
    }
}
