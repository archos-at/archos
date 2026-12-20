use crate::domain::Waiting;
use crate::outside::guard::breaker::Breakers;
use crate::storage::db::{Counted, Db};
use metrics::{counter, gauge, histogram};
use metrics_exporter_prometheus::{BuildError, Matcher, PrometheusBuilder, PrometheusHandle};
use std::collections::HashMap;
use std::time::Duration;
use strum::IntoEnumIterator;
use tokio::sync::watch;
use tracing::warn;

pub(crate) const DOCUMENTS: &str = "files_documents";
pub(crate) const DOCUMENTS_CRASHED: &str = "files_documents_crashed";
pub(crate) const QUEUE_OLDEST_SECONDS: &str = "files_queue_oldest_seconds";
pub(crate) const OUTBOX_BACKLOG: &str = "files_outbox_backlog";
pub(crate) const BREAKERS_OPEN: &str = "files_breakers_open";
pub(crate) const DOCUMENTS_OUTDATED_CUT: &str = "files_documents_outdated_cut";
pub(crate) const LEASES_LOST: &str = "files_leases_lost_total";
pub(crate) const READ_SECONDS: &str = "files_read_seconds";
const READ_SECONDS_BUCKETS: [f64; 10] = [1.0, 5.0, 15.0, 30.0, 60.0, 120.0, 300.0, 600.0, 1200.0, 3600.0];
const SAMPLED_EVERY: Duration = Duration::from_secs(30);

pub(crate) fn install() -> Result<PrometheusHandle, BuildError> {
    PrometheusBuilder::new().set_buckets_for_metric(Matcher::Full(READ_SECONDS.to_owned()), &READ_SECONDS_BUCKETS)?.install_recorder()
}

pub(crate) fn read_settled(outcome: &'static str, took: Duration) {
    histogram!(READ_SECONDS, "outcome" => outcome).record(took.as_secs_f64());
}

pub(crate) fn lease_lost() {
    counter!(LEASES_LOST).increment(1);
}

pub(crate) fn shown(counted: &Counted, open_breakers: &HashMap<Waiting, usize>) {
    let as_gauge = |count: i64| count as f64;
    for (state, count) in
        [("queued", counted.queued), ("working", counted.working), ("waiting", counted.waiting), ("held", counted.held), ("failed", counted.failed)]
    {
        gauge!(DOCUMENTS, "state" => state).set(as_gauge(count));
    }
    gauge!(DOCUMENTS_CRASHED).set(as_gauge(counted.crashed));
    gauge!(QUEUE_OLDEST_SECONDS).set(counted.oldest_queued_seconds);
    for (recut, count) in [("pending", counted.outdated_cut_pending), ("skipped", counted.outdated_cut_skipped), ("unswept", counted.outdated_cut_unswept)] {
        gauge!(DOCUMENTS_OUTDATED_CUT, "recut" => recut).set(as_gauge(count));
    }
    for (outbox, count) in [("web_app", counted.untold_web_app), ("agent_host", counted.untold_agent_host), ("usage", counted.unbooked)] {
        gauge!(OUTBOX_BACKLOG, "outbox" => outbox).set(as_gauge(count));
    }
    for waiting in Waiting::iter() {
        let dependency: &'static str = waiting.into();
        gauge!(BREAKERS_OPEN, "dependency" => dependency).set(open_breakers.get(&waiting).copied().unwrap_or_default() as f64);
    }
}

pub(crate) async fn sample(db: Db, breakers: Breakers, meters: PrometheusHandle, mut stop: watch::Receiver<bool>) {
    while !*stop.borrow() {
        match db.counted().await {
            Ok(counted) => shown(&counted, &breakers.open_now()),
            Err(error) => warn!(%error, "the documents could not be counted for the meters"),
        }
        meters.run_upkeep();
        tokio::select! {
            () = tokio::time::sleep(SAMPLED_EVERY) => {}
            _ = stop.changed() => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rendered(measure: impl FnOnce()) -> Result<String, BuildError> {
        let recorder = PrometheusBuilder::new().set_buckets_for_metric(Matcher::Full(READ_SECONDS.to_owned()), &READ_SECONDS_BUCKETS)?.build_recorder();
        metrics::with_local_recorder(&recorder, measure);
        Ok(recorder.handle().render())
    }

    #[test]
    fn the_state_of_the_work_reads_as_prometheus_series() -> Result<(), BuildError> {
        let counted = Counted {
            queued: 3,
            waiting: 2,
            failed: 5,
            crashed: 1,
            oldest_queued_seconds: 42.5,
            untold_agent_host: 7,
            outdated_cut_pending: 12,
            outdated_cut_skipped: 2,
            outdated_cut_unswept: 3,
            ..Counted::default()
        };
        let page = rendered(|| {
            shown(&counted, &HashMap::from([(Waiting::ProviderBusy, 2)]));
            read_settled("failed", Duration::from_secs(20));
            lease_lost();
        })?;
        for series in [
            "files_documents{state=\"queued\"} 3",
            "files_documents{state=\"waiting\"} 2",
            "files_documents{state=\"failed\"} 5",
            "files_documents_crashed 1",
            "files_queue_oldest_seconds 42.5",
            "files_documents_outdated_cut{recut=\"pending\"} 12",
            "files_documents_outdated_cut{recut=\"skipped\"} 2",
            "files_documents_outdated_cut{recut=\"unswept\"} 3",
            "files_outbox_backlog{outbox=\"agent_host\"} 7",
            "files_breakers_open{dependency=\"provider_busy\"} 2",
            "files_leases_lost_total 1",
            "files_read_seconds_bucket{outcome=\"failed\",le=\"30\"} 1",
            "files_read_seconds_count{outcome=\"failed\"} 1",
        ] {
            assert!(page.contains(series), "{series} is missing from:\n{page}");
        }
        Ok(())
    }

    #[test]
    fn the_open_breakers_read_by_dependency_and_every_closed_one_reads_zero() -> Result<(), BuildError> {
        let open = HashMap::from([(Waiting::StoreUnreachable, 1), (Waiting::ProviderBusy, 3)]);
        let page = rendered(|| shown(&Counted::default(), &open))?;
        for series in [
            "files_breakers_open{dependency=\"store_unreachable\"} 1",
            "files_breakers_open{dependency=\"index_unreachable\"} 0",
            "files_breakers_open{dependency=\"provider_busy\"} 3",
            "files_breakers_open{dependency=\"provider_refused_payment\"} 0",
            "files_breakers_open{dependency=\"converter_unreachable\"} 0",
            "files_breakers_open{dependency=\"database_unreachable\"} 0",
            "files_breakers_open{dependency=\"key_unreachable\"} 0",
            "files_breakers_open{dependency=\"allowance_spent\"} 0",
        ] {
            assert!(page.contains(series), "{series} is missing from:\n{page}");
        }
        assert_eq!(page.matches("files_breakers_open{").count(), Waiting::iter().count(), "one series per dependency:\n{page}");
        Ok(())
    }
}
