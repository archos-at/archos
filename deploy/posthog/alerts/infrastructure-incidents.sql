-- Reads `posthog.metrics` only, never `events`: PostHog refuses a query over
-- both clusters and switches the alert off (2026-11-14). Event rules live in
-- product-incidents.sql.
--
-- Each label join reads a `metric_series` subquery cut to the rule's hours
-- plus one and its metric names: joined bare, the table (one row per series
-- and hour, 30 days) is read whole, 16 GiB a check on 2026-11-17.
SELECT
    if(countIf(b > 0) = 0, 'Keine Regel verletzt', arrayStringConcat(groupArrayIf(r, b > 0), ' | ')) AS rule,
    toFloat(countIf(b > 0)) AS breach
FROM (SELECT rule AS r, breach AS b FROM (
SELECT
    concat('[Objektspeicher] ', env, ': ', arrayStringConcat(arrayFilter(x -> x != '', [
        if(total > 0 AND used / total > 0.85, concat('Datenträger ', toString(round(used / total * 100)), ' % belegt'), ''),
        if(length(readonly) > 0, concat('ohne beschreibbares Volume (Platz knapp): ', arrayStringConcat(readonly, ', ')), '')
    ]), '; ')) AS rule,
    toFloat(if((total > 0 AND used / total > 0.85) OR length(readonly) > 0, 1, 0)) AS breach
FROM (
    -- Every stack, dev included. A SeaweedFS disk past its free-space floor turns
    -- volumes read-only, and every write into such a bucket answers a bare 500:
    -- dev's 10 GiB disk filled on 2026-11-12 and project mail and uploads failed
    -- for two days before anyone looked.
    SELECT
        coalesce(sr.env, '?') AS env,
        maxIf(m.value, m.metric_name = 'SeaweedFS_volumeServer_resource' AND sr.kind = 'used') AS used,
        maxIf(m.value, m.metric_name = 'SeaweedFS_volumeServer_resource' AND sr.kind = 'all') AS total,
        arrayDistinct(groupArrayIf(sr.collection, m.metric_name = 'SeaweedFS_volumeServer_read_only_volumes'
            AND sr.kind = 'isDiskSpaceLow' AND m.value > 0 AND sr.collection != '')) AS readonly
    FROM posthog.metrics AS m
    INNER JOIN (
        SELECT
            series_fingerprint,
            any(resource_attributes['deployment.environment.name']) AS env,
            any(attributes['type']) AS kind,
            any(attributes['collection']) AS collection
        FROM posthog.metric_series
        WHERE time_bucket >= toStartOfHour(now() - INTERVAL 1 HOUR)
            AND metric_name IN ('SeaweedFS_volumeServer_resource', 'SeaweedFS_volumeServer_read_only_volumes')
        GROUP BY series_fingerprint
    ) AS sr ON sr.series_fingerprint = m.series_fingerprint
    WHERE m.timestamp > now() - INTERVAL 15 MINUTE
        AND m.metric_name IN ('SeaweedFS_volumeServer_resource', 'SeaweedFS_volumeServer_read_only_volumes')
    GROUP BY env
)
UNION ALL
SELECT
    concat('[Objektspeicher] ', env, ': nur noch ', toString(slots - used), ' von ', toString(slots), ' Volumes frei, neue Büros können bald nichts hochladen') AS rule,
    toFloat(if(slots > 0 AND slots - used < 30, 1, 0)) AS breach
FROM (
    SELECT
        coalesce(sr.env, '?') AS env,
        maxIf(last.v, last.name = 'SeaweedFS_volumeServer_max_volumes') AS slots,
        sumIf(last.v, last.name = 'SeaweedFS_volumeServer_volumes') AS used
    FROM (
        SELECT m.metric_name AS name, m.series_fingerprint AS fp, argMax(m.value, m.timestamp) AS v
        FROM posthog.metrics AS m
        WHERE m.timestamp > now() - INTERVAL 15 MINUTE
            AND m.metric_name IN ('SeaweedFS_volumeServer_max_volumes', 'SeaweedFS_volumeServer_volumes')
        GROUP BY name, fp
    ) AS last
    INNER JOIN (
        SELECT series_fingerprint, any(resource_attributes['deployment.environment.name']) AS env
        FROM posthog.metric_series
        WHERE time_bucket >= toStartOfHour(now() - INTERVAL 1 HOUR)
            AND metric_name IN ('SeaweedFS_volumeServer_max_volumes', 'SeaweedFS_volumeServer_volumes')
        GROUP BY series_fingerprint
    ) AS sr ON sr.series_fingerprint = last.fp
    GROUP BY env
)
UNION ALL
SELECT
    concat('[Objektspeicher] ', env, ': in ', toString(floor(days_left)), ' Tagen voll (+',
        toString(round(per_day / 1e9, 1)), ' GB pro Tag über 7 Tage)') AS rule,
    toFloat(if(per_day > 0 AND days_left < 14, 1, 0)) AS breach
FROM (
    -- Every stack. The 85 % rule fires when little room is left; this one when
    -- the room left runs out within two weeks at the last week's pace, which
    -- leaves time to find a leak or grow the volume. Prod gained 2.4 GB a day
    -- from backups that never expired and reached 86 % on 2026-12-09.
    SELECT
        env,
        (used_now - used_then) / 7 AS per_day,
        if(per_day > 0, (total - used_now) / per_day, 9999) AS days_left
    FROM (
        SELECT
            coalesce(sr.env, '?') AS env,
            maxIf(m.value, sr.kind = 'all' AND m.timestamp > now() - INTERVAL 15 MINUTE) AS total,
            maxIf(m.value, sr.kind = 'used' AND m.timestamp > now() - INTERVAL 15 MINUTE) AS used_now,
            maxIf(m.value, sr.kind = 'used' AND m.timestamp <= now() - INTERVAL 7 DAY) AS used_then
        FROM posthog.metrics AS m
        INNER JOIN (
            SELECT
                series_fingerprint,
                any(resource_attributes['deployment.environment.name']) AS env,
                any(attributes['type']) AS kind
            FROM posthog.metric_series
            WHERE time_bucket >= toStartOfHour(now() - INTERVAL 7 DAY - INTERVAL 1 HOUR)
                AND metric_name = 'SeaweedFS_volumeServer_resource'
            GROUP BY series_fingerprint
        ) AS sr ON sr.series_fingerprint = m.series_fingerprint
        WHERE m.metric_name = 'SeaweedFS_volumeServer_resource'
            AND (m.timestamp > now() - INTERVAL 15 MINUTE
                OR (m.timestamp > now() - INTERVAL 7 DAY - INTERVAL 15 MINUTE AND m.timestamp <= now() - INTERVAL 7 DAY))
        GROUP BY env
    )
    WHERE total > 0 AND used_now > 0 AND used_then > 0
)
UNION ALL
SELECT
    concat('[Jobs] ', env, ': letzter Lauf fehlgeschlagen: ', arrayStringConcat(groupUniqArray(10)(name), ', ')) AS rule,
    toFloat(count()) AS breach
FROM (
    -- Every stack. The latest finished run of a job failed. qdrant-snapshot
    -- failed every day on dev and prod, its retries took the snapshots again,
    -- and prod's SeaweedFS filled to 91 % before anything said so (2026-11-14).
    -- A run is judged against the runs after it: one 500 from housekeeping-
    -- ghost-jobs during a dev rollout, followed by 80 good runs, kept this
    -- alert firing and emailing every hour for 26 h (2026-11-26).
    SELECT env, name
    FROM (
    SELECT
        coalesce(sr.env, '?') AS env,
        -- A CronJob's run carries a minute suffix, a Pulumi Job an 8-hex one;
        -- the deploy-time base-corpus Job is a run of its CronJob.
        replaceRegexpOne(sr.job, '(-deploy)?-([0-9]{6,}|[0-9a-f]{8})$', '') AS name,
        sr.job AS job,
        min(m.timestamp) AS started,
        argMaxIf(m.value, m.timestamp, m.metric_name = 'k8s.job.failed_pods') AS failed,
        argMaxIf(m.value, m.timestamp, m.metric_name = 'k8s.job.successful_pods') AS ok
    FROM posthog.metrics AS m
    INNER JOIN (
        SELECT
            series_fingerprint,
            any(resource_attributes['deployment.environment.name']) AS env,
            any(resource_attributes['k8s.job.name']) AS job
        FROM posthog.metric_series
        WHERE time_bucket >= toStartOfHour(now() - INTERVAL 27 HOUR)
            AND metric_name IN ('k8s.job.failed_pods', 'k8s.job.successful_pods')
        GROUP BY series_fingerprint
    ) AS sr ON sr.series_fingerprint = m.series_fingerprint
    WHERE m.timestamp > now() - INTERVAL 26 HOUR
        AND m.metric_name IN ('k8s.job.failed_pods', 'k8s.job.successful_pods')
    GROUP BY env, name, job
    HAVING failed > 0 OR ok > 0
    )
    GROUP BY env, name
    HAVING argMax(failed > 0 AND ok = 0, started)
)
GROUP BY env
))
