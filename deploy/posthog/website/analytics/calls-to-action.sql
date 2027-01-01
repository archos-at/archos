-- Tile 7, "Schaltflächen": sessions that saw a call to action and sessions that pressed it, by place, 30 days.
-- The header stands on every page and sends no cta_seen, so its "Gesehen" stays 0.
SELECT JSONExtractString(properties, 'cta-area') AS `Ort`, JSONExtractString(properties, 'cta-label') AS `Ziel`,
       uniqIf(session_id, event = 'cta_seen') AS `Gesehen`,
       uniqIf(session_id, event = '$autocapture') AS `Geklickt`
FROM website_events
WHERE event IN ('cta_seen', '$autocapture') AND timestamp > now() - INTERVAL 30 DAY
  AND JSONExtractString(properties, 'cta-area') != ''
GROUP BY `Ort`, `Ziel`
ORDER BY `Geklickt` DESC, `Gesehen` DESC
LIMIT 100
