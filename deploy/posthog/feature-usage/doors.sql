-- Tile 7, "Mensch, Agent, eigener Agent": who acted, per feature, 30 days.
SELECT
    c.label AS `Funktion`,
    countIf(f.actor = 'person') AS `Personen`,
    countIf(f.actor = 'agent') AS `Agent im Produkt`,
    countIf(f.actor = 'outside_agent') AS `Eigener Agent`,
    countIf(f.actor = 'system') AS `System`
FROM feature_events AS f
JOIN feature_catalog AS c ON c.feature = f.feature
WHERE f.timestamp > now() - INTERVAL 30 DAY AND f.depth != 'visit'
GROUP BY c.position, c.label
ORDER BY c.position
LIMIT 5000
