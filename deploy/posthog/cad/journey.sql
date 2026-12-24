-- PostHog: insight ZbQEiz9G (id 8570316) on dashboard 1245821 "Archicad".
-- Tile 1, "Weg in Archicad": people of customer offices at each step, 90 days.
-- "In Folge" counts a person only after the steps before, each within 30 days of the last;
-- "Erreicht" counts everyone who got there, also on a computer IT set up without a download.
-- "Installiert" is the installer's own report (cad_installer_finished), or the record an installer before it
-- left for the connector. Its report is anonymous: it counts for the person whose connector later sent its
-- install id, and until then as an installation of its own ("ohne Person"); one our own offices' connector
-- named is left out. The program's first answer is the first read it answered for that person.
WITH
    people AS (
        SELECT JSONExtractString(properties, 'install_id') AS install_id, argMin(distinct_id, timestamp) AS person
        FROM customer_events
        WHERE timestamp > now() - INTERVAL 120 DAY AND event = 'cad_install_finished'
            AND JSONExtractString(properties, 'install_id') != ''
        GROUP BY install_id
    ),
    ours AS (
        SELECT DISTINCT JSONExtractString(properties, 'install_id') AS install_id
        FROM prod_events
        WHERE timestamp > now() - INTERVAL 120 DAY AND event = 'cad_install_finished'
            AND JSONExtractString(properties, 'install_id') != ''
            AND JSONExtractString(properties, 'install_id') NOT IN (SELECT install_id FROM people)
    )
SELECT
    arrayElement(
        ['Installer geladen', 'Installiert', 'Verbunden', 'Projekt verknüpft', 'Erste Antwort aus dem Modell', 'Erste Änderung angewandt'],
        step
    ) AS `Schritt`,
    countIf(in_order >= step) AS `Personen in Folge`,
    uniqIf(organization_id, in_order >= step) AS `Büros in Folge`,
    countIf(arrayElement(reached, step) = 1 AND NOT anonymous) AS `Personen erreicht`,
    uniqIf(organization_id, arrayElement(reached, step) = 1) AS `Büros erreicht`,
    countIf(arrayElement(reached, step) = 1 AND anonymous) AS `Installationen ohne Person`
FROM (
    SELECT
        subject,
        startsWith(subject, 'install:') AS anonymous,
        any(organization_id) AS organization_id,
        windowFunnel(2592000)(
            toDateTime(timestamp),
            event = 'cad_installer_downloaded',
            installed,
            event = 'cad_computer_connected',
            event = 'cad_project_linked',
            event = 'cad_call_finished' AND JSONExtractString(properties, 'outcome') = 'completed'
                AND JSONExtractString(properties, 'kind') IN ('overview', 'elements', 'properties', 'zones'),
            event = 'cad_change_applied'
        ) AS in_order,
        [
            toInt(countIf(event = 'cad_installer_downloaded') > 0),
            toInt(countIf(installed) > 0),
            toInt(countIf(event = 'cad_computer_connected') > 0),
            toInt(countIf(event = 'cad_project_linked') > 0),
            toInt(countIf(event = 'cad_call_finished' AND JSONExtractString(properties, 'outcome') = 'completed'
                AND JSONExtractString(properties, 'kind') IN ('overview', 'elements', 'properties', 'zones')) > 0),
            toInt(countIf(event = 'cad_change_applied') > 0)
        ] AS reached
    FROM (
        SELECT
            if(e.install_id = '', e.distinct_id, coalesce(nullIf(p.person, ''), concat('install:', e.install_id))) AS subject,
            e.organization_id AS organization_id,
            e.event AS event,
            e.timestamp AS timestamp,
            e.properties AS properties,
            e.event IN ('cad_installer_finished', 'cad_install_finished')
                AND JSONExtractString(e.properties, 'action') = 'install'
                AND JSONExtractString(e.properties, 'outcome') IN ('done', 'unsuitable_tapir') AS installed
        FROM (
            SELECT
                event, timestamp, distinct_id, organization_id, properties,
                if(event = 'cad_installer_finished', JSONExtractString(properties, 'install_id'), '') AS install_id
            FROM customer_events
            WHERE timestamp > now() - INTERVAL 90 DAY
                AND event IN ('cad_installer_downloaded', 'cad_installer_finished', 'cad_install_finished',
                    'cad_computer_connected', 'cad_project_linked', 'cad_call_finished', 'cad_change_applied')
        ) AS e
        LEFT JOIN people AS p ON p.install_id = e.install_id
        WHERE e.install_id = '' OR e.install_id NOT IN (SELECT install_id FROM ours)
    )
    GROUP BY subject
)
ARRAY JOIN [1, 2, 3, 4, 5, 6] AS step
GROUP BY step
ORDER BY step
LIMIT 10
