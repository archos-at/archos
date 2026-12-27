import re
from pathlib import Path

ALERTS = Path(__file__).resolve().parent.parent / "deploy" / "posthog" / "alerts"

EVENTS = re.compile(r"\bFROM\s+events\b", re.IGNORECASE)
METRICS = re.compile(r"\bposthog\.(metrics|metric_series)\b", re.IGNORECASE)


def _code(sql: str) -> str:
    return "\n".join(line.split("--", 1)[0] for line in sql.splitlines())


def test_there_are_alert_queries() -> None:
    assert sorted(ALERTS.glob("*.sql")), f"no alert queries under {ALERTS}"


def test_no_alert_query_reads_events_and_metrics_together() -> None:
    mixed = [
        path.name
        for path in sorted(ALERTS.glob("*.sql"))
        if EVENTS.search(_code(path.read_text())) and METRICS.search(_code(path.read_text()))
    ]
    assert not mixed, (
        f"{mixed} read `events` and `posthog.metrics` in one query; PostHog refuses it and "
        "switches the alert off. Put metric rules in infrastructure-incidents.sql."
    )


def _unpruned(sql: str) -> list[str]:
    reads = re.split(r"\bposthog\.metric_series\b", _code(sql))[1:]
    return [" ".join(after.split())[:80] for after in reads if not re.match(r"\s+WHERE\s+time_bucket\s*>=", after)]


def _folds_into_one_row(sql: str) -> bool:
    outer = _code(sql).split("FROM", 1)[0]
    return re.findall(r"\b(\w+)\(", outer)[:1] == ["if"] and all(
        re.search(pattern, outer)
        for pattern in (r"arrayStringConcat\(groupArrayIf\(.*\) AS rule,", r"toFloat\(countIf\(.*\)\) AS breach")
    )


def test_every_read_of_metric_series_is_cut_to_its_hours() -> None:
    unpruned = {path.name: found for path in sorted(ALERTS.glob("*.sql")) if (found := _unpruned(path.read_text()))}
    assert not unpruned, (
        f"{unpruned}: `metric_series` holds 30 days of every stack and is read whole, once per reference, until "
        "PostHog's byte limit stops the alert. Join a subquery that starts with WHERE time_bucket >= ..."
    )


def test_every_alert_returns_one_row() -> None:
    many = [path.name for path in sorted(ALERTS.glob("*.sql")) if not _folds_into_one_row(path.read_text())]
    assert not many, (
        f"{many} can return several rows, and an alert over them answers only 'Errored'. "
        "Fold them as infrastructure-incidents.sql does."
    )


def test_the_object_store_warns_before_new_organizations_cannot_upload() -> None:
    code = _code((ALERTS / "infrastructure-incidents.sql").read_text())
    assert "slots - used < 30" in code


def test_a_bare_join_and_an_unfolded_alert_are_refused() -> None:
    sql = (ALERTS / "infrastructure-incidents.sql").read_text()
    bare = "SELECT rule, breach FROM posthog.metrics m INNER JOIN posthog.metric_series s ON s.series_fingerprint = 1"
    assert _unpruned(bare)
    assert not _folds_into_one_row(bare)
    assert not _folds_into_one_row(sql.split("FROM (SELECT rule AS r, breach AS b FROM (", 1)[1])


PULUMI = Path(__file__).resolve().parent.parent / "deploy" / "pulumi"
POSTHOG = Path(__file__).resolve().parent.parent / "deploy" / "posthog"
DISK_INPUTS = ("deploy/posthog/**/*.sql", "deploy/pulumi/Pulumi.*.yaml")


def _app_hosts(stack: str) -> tuple[str, str | None]:
    text = (PULUMI / f"Pulumi.{stack}.yaml").read_text()
    current = re.search(r"^\s*[\w-]+:baseDomain:\s*(\S+)", text, re.MULTILINE)
    former = re.search(r"^\s*[\w-]+:formerBaseDomain:\s*(\S+)", text, re.MULTILINE)
    assert current, f"Pulumi.{stack}.yaml has no baseDomain"
    return f"app.{current.group(1)}", f"app.{former.group(1)}" if former else None


def test_posthog_sql_naming_a_former_app_host_also_names_the_current_one() -> None:
    stale = []
    for stack in ("prod", "dev"):
        current, former = _app_hosts(stack)
        if former is None:
            continue
        stale += [
            f"{path.relative_to(POSTHOG)} names '{former}' but not '{current}'"
            for path in sorted(POSTHOG.rglob("*.sql"))
            if f"'{former}'" in _code(path.read_text()) and f"'{current}'" not in _code(path.read_text())
        ]
    assert not stale, (
        "Since a domain move PostHog records the new host only, so a filter on the former one reads "
        "zero (2026-11-15: production alerts went blind). Match both hosts: " + "; ".join(stale)
    )


def _rules(sql: str) -> list[tuple[str, str]]:
    blocks = re.split(r"\n(?=SELECT\n)", _code(sql))
    labelled = [(re.search(r"'([^']*for 15 min[^']*)'", block), block) for block in blocks]
    return [(label.group(1), block) for label, block in labelled if label]


def _breach(block: str) -> str:
    return block[block.index("toFloat(") :]


def _unguarded(sql: str) -> list[str]:
    code = _code(sql)
    guarded = {name for name, body in re.findall(r"\n(\w+) AS \((.*?)\n\)", code, re.S) if "spans15" in body}
    return [
        label
        for label, block in _rules(sql)
        if "spans15" not in _breach(block)
        and "covered15" not in _breach(block)
        and not set(re.findall(r"\bFROM (\w+)", block)) & guarded
    ]


def test_every_15_minute_rule_needs_a_series_covering_the_window() -> None:
    sql = (ALERTS / "platform-health.sql").read_text()
    guard = re.findall(
        r"minIf\(m\.timestamp, m\.timestamp > now\(\) - INTERVAL 15 MINUTE\) < now\(\) - INTERVAL 12 MINUTE"
        r"\s+AND max\(m\.timestamp\) > now\(\) - INTERVAL 5 MINUTE AS spans15",
        _code(sql),
    )
    assert len(guard) == sql.count("AS lo15,"), "every area reading lo15 defines spans15 over both ends of the window"
    assert _rules(sql), "no rule says 'for 15 min'"
    assert not _unguarded(sql), f"{_unguarded(sql)} fire on a single sample: their breach needs spans15"


def test_a_guard_only_in_the_label_does_not_count() -> None:
    sql = (ALERTS / "platform-health.sql").read_text()
    breach = "toFloat(countIf(spans15 AND hi15 = 0))"
    assert breach in sql
    assert _unguarded(sql.replace(breach, "toFloat(countIf(hi15 = 0))")) == ["Qdrant peer down for 15 min: "]


def test_the_jobs_rule_judges_a_job_by_its_latest_run() -> None:
    code = _code((ALERTS / "infrastructure-incidents.sql").read_text())
    assert "HAVING argMax(failed > 0 AND ok = 0, started)" in code, (
        "PostHog mails on every check while an alert fires. A [Jobs] rule that counts any failed run in 26 h "
        "kept firing hourly after one failed run of a 2-minute CronJob whose later runs passed (2026-11-26). "
        "Fire only when a job's latest finished run failed."
    )


METERS = Path(__file__).resolve().parent.parent / "apps" / "files" / "service" / "src" / "observe" / "meters.rs"


def test_the_file_service_rows_read_meters_the_service_exports() -> None:
    read = set(re.findall(r"'(files_\w+)'", _code((ALERTS / "platform-health.sql").read_text())))
    exported = set(re.findall(r'pub(?:\(crate\))? const \w+: &str = "(files_\w+)";', METERS.read_text()))
    assert read, "platform-health.sql reads no file service meter"
    assert read <= exported, (
        f"{sorted(read - exported)} are read by platform-health.sql but exported by no meter of {METERS.name}"
    )


def test_a_fault_only_qdrant_or_the_message_queue_can_see_is_alerted() -> None:
    code = _code((ALERTS / "platform-health.sql").read_text())
    for metric in (
        "quota_exceeded",
        "collection_dead_replicas",
        "collection_active_replicas_min",
        "cluster_working_state",
        "rabbitmq_queue_messages_ready",
    ):
        assert f"FROM s WHERE metric = '{metric}'" in code, f"no alert rule reads {metric}"
