-- PostHog: insight 6gDtak1V (id 8570330) on dashboard 1245821 "Archicad".
-- Alert "Archicad: Fehler auf Rechnern springen" (01a2aa38-85bb-7fbe-94f9-052c9da3b214): hourly, first row,
-- fires when `breach` is above 0, labelled by `rule`. Reads `events` only (prod_events), never
-- `posthog.metrics`: PostHog refuses a query over both clusters and switches the alert off (2026-11-14).
-- One row: `breach` is the last hour's failures when they reach 10 and three times the hourly mean of
-- the 7 days before, else 0; `rule` says it in words. An installer's own failure counts by its installation.
SELECT
    concat('[Archicad] ', toString(last_hour), ' Fehler von Rechnern in 1 h (', toString(computers), ' Rechner, ',
        toString(installs), ' Installationen, ', toString(people), ' Personen in der Palette), sonst ',
        toString(round(per_hour, 1)), ' je Stunde') AS rule,
    toFloat(if(last_hour >= greatest(10, 3 * per_hour), last_hour, 0)) AS breach
FROM (
    SELECT
        countIf(timestamp > now() - INTERVAL 1 HOUR) AS last_hour,
        countIf(timestamp <= now() - INTERVAL 1 HOUR) / (7 * 24) AS per_hour,
        uniqIf(JSONExtractString(properties, 'computer_id'), timestamp > now() - INTERVAL 1 HOUR
            AND JSONExtractString(properties, 'source') = 'cad-computer') AS computers,
        uniqIf(distinct_id, timestamp > now() - INTERVAL 1 HOUR
            AND JSONExtractString(properties, 'source') = 'cad-installer') AS installs,
        uniqIf(distinct_id, timestamp > now() - INTERVAL 1 HOUR
            AND JSONExtractString(properties, 'source') = 'cad-addon') AS people
    FROM prod_events
    WHERE timestamp > now() - INTERVAL 169 HOUR AND timestamp <= now() AND event = '$exception'
        AND JSONExtractString(properties, 'source') IN ('cad-computer', 'cad-installer', 'cad-addon')
)
LIMIT 1
