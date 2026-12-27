-- Tile 5, "Klicks": which links visitors follow, 30 days.
SELECT coalesce(nullIf(extract(elements_chain, 'attr__href="([^"]+)"'), ''), '(ohne Link)') AS `Ziel`,
       count() AS `Klicks`, uniq(distinct_id) AS `Besucher`
FROM website_events
WHERE event = '$autocapture' AND timestamp > now() - INTERVAL 30 DAY
GROUP BY `Ziel`
ORDER BY `Besucher` DESC
LIMIT 100
