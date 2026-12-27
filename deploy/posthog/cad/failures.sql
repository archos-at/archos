-- PostHog: insight s2c4TtZM (id 8570319) on dashboard 1245821 "Archicad".
-- Tile 4, "Fehler": how often what runs on the computers fails, by kind, system and version, 30 days.
-- Calls and installer runs as a share of all; the connector's own failures and the add-on's problems
-- as counts, with how many computers (or people, for the palette) met them. Every office, ours too.
-- An installer run is the installer's own report (by installation), or the record an installer before it left.
SELECT
    `Teil`,
    `Art`,
    `System`,
    `Version`,
    toInt(sumIf(times, failed)) AS `Fehler`,
    if(`Teil` IN ('Aufruf', 'Installation'), count(), NULL) AS `Von`,
    if(`Teil` IN ('Aufruf', 'Installation'), round(100 * countIf(failed) / count(), 1), NULL) AS `Quote in Prozent`,
    uniqIf(who, failed) AS `Betroffen`
FROM (
    SELECT
        JSONExtractString(properties, 'source') AS source,
        multiIf(
            event = 'cad_call_finished', 'Aufruf',
            event IN ('cad_install_finished', 'cad_installer_finished'), 'Installation',
            source = 'cad-addon', 'Palette',
            'Connector'
        ) AS `Teil`,
        multiIf(
            event = 'cad_call_finished', JSONExtractString(properties, 'kind'),
            event IN ('cad_install_finished', 'cad_installer_finished'), JSONExtractString(properties, 'action'),
            source = 'cad-addon', JSONExtractString(properties, 'reason'),
            arrayElement(splitByChar('|', JSONExtractString(properties, '$exception_fingerprint')), 3)
        ) AS `Art`,
        if(source = 'cad-addon', JSONExtractString(properties, '$os'), JSONExtractString(properties, 'system')) AS `System`,
        if(event IN ('cad_install_finished', 'cad_installer_finished'), JSONExtractString(properties, 'version'),
            JSONExtractString(properties, 'connector_version')) AS `Version`,
        multiIf(
            event = 'cad_call_finished', JSONExtractString(properties, 'outcome') != 'completed',
            event IN ('cad_install_finished', 'cad_installer_finished'),
                JSONExtractString(properties, 'outcome') NOT IN ('done', 'unsuitable_tapir'),
            true
        ) AS failed,
        multiIf(
            source = 'cad-addon', distinct_id,
            event = 'cad_installer_finished', JSONExtractString(properties, 'install_id'),
            JSONExtractString(properties, 'computer_id')
        ) AS who,
        if(source = 'cad-computer', greatest(1, JSONExtractInt(properties, 'count')), 1) AS times
    FROM prod_events
    WHERE timestamp > now() - INTERVAL 30 DAY
        AND (
            event IN ('cad_call_finished', 'cad_installer_finished')
            OR (event = 'cad_install_finished' AND JSONExtractString(properties, 'install_id') = '')
            OR (event = '$exception' AND JSONExtractString(properties, 'source') = 'cad-addon')
            OR (event = '$exception' AND JSONExtractString(properties, 'source') = 'cad-computer'
                AND JSONExtractString(properties, 'part') = 'connector')
        )
)
GROUP BY `Teil`, `Art`, `System`, `Version`
ORDER BY `Fehler` DESC
LIMIT 500
