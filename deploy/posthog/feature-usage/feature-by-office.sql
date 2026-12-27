-- Tile 2, "Funktion × Büro": who uses what, one row per office and feature with a use in 30 days.
SELECT
    coalesce(names.name, f.organization_id) AS `Büro`,
    c.label AS `Funktion`,
    uniqIf(f.person, f.depth != 'visit') AS `Personen`,
    countIf(f.depth != 'visit') AS `Nutzungen`,
    uniqIf(f.person, f.depth = 'visit') AS `Seitenbesucher`,
    max(f.timestamp) AS `Zuletzt`
FROM feature_events AS f
JOIN feature_catalog AS c ON c.feature = f.feature
LEFT JOIN (SELECT id, name FROM workos_organizations) AS names ON names.id = f.organization_id
WHERE f.timestamp > now() - INTERVAL 30 DAY AND f.organization_id != ''
GROUP BY `Büro`, c.position, c.label
ORDER BY `Büro`, c.position
LIMIT 5000
