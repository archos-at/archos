-- PostHog: insight DIcTHZ2D (id 8570317) on dashboard 1245821 "Archicad".
-- Tile 2, "Versionen im Einsatz": the computers seen in 7 days, each by what it ran last:
-- system, connector, add-on, Archicad and its language. Every office, ours too.
SELECT
    system AS `System`,
    connector AS `Connector`,
    addon AS `Add-on`,
    archicad AS `Archicad`,
    language AS `Sprache`,
    count() AS `Rechner`,
    round(100 * count() / sum(count()) OVER (PARTITION BY system), 1) AS `Anteil im System in Prozent`
FROM (
    SELECT
        JSONExtractString(properties, 'computer_id') AS computer,
        argMax(JSONExtractString(properties, 'system'), timestamp) AS system,
        argMax(JSONExtractString(properties, 'connector_version'), timestamp) AS connector,
        argMax(coalesce(nullIf(JSONExtractString(properties, 'addon_version'), ''), '?'), timestamp) AS addon,
        coalesce(nullIf(argMaxIf(JSONExtractString(properties, 'archicad_version'), timestamp,
            JSONExtractString(properties, 'archicad_version') != ''), ''), '?') AS archicad,
        argMax(coalesce(nullIf(JSONExtractString(properties, 'archicad_language'), ''), '?'), timestamp) AS language
    FROM prod_events
    WHERE timestamp > now() - INTERVAL 7 DAY
        AND event IN ('cad_computer_connected', 'cad_computer_online', 'cad_call_finished')
        AND JSONExtractString(properties, 'computer_id') != ''
    GROUP BY computer
)
GROUP BY system, connector, addon, archicad, language
ORDER BY system, `Rechner` DESC
LIMIT 500
