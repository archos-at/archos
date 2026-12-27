-- PostHog: insight VpYltozQ (id 8570318) on dashboard 1245821 "Archicad".
-- Tile 3, "Neue Versionen": how fast computers take up a connector version, 180 days.
-- A day counts the computers seen that day by the version they ran last that day;
-- "Tage bis zur Hälfte" is the first day half of them ran it, counted from its first day.
SELECT
    version AS `Connector`,
    min(day) AS `Zuerst gesehen`,
    if(countIf(share >= 0.5) = 0, NULL, dateDiff('day', min(day), minIf(day, share >= 0.5))) AS `Tage bis zur Hälfte`,
    if(countIf(share >= 0.9) = 0, NULL, dateDiff('day', min(day), minIf(day, share >= 0.9))) AS `Tage bis 90 Prozent`,
    max(day) AS `Zuletzt gesehen`,
    argMax(computers, day) AS `Rechner an dem Tag`,
    round(100 * argMax(share, day), 1) AS `Anteil an dem Tag in Prozent`
FROM (
    SELECT
        day,
        version,
        count() AS computers,
        count() / sum(count()) OVER (PARTITION BY day) AS share
    FROM (
        SELECT
            toDate(timestamp) AS day,
            JSONExtractString(properties, 'computer_id') AS computer,
            argMax(JSONExtractString(properties, 'connector_version'), timestamp) AS version
        FROM prod_events
        WHERE timestamp > now() - INTERVAL 180 DAY
            AND event IN ('cad_computer_connected', 'cad_computer_online', 'cad_call_finished')
            AND JSONExtractString(properties, 'computer_id') != ''
        GROUP BY day, computer
    )
    GROUP BY day, version
)
GROUP BY version
ORDER BY `Zuerst gesehen` DESC
LIMIT 100
