-- Tile 1, "Funktionen": one row per feature, used or not, measured or not, in the order of the feature map.
-- People count use and labelled clicks; visitors only opened the page. Offices include the office-level events.
SELECT
    c.area AS `Bereich`,
    c.label AS `Funktion`,
    uniqIf(f.person, f.depth IN ('use', 'click')) AS `Personen 30 T`,
    uniqIf(f.person, f.depth IN ('use', 'click') AND f.timestamp > now() - INTERVAL 7 DAY) AS `Personen 7 T`,
    uniqIf(f.organization_id, f.organization_id != '') AS `Büros 30 T`,
    uniqIf(f.person, f.depth = 'visit') AS `Seitenbesucher 30 T`,
    countIf(f.depth IN ('use', 'click')) AS `Nutzungen 30 T`,
    if(count(f.feature) = 0, NULL, max(f.timestamp)) AS `Zuletzt`,
    multiIf(c.has_use_signal, 'gemessen', c.has_visit_signal OR c.has_agent_signal, 'nur Besuch oder Agent', 'nicht gemessen')
        AS `Messung`,
    c.gap AS `Fehlendes Event`
FROM feature_catalog AS c
LEFT JOIN (SELECT * FROM feature_events WHERE timestamp > now() - INTERVAL 30 DAY) AS f ON f.feature = c.feature
GROUP BY c.position, c.area, c.label, c.has_use_signal, c.has_visit_signal, c.has_agent_signal, c.gap
ORDER BY c.position
LIMIT 5000
