-- PostHog: insight 446dcMU9 (id 8570320) on dashboard 1245821 "Archicad".
-- Tile 5, "Dauer der Aufrufe": how long a call to the program takes, by kind, 7 days, in milliseconds.
-- "Gewartet" is the time a call waited for the connector to pick it up; a lost call has no duration
-- but counts as one without an answer. Every office, ours too.
SELECT
    JSONExtractString(properties, 'kind') AS `Art`,
    count() AS `Aufrufe`,
    round(quantile(0.5)(toFloatOrNull(JSONExtractRaw(properties, 'duration_ms')))) AS `Median`,
    round(quantile(0.9)(toFloatOrNull(JSONExtractRaw(properties, 'duration_ms')))) AS `90 Prozent`,
    round(quantile(0.99)(toFloatOrNull(JSONExtractRaw(properties, 'duration_ms')))) AS `99 Prozent`,
    round(quantile(0.5)(toFloatOrNull(JSONExtractRaw(properties, 'waited_ms')))) AS `Gewartet (Median)`,
    round(100 * countIf(JSONExtractString(properties, 'outcome') != 'completed') / count(), 1) AS `Ohne Antwort in Prozent`
FROM prod_events
WHERE timestamp > now() - INTERVAL 7 DAY AND event = 'cad_call_finished'
GROUP BY `Art`
ORDER BY `Aufrufe` DESC
LIMIT 50
