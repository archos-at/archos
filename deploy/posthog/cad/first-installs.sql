-- PostHog: insight dUGkByut (id 8571453) on dashboard 1245821 "Archicad".
-- Tile 7, "Erste Installation gescheitert": installations whose first run, as the installer itself reported it
-- (cad_installer_finished), did not install, by outcome and reason, 90 days; how many got installed by a later
-- run and how many have a connector that reported since. Anonymous until then, so in no office; one our own
-- offices' connector named is left out. An installer under IT's Telemetry off sends nothing, under errors only failures.
WITH
    joined AS (
        SELECT DISTINCT JSONExtractString(properties, 'install_id') AS install_id
        FROM customer_events
        WHERE timestamp > now() - INTERVAL 120 DAY AND event = 'cad_install_finished'
            AND JSONExtractString(properties, 'install_id') != ''
    ),
    ours AS (
        SELECT DISTINCT JSONExtractString(properties, 'install_id') AS install_id
        FROM prod_events
        WHERE timestamp > now() - INTERVAL 120 DAY AND event = 'cad_install_finished'
            AND JSONExtractString(properties, 'install_id') != ''
            AND JSONExtractString(properties, 'install_id') NOT IN (SELECT install_id FROM joined)
    )
SELECT
    first_outcome AS `Ausgang`,
    first_reason AS `Grund`,
    system AS `System`,
    version AS `Version`,
    count() AS `Installationen`,
    countIf(installed_later) AS `später installiert`,
    countIf(install_id IN (SELECT install_id FROM joined)) AS `verbunden`
FROM (
    SELECT
        JSONExtractString(properties, 'install_id') AS install_id,
        argMin(JSONExtractString(properties, 'outcome'), timestamp) AS first_outcome,
        argMin(JSONExtractString(properties, 'reason'), timestamp) AS first_reason,
        argMin(JSONExtractString(properties, 'system'), timestamp) AS system,
        argMin(JSONExtractString(properties, 'version'), timestamp) AS version,
        countIf(JSONExtractString(properties, 'outcome') IN ('done', 'unsuitable_tapir')) > 0 AS installed_later
    FROM customer_events
    WHERE timestamp > now() - INTERVAL 90 DAY AND event = 'cad_installer_finished'
        AND JSONExtractString(properties, 'action') = 'install'
        AND JSONExtractString(properties, 'install_id') NOT IN (SELECT install_id FROM ours)
    GROUP BY install_id
)
WHERE first_outcome NOT IN ('done', 'unsuitable_tapir')
GROUP BY `Ausgang`, `Grund`, `System`, `Version`
ORDER BY `Installationen` DESC
LIMIT 200
