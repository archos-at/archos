-- PostHog: insight ZbQEiz9G (id 8570316) on dashboard 1245821 "Archicad".
-- Tile 1, "Weg in Archicad": people of customer offices at each step, 90 days.
-- "In Folge" counts a person only after the steps before, each within 30 days of the last;
-- "Erreicht" counts everyone who got there, also on a computer IT set up without a download.
-- The program's first answer is the first read it answered for that person (cad_call_finished).
SELECT
    arrayElement(
        ['Installer geladen', 'Installiert', 'Verbunden', 'Projekt verknüpft', 'Erste Antwort aus dem Modell', 'Erste Änderung angewandt'],
        step
    ) AS `Schritt`,
    countIf(in_order >= step) AS `Personen in Folge`,
    uniqIf(organization_id, in_order >= step) AS `Büros in Folge`,
    countIf(arrayElement(reached, step) = 1) AS `Personen erreicht`,
    uniqIf(organization_id, arrayElement(reached, step) = 1) AS `Büros erreicht`
FROM (
    SELECT
        distinct_id,
        any(organization_id) AS organization_id,
        windowFunnel(2592000)(
            toDateTime(timestamp),
            event = 'cad_installer_downloaded',
            event = 'cad_install_finished' AND JSONExtractString(properties, 'action') = 'install'
                AND JSONExtractString(properties, 'outcome') IN ('done', 'unsuitable_tapir'),
            event = 'cad_computer_connected',
            event = 'cad_project_linked',
            event = 'cad_call_finished' AND JSONExtractString(properties, 'outcome') = 'completed'
                AND JSONExtractString(properties, 'kind') IN ('overview', 'elements', 'properties', 'zones'),
            event = 'cad_change_applied'
        ) AS in_order,
        [
            toInt(countIf(event = 'cad_installer_downloaded') > 0),
            toInt(countIf(event = 'cad_install_finished' AND JSONExtractString(properties, 'action') = 'install'
                AND JSONExtractString(properties, 'outcome') IN ('done', 'unsuitable_tapir')) > 0),
            toInt(countIf(event = 'cad_computer_connected') > 0),
            toInt(countIf(event = 'cad_project_linked') > 0),
            toInt(countIf(event = 'cad_call_finished' AND JSONExtractString(properties, 'outcome') = 'completed'
                AND JSONExtractString(properties, 'kind') IN ('overview', 'elements', 'properties', 'zones')) > 0),
            toInt(countIf(event = 'cad_change_applied') > 0)
        ] AS reached
    FROM customer_events
    WHERE timestamp > now() - INTERVAL 90 DAY
        AND event IN ('cad_installer_downloaded', 'cad_install_finished', 'cad_computer_connected', 'cad_project_linked',
            'cad_call_finished', 'cad_change_applied')
    GROUP BY distinct_id
)
ARRAY JOIN [1, 2, 3, 4, 5, 6] AS step
GROUP BY step
ORDER BY step
LIMIT 10
