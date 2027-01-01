-- Platform health (prod), insight tqqimEor. Reads `posthog.metrics` only,
-- never `events`: PostHog refuses a query over both clusters and switches the
-- alert off (2026-11-14). Production only; Infrastructure incidents covers
-- every stack.
--
-- Every label lookup joins a `metric_series` subquery cut to the hours the
-- rule reads, the environment and the metric names. A bare join reads all
-- of `metric_series` (one row per series and hour, 30 days, every stack) once
-- per reference, and a CTE runs once per reference: the unpruned query read
-- 75 GiB on 2026-11-05 and hit PostHog's 139.7 GiB limit on 2026-11-14.
--
-- When a scraped pod goes away, its series ends with one sample of value 0
-- (Prometheus' staleness marker, stored as a number) while its successor
-- reports under a new series. So a rule never takes one last 0 for a state:
-- `cnpg_collector_up` read 0 for all five Postgres pods for up to an hour
-- after the restart of 2026-12-19. A counter is read through `counters`.
SELECT
    if(countIf(b > 0) = 0, 'Keine Regel verletzt', arrayStringConcat(groupArrayIf(r, b > 0), ' | ')) AS rule,
    toFloat(countIf(b > 0)) AS breach
FROM (SELECT rule AS r, breach AS b FROM (
SELECT concat('[Telemetrie] ', rule) AS rule, breach FROM (
WITH apps AS (
    -- The Node tiers report their runtime every 30 s; the Python ones may
    -- export nothing while idle. 24 h is how long a silent one stays listed.
    SELECT
        m.service_name AS service,
        max(m.timestamp) AS last_seen
    FROM posthog.metrics AS m
    INNER JOIN (
        SELECT series_fingerprint
        FROM posthog.metric_series
        WHERE time_bucket >= toStartOfHour(now() - INTERVAL 25 HOUR)
            AND service_name IN ('grid-ui', 'grid-bff-jobs', 'grid-purger')
            AND resource_attributes['deployment.environment.name'] = 'prod'
        GROUP BY series_fingerprint
    ) AS sr ON sr.series_fingerprint = m.series_fingerprint
    WHERE m.timestamp > now() - INTERVAL 24 HOUR AND m.timestamp <= now()
        AND m.service_name IN ('grid-ui', 'grid-bff-jobs', 'grid-purger')
    GROUP BY service
),
nodes AS (
    SELECT
        sr.node AS node,
        minIf(m.timestamp, m.metric_name = 'k8s.node.condition_ready') AS joined,
        maxIf(m.timestamp, m.metric_name = 'k8s.node.condition_ready') AS listed,
        maxIf(m.timestamp, m.metric_name = 'k8s.node.cpu.usage') AS read
    FROM posthog.metrics AS m
    INNER JOIN (
        SELECT series_fingerprint, any(resource_attributes['k8s.node.name']) AS node
        FROM posthog.metric_series
        WHERE time_bucket >= toStartOfHour(now() - INTERVAL 2 HOUR)
            AND metric_name IN ('k8s.node.condition_ready', 'k8s.node.cpu.usage')
            AND resource_attributes['deployment.environment.name'] = 'prod'
        GROUP BY series_fingerprint
    ) AS sr ON sr.series_fingerprint = m.series_fingerprint
    WHERE m.timestamp > now() - INTERVAL 1 HOUR AND m.timestamp <= now()
        AND m.metric_name IN ('k8s.node.condition_ready', 'k8s.node.cpu.usage')
        AND sr.node != ''
    GROUP BY node
)
SELECT
    'Production sends no metrics at all (nothing labelled prod in the last 20 min)' AS rule,
    toFloat(if(countIf(last_seen > now() - INTERVAL 20 MINUTE) = 0, 1, 0)) AS breach
FROM apps
UNION ALL
SELECT
    concat('Stopped sending metrics 20+ min ago: ', arrayStringConcat(groupArrayIf(service, last_seen < now() - INTERVAL 20 MINUTE), ', ')),
    toFloat(countIf(last_seen < now() - INTERVAL 20 MINUTE))
FROM apps
UNION ALL
SELECT
    'Cluster state (k8s_cluster on the gateway collector) stopped 20+ min ago',
    -- Silent for a whole day leaves no samples here: the series still listed in
    -- metric_series (kept 30 days) keeps it breached for as long as PostHog knows it.
    toFloat(if(
        (count() > 0 AND max(m.timestamp) < now() - INTERVAL 20 MINUTE)
        OR (count() = 0 AND (
            SELECT count() FROM posthog.metric_series
            WHERE time_bucket >= toStartOfHour(now() - INTERVAL 30 DAY)
                AND metric_name = 'k8s.deployment.desired'
                AND resource_attributes['deployment.environment.name'] = 'prod'
        ) > 0),
        1, 0))
FROM posthog.metrics AS m
INNER JOIN (
    SELECT series_fingerprint
    FROM posthog.metric_series
    WHERE time_bucket >= toStartOfHour(now() - INTERVAL 25 HOUR)
        AND metric_name = 'k8s.deployment.desired'
        AND resource_attributes['deployment.environment.name'] = 'prod'
    GROUP BY series_fingerprint
) AS sr ON sr.series_fingerprint = m.series_fingerprint
WHERE m.timestamp > now() - INTERVAL 24 HOUR AND m.timestamp <= now()
    AND m.metric_name = 'k8s.deployment.desired'
UNION ALL
-- One hour is enough: a node listed now whose agent sent nothing for 20 min
-- fires whether the agent stopped 30 min or a day ago. A node that joined less
-- than 20 min ago still has its agent starting, and one no longer listed was
-- removed: replacing every node on 2026-12-14 looked like both.
SELECT
    concat('Node agent silent on a node the cluster still lists: ', arrayStringConcat(groupArrayIf(node, joined < now() - INTERVAL 20 MINUTE AND listed > now() - INTERVAL 5 MINUTE AND read < now() - INTERVAL 20 MINUTE), ', ')),
    toFloat(countIf(joined < now() - INTERVAL 20 MINUTE AND listed > now() - INTERVAL 5 MINUTE AND read < now() - INTERVAL 20 MINUTE))
FROM nodes
)
UNION ALL
SELECT concat('[Workloads] ', rule) AS rule, breach FROM (
WITH s AS (
    SELECT
        m.series_fingerprint AS fp,
        any(m.metric_name) AS metric,
        any(sr.resource) AS res,
        argMax(m.value, m.timestamp) AS latest,
        min(m.timestamp) AS first_ts,
        min(m.value) AS lo,
        max(m.value) AS hi,
        -- Sampled from at least 12 min ago until the last 5 (scrapes are 30-60 s apart):
        -- a "for 15 min" rule needs a series covering the window, not one stray sample.
        minIf(m.timestamp, m.timestamp > now() - INTERVAL 15 MINUTE) < now() - INTERVAL 12 MINUTE
            AND max(m.timestamp) > now() - INTERVAL 5 MINUTE AS spans15,
        minIf(m.value, m.timestamp > now() - INTERVAL 15 MINUTE) AS lo15,
        maxIf(m.value, m.timestamp > now() - INTERVAL 15 MINUTE) AS hi15,
        max(m.timestamp) > now() - INTERVAL 5 MINUTE AS fresh,
        first_ts < now() - INTERVAL 5 MINUTE AND fresh AS spans5,
        minIf(m.value, m.timestamp > now() - INTERVAL 5 MINUTE) AS lo5,
        maxIf(m.value, m.timestamp > now() - INTERVAL 5 MINUTE) AS hi5
    FROM posthog.metrics AS m
    INNER JOIN (
        SELECT series_fingerprint, any(resource_attributes) AS resource
        FROM posthog.metric_series
        WHERE time_bucket >= toStartOfHour(now() - INTERVAL 2 HOUR)
            AND resource_attributes['deployment.environment.name'] = 'prod'
            AND metric_name IN (
                'k8s.container.restarts', 'k8s.pod.phase', 'k8s.job.desired_successful_pods',
                'k8s.deployment.desired', 'k8s.deployment.available',
                'k8s.statefulset.desired_pods', 'k8s.statefulset.ready_pods',
                'k8s.daemonset.desired_scheduled_nodes', 'k8s.daemonset.ready_nodes',
                'k8s.node.condition_ready', 'k8s.node.condition_memory_pressure',
                'k8s.node.condition_disk_pressure', 'k8s.node.condition_pid_pressure',
                'k8s.volume.available', 'k8s.volume.capacity', 'k8s.node.filesystem.capacity',
                'container.memory.working_set', 'k8s.container.memory_limit')
        GROUP BY series_fingerprint
    ) AS sr ON sr.series_fingerprint = m.series_fingerprint
    WHERE m.timestamp > now() - INTERVAL 1 HOUR AND m.timestamp <= now()
        AND m.metric_name IN (
            'k8s.container.restarts', 'k8s.pod.phase', 'k8s.job.desired_successful_pods',
            'k8s.deployment.desired', 'k8s.deployment.available',
            'k8s.statefulset.desired_pods', 'k8s.statefulset.ready_pods',
            'k8s.daemonset.desired_scheduled_nodes', 'k8s.daemonset.ready_nodes',
            'k8s.node.condition_ready', 'k8s.node.condition_memory_pressure',
            'k8s.node.condition_disk_pressure', 'k8s.node.condition_pid_pressure',
            'k8s.volume.available', 'k8s.volume.capacity', 'k8s.node.filesystem.capacity',
            'container.memory.working_set', 'k8s.container.memory_limit')
    GROUP BY fp
),
pods AS (
    -- A Job's pod is named after the Job, cut to 58 characters, plus five
    -- random ones. A failed Job pod stays listed for hours after a retry
    -- succeeded: two kopia maintenance pods kept this firing for four hours
    -- on 2026-11-05. Failed Jobs are Infrastructure incidents' [Jobs] rule;
    -- a Job pod counts here only when Pending for the whole hour.
    SELECT
        res['k8s.pod.name'] AS name,
        concat(res['k8s.namespace.name'], '/', substring(res['k8s.pod.name'], 1, length(res['k8s.pod.name']) - 5)) IN (
            SELECT concat(res['k8s.namespace.name'], '/', substring(concat(res['k8s.job.name'], '-'), 1, 58))
            FROM s WHERE metric = 'k8s.job.desired_successful_pods'
        ) AS job_pod,
        (NOT job_pod AND spans15 AND lo15 = hi15 AND hi15 IN (1, 4))
            OR (job_pod AND lo = 1 AND hi = 1 AND first_ts < now() - INTERVAL 55 MINUTE) AS stuck
    FROM s WHERE metric = 'k8s.pod.phase'
),
containers AS (
    -- `container.id` is a resource attribute, so every restart starts a new
    -- series and no single series ever shows the count rise.
    SELECT
        concat(res['k8s.namespace.name'], '/', res['k8s.pod.name'], '/', res['k8s.container.name']) AS name,
        max(hi) - min(lo) AS restarts
    FROM s WHERE metric = 'k8s.container.restarts'
    GROUP BY name, res['k8s.pod.uid']
),
workloads AS (
    -- Wanted is the lowest count asked for over the whole 15 min: files-bulk was
    -- scaled 0 to 2 on 2026-12-10 and fired before its pods had 15 min to start.
    SELECT
        concat(res['k8s.namespace.name'], '/', res['k8s.deployment.name'], res['k8s.statefulset.name'], res['k8s.daemonset.name']) AS name,
        maxIf(lo15, spans15 AND metric IN ('k8s.deployment.desired', 'k8s.statefulset.desired_pods', 'k8s.daemonset.desired_scheduled_nodes')) AS want,
        maxIf(hi15, metric IN ('k8s.deployment.available', 'k8s.statefulset.ready_pods', 'k8s.daemonset.ready_nodes')) AS best15,
        maxIf(if(spans15, 1, 0), metric IN ('k8s.deployment.available', 'k8s.statefulset.ready_pods', 'k8s.daemonset.ready_nodes')) = 1 AS covered15
    FROM s
    WHERE metric IN ('k8s.deployment.desired', 'k8s.deployment.available', 'k8s.statefulset.desired_pods', 'k8s.statefulset.ready_pods', 'k8s.daemonset.desired_scheduled_nodes', 'k8s.daemonset.ready_nodes')
    GROUP BY name
),
volumes AS (
    -- The node agent sends no volume type: that takes the kubelet's /pods, a
    -- right it does not have. A volume on the node's own disk (emptyDir,
    -- configMap) reports that disk's size, which no claim has.
    SELECT
        concat(res['k8s.namespace.name'], '/', res['k8s.pod.name'], '/', res['k8s.volume.name']) AS name,
        maxIf(latest, metric = 'k8s.volume.available') AS free,
        maxIf(latest, metric = 'k8s.volume.capacity') AS size
    FROM s
    WHERE metric IN ('k8s.volume.available', 'k8s.volume.capacity') AND fresh
    GROUP BY name, res['k8s.pod.uid']
    HAVING size NOT IN (SELECT latest FROM s WHERE metric = 'k8s.node.filesystem.capacity')
),
memory AS (
    SELECT
        concat(res['k8s.namespace.name'], '/', res['k8s.pod.name'], '/', res['k8s.container.name']) AS name,
        maxIf(lo15, metric = 'container.memory.working_set' AND spans15) AS used15,
        maxIf(latest, metric = 'k8s.container.memory_limit') AS cap
    FROM s
    WHERE metric IN ('container.memory.working_set', 'k8s.container.memory_limit')
    GROUP BY name
)
SELECT
    concat('Crash-looping (3+ restarts in 1h): ', arrayStringConcat(groupArrayIf(name, restarts >= 3), ', ')) AS rule,
    toFloat(countIf(restarts >= 3)) AS breach
FROM containers
UNION ALL
SELECT
    concat('Pending or failed for 15 min (a Job pod: Pending for 1 h): ', arrayStringConcat(groupArrayIf(name, stuck), ', ')),
    toFloat(countIf(stuck))
FROM pods
UNION ALL
SELECT
    concat('Below desired replicas for 15 min: ', arrayStringConcat(groupArrayIf(name, covered15 AND want > 0 AND best15 < want), ', ')),
    toFloat(countIf(covered15 AND want > 0 AND best15 < want))
FROM workloads
UNION ALL
SELECT
    concat('Node not ready or under pressure for 5 min: ', arrayStringConcat(groupArrayIf(concat(res['k8s.node.name'], ' ', metric), spans5 AND ((metric = 'k8s.node.condition_ready' AND hi5 < 1) OR (metric != 'k8s.node.condition_ready' AND lo5 = 1))), ', ')),
    toFloat(countIf(spans5 AND ((metric = 'k8s.node.condition_ready' AND hi5 < 1) OR (metric != 'k8s.node.condition_ready' AND lo5 = 1))))
FROM s WHERE metric LIKE 'k8s.node.condition%'
UNION ALL
SELECT
    concat('Volume over 85% full: ', arrayStringConcat(groupArrayIf(name, size > 0 AND free / size < 0.15), ', ')),
    toFloat(countIf(size > 0 AND free / size < 0.15))
FROM volumes
UNION ALL
SELECT
    concat('Container above 90% of its memory limit for 15 min (OOM risk): ', arrayStringConcat(groupArrayIf(name, cap > 0 AND used15 / cap > 0.9), ', ')),
    toFloat(countIf(cap > 0 AND used15 / cap > 0.9))
FROM memory
)
UNION ALL
SELECT concat('[Datenbanken] ', rule) AS rule, breach FROM (
WITH s AS (
    SELECT
        m.series_fingerprint AS fp,
        any(m.metric_name) AS metric,
        any(m.service_name) AS service,
        any(sr.labels) AS attrs,
        argMax(m.value, m.timestamp) AS latest,
        -- Sampled from at least 12 min ago until the last 5 (scrapes are 30-60 s apart):
        -- a "for 15 min" rule needs a series covering the window, not one stray sample.
        minIf(m.timestamp, m.timestamp > now() - INTERVAL 15 MINUTE) < now() - INTERVAL 12 MINUTE
            AND max(m.timestamp) > now() - INTERVAL 5 MINUTE AS spans15,
        minIf(m.value, m.timestamp > now() - INTERVAL 15 MINUTE) AS lo15,
        maxIf(m.value, m.timestamp > now() - INTERVAL 15 MINUTE) AS hi15,
        maxIf(m.value, m.timestamp > now() - INTERVAL 5 MINUTE) AS hi5,
        countIf(m.timestamp > now() - INTERVAL 5 MINUTE) AS seen5
    FROM posthog.metrics AS m
    INNER JOIN (
        SELECT series_fingerprint, any(attributes) AS labels
        FROM posthog.metric_series
        WHERE time_bucket >= toStartOfHour(now() - INTERVAL 2 HOUR)
            AND resource_attributes['deployment.environment.name'] = 'prod'
            AND metric_name IN ('cnpg_collector_up', 'cnpg_pg_replication_lag', 'cnpg_pgbouncer_pools_cl_waiting', 'up', 'dragonfly_memory_used_bytes', 'dragonfly_memory_used', 'dragonfly_memory_max_bytes', 'dragonfly_memory_max', 'quota_exceeded', 'collection_dead_replicas', 'collection_active_replicas_min', 'cluster_working_state')
        GROUP BY series_fingerprint
    ) AS sr ON sr.series_fingerprint = m.series_fingerprint
    WHERE m.timestamp > now() - INTERVAL 1 HOUR AND m.timestamp <= now()
        AND m.metric_name IN ('cnpg_collector_up', 'cnpg_pg_replication_lag', 'cnpg_pgbouncer_pools_cl_waiting', 'up', 'dragonfly_memory_used_bytes', 'dragonfly_memory_used', 'dragonfly_memory_max_bytes', 'dragonfly_memory_max', 'quota_exceeded', 'collection_dead_replicas', 'collection_active_replicas_min', 'cluster_working_state')
    GROUP BY fp
),
dragonflies AS (
    SELECT
        service,
        maxIf(latest, metric IN ('dragonfly_memory_used_bytes', 'dragonfly_memory_used')) AS used,
        maxIf(latest, metric IN ('dragonfly_memory_max_bytes', 'dragonfly_memory_max')) AS cap
    FROM s WHERE metric LIKE 'dragonfly_memory_%'
    GROUP BY service
),
instances AS (
    -- Per pod, not per series: a restarted instance answers under a new one.
    SELECT attrs['k8s_pod_name'] AS name, max(hi5) AS up5
    FROM s WHERE metric = 'cnpg_collector_up'
    GROUP BY name
),
counters AS (
    -- What each counter gained in the last hour. Zeros are dropped (a real one
    -- adds nothing, the last one of a gone pod is no reset), a fall is a restart
    -- from 0, and a series first seen within the hour counts from 0: a burst that
    -- creates its series would otherwise be the baseline and never show.
    SELECT
        metric, service, attrs,
        arraySum(arrayMap(
            (v, before, at) -> if(at <= now() - INTERVAL 1 HOUR, 0, if(v >= before, v - before, v)),
            vals, arrayConcat([0], arrayPopBack(vals)), ats)) AS gained
    FROM (
        SELECT
            metric, service, attrs,
            arrayMap(p -> tupleElement(p, 1), points) AS ats,
            arrayMap(p -> tupleElement(p, 2), points) AS vals
        FROM (
            SELECT
                m.series_fingerprint AS fp,
                any(m.metric_name) AS metric,
                any(m.service_name) AS service,
                any(sr.labels) AS attrs,
                arraySort(groupArrayIf(tuple(m.timestamp, m.value), m.value > 0)) AS points
            FROM posthog.metrics AS m
            INNER JOIN (
                SELECT series_fingerprint, any(attributes) AS labels
                FROM posthog.metric_series
                WHERE time_bucket >= toStartOfHour(now() - INTERVAL 3 HOUR)
                    AND resource_attributes['deployment.environment.name'] = 'prod'
                    AND metric_name IN ('dragonfly_evicted_keys_total', 'dragonfly_evicted_keys')
                GROUP BY series_fingerprint
            ) AS sr ON sr.series_fingerprint = m.series_fingerprint
            WHERE m.timestamp > now() - INTERVAL 2 HOUR AND m.timestamp <= now()
                AND m.metric_name IN ('dragonfly_evicted_keys_total', 'dragonfly_evicted_keys')
            GROUP BY fp
            HAVING length(points) > 0
        )
    )
)
SELECT
    concat('Postgres instance not answering its exporter for 5 min: ', arrayStringConcat(groupArrayIf(name, up5 < 1), ', ')) AS rule,
    toFloat(countIf(up5 < 1)) AS breach
FROM instances
UNION ALL
SELECT
    concat('Postgres replica 60+ s behind for 15 min: ', arrayStringConcat(groupArrayIf(attrs['k8s_pod_name'], spans15 AND lo15 > 60), ', ')),
    toFloat(countIf(spans15 AND lo15 > 60))
FROM s WHERE metric = 'cnpg_pg_replication_lag'
UNION ALL
SELECT
    concat('PgBouncer clients waiting for a connection for 15 min: ', arrayStringConcat(arrayDistinct(groupArrayIf(attrs['k8s_pod_name'], spans15 AND lo15 > 0)), ', ')),
    toFloat(countIf(spans15 AND lo15 > 0))
FROM s WHERE metric = 'cnpg_pgbouncer_pools_cl_waiting'
UNION ALL
SELECT
    concat('Qdrant peer down for 15 min: ', arrayStringConcat(groupArrayIf(attrs['peer'], spans15 AND hi15 = 0), ', ')),
    toFloat(countIf(spans15 AND hi15 = 0))
FROM s WHERE metric = 'up' AND service = 'qdrant'
UNION ALL
SELECT
    concat('Qdrant over a quota and refusing writes: ', arrayStringConcat(groupArrayIf(concat(attrs['peer'], ' ', attrs['resource']), latest = 1), ', ')),
    toFloat(countIf(latest = 1))
FROM s WHERE metric = 'quota_exceeded'
UNION ALL
SELECT
    concat('Qdrant dead shard replicas for 15 min, as seen by: ', arrayStringConcat(groupArrayIf(attrs['peer'], spans15 AND lo15 > 0), ', ')),
    toFloat(countIf(spans15 AND lo15 > 0))
FROM s WHERE metric = 'collection_dead_replicas'
UNION ALL
SELECT
    concat('Qdrant shard with no active replica for 5 min, as seen by: ', arrayStringConcat(groupArrayIf(attrs['peer'], seen5 > 2 AND hi5 < 1), ', ')),
    toFloat(countIf(seen5 > 2 AND hi5 < 1))
FROM s WHERE metric = 'collection_active_replicas_min'
UNION ALL
SELECT
    concat('Qdrant shard down to one active replica for 15 min, as seen by: ', arrayStringConcat(groupArrayIf(attrs['peer'], spans15 AND hi15 = 1), ', ')),
    toFloat(countIf(spans15 AND hi15 = 1))
FROM s WHERE metric = 'collection_active_replicas_min'
UNION ALL
SELECT
    concat('Qdrant consensus stopped on: ', arrayStringConcat(groupArrayIf(attrs['peer'], latest = 1), ', ')),
    toFloat(countIf(latest = 1))
FROM s WHERE metric = 'cluster_working_state' AND attrs['state'] = 'stopped'
UNION ALL
SELECT
    concat('Dragonfly over 90% of its memory limit: ', arrayStringConcat(groupArrayIf(service, cap > 0 AND used / cap > 0.9 AND service != 'dragonfly'), ', ')),
    toFloat(countIf(cap > 0 AND used / cap > 0.9 AND service != 'dragonfly'))
FROM dragonflies
UNION ALL
SELECT
    'Langfuse ingestion queue evicted jobs in the last hour (traces lost)',
    toFloat(sum(gained))
FROM counters WHERE service = 'dragonfly-langfuse'
)
UNION ALL
SELECT concat('[Hintergrundjobs] ', rule) AS rule, breach FROM (
WITH s AS (
    SELECT
        m.series_fingerprint AS fp,
        any(m.metric_name) AS metric,
        any(sr.labels) AS attrs,
        any(sr.resource) AS res,
        argMax(m.value, m.timestamp) AS latest,
        -- Sampled from at least 12 min ago until the last 5 (scrapes are 30-60 s apart):
        -- a "for 15 min" rule needs a series covering the window, not one stray sample.
        minIf(m.timestamp, m.timestamp > now() - INTERVAL 15 MINUTE) < now() - INTERVAL 12 MINUTE
            AND max(m.timestamp) > now() - INTERVAL 5 MINUTE AS spans15,
        minIf(m.value, m.timestamp > now() - INTERVAL 15 MINUTE) AS lo15,
        minIf(m.value, m.timestamp > now() - INTERVAL 30 MINUTE) AS lo30,
        minIf(m.timestamp, m.timestamp > now() - INTERVAL 30 MINUTE) < now() - INTERVAL 27 MINUTE
            AND max(m.timestamp) > now() - INTERVAL 5 MINUTE AS spans30,
        countIf(m.timestamp > now() - INTERVAL 15 MINUTE AND m.value > 0) AS up15,
        countIf(m.timestamp > now() - INTERVAL 15 MINUTE) AS seen15
    FROM posthog.metrics AS m
    INNER JOIN (
        SELECT series_fingerprint, any(resource_attributes) AS resource, any(attributes) AS labels
        FROM posthog.metric_series
        WHERE time_bucket >= toStartOfHour(now() - INTERVAL 2 HOUR)
            AND resource_attributes['deployment.environment.name'] = 'prod'
            AND metric_name IN ('k8s.hpa.current_replicas', 'k8s.hpa.max_replicas', 'files_queue_oldest_seconds', 'files_breakers_open', 'rabbitmq_queue_messages_ready')
        GROUP BY series_fingerprint
    ) AS sr ON sr.series_fingerprint = m.series_fingerprint
    WHERE m.timestamp > now() - INTERVAL 1 HOUR AND m.timestamp <= now()
        AND m.metric_name IN ('k8s.hpa.current_replicas', 'k8s.hpa.max_replicas', 'files_queue_oldest_seconds', 'files_breakers_open', 'rabbitmq_queue_messages_ready')
    GROUP BY fp
),
hpas AS (
    SELECT
        res['k8s.hpa.name'] AS name,
        maxIf(lo30, spans30 AND metric = 'k8s.hpa.current_replicas') AS floor30,
        maxIf(latest, metric = 'k8s.hpa.max_replicas') AS ceiling
    FROM s WHERE metric LIKE 'k8s.hpa.%'
    GROUP BY name
),
counters AS (
    -- What each counter gained in the last hour. Zeros are dropped (a real one
    -- adds nothing, the last one of a gone pod is no reset), a fall is a restart
    -- from 0, and a series first seen within the hour counts from 0: a burst that
    -- creates its series would otherwise be the baseline and never show.
    SELECT
        metric, service, attrs,
        arraySum(arrayMap(
            (v, before, at) -> if(at <= now() - INTERVAL 1 HOUR, 0, if(v >= before, v - before, v)),
            vals, arrayConcat([0], arrayPopBack(vals)), ats)) AS gained
    FROM (
        SELECT
            metric, service, attrs,
            arrayMap(p -> tupleElement(p, 1), points) AS ats,
            arrayMap(p -> tupleElement(p, 2), points) AS vals
        FROM (
            SELECT
                m.series_fingerprint AS fp,
                any(m.metric_name) AS metric,
                any(m.service_name) AS service,
                any(sr.labels) AS attrs,
                arraySort(groupArrayIf(tuple(m.timestamp, m.value), m.value > 0)) AS points
            FROM posthog.metrics AS m
            INNER JOIN (
                SELECT series_fingerprint, any(attributes) AS labels
                FROM posthog.metric_series
                WHERE time_bucket >= toStartOfHour(now() - INTERVAL 3 HOUR)
                    AND resource_attributes['deployment.environment.name'] = 'prod'
                    AND metric_name IN ('keda_scaled_object_errors_total', 'keda_scaled_object_errors', 'hatchet_failed_tasks_total', 'hatchet_succeeded_tasks_total')
                GROUP BY series_fingerprint
            ) AS sr ON sr.series_fingerprint = m.series_fingerprint
            WHERE m.timestamp > now() - INTERVAL 2 HOUR AND m.timestamp <= now()
                AND m.metric_name IN ('keda_scaled_object_errors_total', 'keda_scaled_object_errors', 'hatchet_failed_tasks_total', 'hatchet_succeeded_tasks_total')
            GROUP BY fp
            HAVING length(points) > 0
        )
    )
),
triggers AS (
    -- KEDA asks every 15 s, about 240 errors an hour for a trigger it cannot
    -- read. One to four per object is the restart of the database or of KEDA
    -- itself (2026-12-14 and 2026-12-19), read again on the next poll.
    SELECT attrs['scaledObject'] AS name, sum(gained) AS errors
    FROM counters WHERE metric IN ('keda_scaled_object_errors_total', 'keda_scaled_object_errors')
    GROUP BY name
),
tasks AS (
    SELECT
        sumIf(gained, metric = 'hatchet_failed_tasks_total') AS failed,
        sumIf(gained, metric = 'hatchet_succeeded_tasks_total') AS done
    FROM counters WHERE metric LIKE 'hatchet_%'
)
SELECT
    -- Sweeps run every minute, so an hour without one finished task is a standstill.
    'Hatchet finished no background task in the last hour' AS rule,
    toFloat(if(done = 0, 1, 0)) AS breach
FROM tasks
UNION ALL
SELECT
    -- A rolling restart costs two or three; the node replacement of 2026-12-14 cost 22.
    concat('Background tasks failed in the last hour (10+): ', toString(failed)),
    toFloat(if(failed >= 10, failed, 0))
FROM tasks
UNION ALL
SELECT
    concat('KEDA cannot read a trigger (10+ scaler errors in 1h): ', arrayStringConcat(groupArrayIf(name, errors >= 10), ', ')),
    toFloat(countIf(errors >= 10))
FROM triggers
UNION ALL
SELECT
    concat('Autoscaler pinned at its ceiling for 30 min: ', arrayStringConcat(groupArrayIf(name, ceiling > 0 AND floor30 >= ceiling), ', ')),
    toFloat(countIf(ceiling > 0 AND floor30 >= ceiling))
FROM hpas
UNION ALL
SELECT
    concat('File service reads stuck (oldest queued document waiting 30+ min for 15 min): ', arrayStringConcat(groupArrayIf(attrs['k8s_pod_name'], spans15 AND lo15 > 1800), ', ')),
    toFloat(countIf(spans15 AND lo15 > 1800))
FROM s WHERE metric = 'files_queue_oldest_seconds'
UNION ALL
SELECT
    concat('File service stopped asking an outside dependency for 15 min (breaker open in half the samples): ', arrayStringConcat(arrayDistinct(groupArrayIf(attrs['dependency'], spans15 AND up15 > 0 AND up15 * 2 >= seen15)), ', ')),
    toFloat(countIf(spans15 AND up15 > 0 AND up15 * 2 >= seen15))
FROM s WHERE metric = 'files_breakers_open'
UNION ALL
SELECT
    concat('Hatchet message queue holds over 1000 waiting messages for 15 min: ', toString(sumIf(lo15, spans15))),
    toFloat(if(sumIf(lo15, spans15) > 1000, sumIf(lo15, spans15), 0))
FROM s WHERE metric = 'rabbitmq_queue_messages_ready'
)
UNION ALL
SELECT concat('[Anwendung] ', rule) AS rule, breach FROM (
WITH s AS (
    SELECT
        m.series_fingerprint AS fp,
        any(m.metric_name) AS metric,
        any(m.service_name) AS service,
        any(sr.labels) AS attrs,
        any(sr.resource) AS res,
        minIf(m.value, m.timestamp > now() - INTERVAL 15 MINUTE) AS lo15,
        -- Sampled from at least 12 min ago until the last 5 (scrapes are 30-60 s apart):
        -- a "for 15 min" rule needs a series covering the window, not one stray sample.
        minIf(m.timestamp, m.timestamp > now() - INTERVAL 15 MINUTE) < now() - INTERVAL 12 MINUTE
            AND max(m.timestamp) > now() - INTERVAL 5 MINUTE AS spans15
    FROM posthog.metrics AS m
    INNER JOIN (
        SELECT series_fingerprint, any(resource_attributes) AS resource, any(attributes) AS labels
        FROM posthog.metric_series
        WHERE time_bucket >= toStartOfHour(now() - INTERVAL 2 HOUR)
            AND resource_attributes['deployment.environment.name'] = 'prod'
            AND metric_name = 'nodejs.eventloop.delay.p99'
        GROUP BY series_fingerprint
    ) AS sr ON sr.series_fingerprint = m.series_fingerprint
    WHERE m.timestamp > now() - INTERVAL 1 HOUR AND m.timestamp <= now()
        AND m.metric_name = 'nodejs.eventloop.delay.p99'
    GROUP BY fp
),
counters AS (
    -- What each counter gained in the last hour. Zeros are dropped (a real one
    -- adds nothing, the last one of a gone pod is no reset), a fall is a restart
    -- from 0, and a series first seen within the hour counts from 0: a burst that
    -- creates its series would otherwise be the baseline and never show.
    SELECT
        metric, service, attrs,
        arraySum(arrayMap(
            (v, before, at) -> if(at <= now() - INTERVAL 1 HOUR, 0, if(v >= before, v - before, v)),
            vals, arrayConcat([0], arrayPopBack(vals)), ats)) AS gained
    FROM (
        SELECT
            metric, service, attrs,
            arrayMap(p -> tupleElement(p, 1), points) AS ats,
            arrayMap(p -> tupleElement(p, 2), points) AS vals
        FROM (
            SELECT
                m.series_fingerprint AS fp,
                any(m.metric_name) AS metric,
                any(m.service_name) AS service,
                any(sr.labels) AS attrs,
                arraySort(groupArrayIf(tuple(m.timestamp, if(m.metric_name = 'grid.provider.throttled_total', m.value, m.count * 1.0)), if(m.metric_name = 'grid.provider.throttled_total', m.value, m.count * 1.0) > 0)) AS points
            FROM posthog.metrics AS m
            INNER JOIN (
                SELECT series_fingerprint, any(attributes) AS labels
                FROM posthog.metric_series
                WHERE time_bucket >= toStartOfHour(now() - INTERVAL 3 HOUR)
                    AND resource_attributes['deployment.environment.name'] = 'prod'
                    AND metric_name IN ('http.server.request.duration', 'grid.provider.throttled_total', 'files_read_seconds')
                GROUP BY series_fingerprint
            ) AS sr ON sr.series_fingerprint = m.series_fingerprint
            WHERE m.timestamp > now() - INTERVAL 2 HOUR AND m.timestamp <= now()
                AND m.metric_name IN ('http.server.request.duration', 'grid.provider.throttled_total', 'files_read_seconds')
            GROUP BY fp
            HAVING length(points) > 0
        )
    )
),
reads AS (
    SELECT
        sumIf(gained, attrs['outcome'] = 'failed') AS failed,
        sum(gained) AS total
    FROM counters
    WHERE metric = 'files_read_seconds'
),
http AS (
    SELECT
        sumIf(gained, startsWith(attrs['http.response.status_code'], '5')) AS failed,
        sum(gained) AS total
    FROM counters
    -- The Python services send this metric too, without a route class: mostly probes.
    WHERE metric = 'http.server.request.duration' AND service = 'grid-ui' AND attrs['grid.route.class'] != 'health'
)
SELECT
    concat('BFF answered 5% or more with 5xx in the last hour (', toString(failed), ' of ', toString(total), ' requests)') AS rule,
    toFloat(if(total >= 200 AND failed / total >= 0.05, failed / total, 0)) AS breach
FROM http
UNION ALL
SELECT
    concat('File service failed over 20% of its reads in the last hour (', toString(failed), ' of ', toString(total), ')') AS rule,
    toFloat(if(total >= 10 AND failed / total > 0.2, failed / total, 0)) AS breach
FROM reads
UNION ALL
SELECT
    concat('Node event loop stalled (p99 delay above 0.5 s for 15 min): ', arrayStringConcat(groupArrayIf(concat(service, ' ', res['service.instance.id']), spans15 AND lo15 > 0.5), ', ')),
    toFloat(countIf(spans15 AND lo15 > 0.5))
FROM s WHERE metric = 'nodejs.eventloop.delay.p99'
UNION ALL
SELECT
    concat('Model provider throttling (30+ 429s in the last hour): ', arrayStringConcat(arrayDistinct(groupArrayIf(attrs['model'], gained > 0)), ', ')),
    toFloat(if(sum(gained) >= 30, sum(gained), 0))
FROM counters WHERE metric = 'grid.provider.throttled_total'
)
))
